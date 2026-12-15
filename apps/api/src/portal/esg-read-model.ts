import {
  portalEsgQuerySchema,
  portalEsgSchema,
  type PortalEsg,
  type PortalEsgExclusion,
  type PortalEsgFigures,
  type PortalEsgHotel,
  type PortalEsgQuery,
  type PortalEsgTotal,
} from '@ayvo/types';
import { Prisma } from '../generated/prisma/client.js';
import { isOperational, pragueToday } from '../portal-grants/portal-fences.service.js';

/**
 * DRAFT for review: the hotel portal's ESG read model (routed as GET /api/portal/esg). Reads only.
 *
 * 1. `esgWindows` — the scope is exactly ONE active grant of the user (never a union of grants).
 *    Per hotel, the window in which this payer may see its history:
 *    - from: the grant time of the first grant in this payer's unbroken replacement chain that held
 *      the hotel with OPERATIONS (Finance checked the payer's terms at that moment), or the latest
 *      fence resolution of this payer × hotel if later;
 *    - to: now, or earlier the hotel's `operationsUntil` / a future fence's last day (end of that
 *      day in Prague).
 *    A hotel not operational today has no window. History outside the window is not released.
 *    (A later, Finance-checked "operations from" would widen this; that is a decision, not here.)
 * 2. `esgFigures` — per OCCURRENCE (one bottle in one delivered crate allocation): delivered by the
 *    carrier's event on that allocation's own parcel; FILL ledger entries of that bottle's FILLED
 *    event in the same cycle; SORTED of the same bottle and cycle. Ambiguous occurrences (several
 *    delivered parcels for one allocation, several FILLED events in one cycle) are excluded.
 */

export interface EsgWindow {
  hotelId: string;
  name: string;
  window: { from: Date; to: Date } | null;
}

/**
 * The longest replacement history esgWindows reads (Codex audit 2026-12-09): ten years of a grant
 * replaced every month. A longer chain is cut here, which can only start a window LATER (less
 * history), never earlier — the limit releases nothing.
 */
export const ESG_MAX_CHAIN = 120;

interface ChainGrant {
  grantedAt: Date;
  payer: string;
  /** The access of each asked hotel in this grant (absent: the grant did not hold it). */
  access: Map<string, string>;
}

/**
 * The grants this one replaced, newest first, read ONCE for all hotels (one bounded recursive
 * query) instead of one query per hotel per earlier grant.
 */
async function replacementChain(
  db: Prisma.TransactionClient,
  replacesId: string | null,
  hotelIds: string[],
): Promise<ChainGrant[]> {
  if (!replacesId || hotelIds.length === 0) return [];
  const rows = await db.$queryRaw<
    {
      id: string;
      depth: number;
      granted_at: Date;
      payer: string;
      hotel_id: string | null;
      access: string | null;
    }[]
  >`
    WITH RECURSIVE chain AS (
      SELECT g.id, g.replaces_id, g.payer_customer_id, g.granted_at, 1 AS depth
        FROM portal_grants g WHERE g.id = ${replacesId}::uuid
      UNION ALL
      SELECT g.id, g.replaces_id, g.payer_customer_id, g.granted_at, c.depth + 1
        FROM portal_grants g JOIN chain c ON g.id = c.replaces_id
       WHERE c.depth < ${ESG_MAX_CHAIN}
    )
    SELECT c.id, c.depth, c.granted_at, c.payer_customer_id::text AS payer,
           h.hotel_id::text AS hotel_id, h.access::text AS access
      FROM chain c
      LEFT JOIN portal_grant_hotels h
        ON h.grant_id = c.id AND h.hotel_id = ANY(${hotelIds}::uuid[])
     ORDER BY c.depth`;
  const byDepth = new Map<number, ChainGrant>();
  for (const r of rows) {
    let g = byDepth.get(r.depth);
    if (!g)
      byDepth.set(r.depth, (g = { grantedAt: r.granted_at, payer: r.payer, access: new Map() }));
    if (r.hotel_id && r.access) g.access.set(r.hotel_id, r.access);
  }
  return [...byDepth.entries()].sort((x, y) => x[0] - y[0]).map(([, g]) => g);
}

/** End of a calendar day in Europe/Prague as an instant. */
async function endOfPragueDay(db: Prisma.TransactionClient, day: string): Promise<Date> {
  const [r] = await db.$queryRaw<{ at: Date }[]>`
    SELECT ((${day}::date + 1)::timestamp AT TIME ZONE 'Europe/Prague') AS "at"`;
  return r!.at;
}

export async function esgWindows(
  db: Prisma.TransactionClient,
  userId: string,
  grantId: string,
  now: Date = new Date(),
): Promise<EsgWindow[] | null> {
  const grant = await db.portalGrant.findFirst({
    where: { id: grantId, userId, revokedAt: null },
    include: { hotels: { include: { hotel: { select: { name: true } } } } },
  });
  if (!grant) return null; // not this user's active grant: 404, never another grant
  const fences = await db.portalOperationalFence.findMany({
    where: {
      payerCustomerId: grant.payerCustomerId,
      hotelId: { in: grant.hotels.map((h) => h.hotelId) },
    },
    include: { resolution: true },
  });
  const today = pragueToday();
  const operations = grant.hotels.filter((x) => x.access === 'OPERATIONS');
  const chain = await replacementChain(
    db,
    grant.replacesId,
    operations.map((h) => h.hotelId),
  );
  const dayEnds = new Map<string, Date>();
  const out: EsgWindow[] = [];
  // A hotel the grant opens for its invoices only is not part of ESG at all: not listed, no name.
  for (const h of operations) {
    const own = fences.filter((f) => f.hotelId === h.hotelId);
    if (!isOperational(h, own, today)) {
      out.push({ hotelId: h.hotelId, name: h.hotel.name, window: null });
      continue;
    }
    // Walk back the replacement chain (same payer by rule) while it held the hotel with OPERATIONS.
    let from = grant.grantedAt;
    for (const prev of chain) {
      if (prev.payer !== grant.payerCustomerId) break;
      if (prev.access.get(h.hotelId) !== 'OPERATIONS') break;
      from = prev.grantedAt;
    }
    for (const f of own)
      if (f.resolution && f.resolution.createdAt > from) from = f.resolution.createdAt;
    let to = now;
    // A fence resolved for this grant (checked in the restore revision or later) ends nothing; its
    // history up to the resolution stays outside the window (`from` above).
    const closing = own.filter(
      (f) =>
        !(
          f.resolution &&
          h.checkedRevision !== null &&
          h.checkedRevision >= f.resolution.restoreRevision
        ),
    );
    const ends = [h.operationsUntil, ...closing.map((f) => f.endsOn)].filter(
      (d): d is Date => d !== null,
    );
    for (const d of ends) {
      const day = d.toISOString().slice(0, 10);
      let end = dayEnds.get(day);
      if (!end) dayEnds.set(day, (end = await endOfPragueDay(db, day)));
      if (end < to) to = end;
    }
    out.push({ hotelId: h.hotelId, name: h.hotel.name, window: { from, to } });
  }
  return out;
}

/** Exact SI factors to litres; any other volume unit is reported, never converted (doc 018). */
const LITRES: Record<string, string> = { ml: '0.001', l: '1' };

interface OccurrenceRow {
  hotel_id: string;
  alloc: string;
  delivered_at: Date;
  delivered_parcels: number;
  filled_events: number;
  sorted_at: Date | null;
  fill: { unit: string; qty: string }[] | null;
  /** The type of the event the bottle's FILLED in this cycle is anchored to (same bottle), or null. */
  fill_anchor: 'REUSE_READY' | 'LABEL_APPLIED' | null;
}

/** Period bounds `[from-01, to+1-01)` in Europe/Prague as instants. */
async function periodBounds(db: Prisma.TransactionClient, from: string, to: string) {
  const [r] = await db.$queryRaw<{ start: Date; end: Date }[]>`
    SELECT ((${from} || '-01')::date::timestamp AT TIME ZONE 'Europe/Prague') AS "start",
           (((${to} || '-01')::date + interval '1 month')::timestamp AT TIME ZONE 'Europe/Prague') AS "end"`;
  return r!;
}

export async function esgFigures(
  db: Prisma.TransactionClient,
  windows: readonly EsgWindow[],
  period: { from: string; to: string },
  asOf: Date = new Date(),
): Promise<PortalEsgHotel[]> {
  const { start, end } = await periodBounds(db, period.from, period.to);
  const open = windows.filter((w) => w.window !== null);
  const rows =
    open.length === 0
      ? []
      : await db.$queryRaw<OccurrenceRow[]>`
    WITH win AS (
      SELECT * FROM unnest(${open.map((w) => w.hotelId)}::uuid[],
                           ${open.map((w) => w.window!.from.toISOString())}::timestamptz[],
                           ${open.map((w) => w.window!.to.toISOString())}::timestamptz[])
             AS w("hotel_id", "from_at", "to_at")
    ),
    alloc AS (
      SELECT a."id" AS "alloc", a."cycle_id", o."hotel_id",
             count(pp."delivered_at")::int AS "delivered_parcels",
             min(pp."delivered_at") AS "delivered_at"
        FROM "order_crate_allocations" a
        JOIN "orders" o ON o."id" = a."order_id"
        JOIN win ON win."hotel_id" = o."hotel_id"
        JOIN "shipment_parcels" sp ON sp."allocation_id" = a."id"
        LEFT JOIN "shipment_parcel_progress" pp ON pp."parcel_id" = sp."id"
       WHERE a."released_at" IS NULL
       GROUP BY 1, 2, 3, win."from_at", win."to_at"
      -- The access window first (Codex review of 2a944506, ADR 0048): an allocation is read only
      -- when every delivery of it lies inside this payer's window — anything else may be another
      -- payer's history and is never classified, counted or published, not even as excluded.
      -- Then only what the period needs: allocations delivered in it (the period's cohort, with
      -- its later returns) or with a SORTED in it — never the hotels' whole history.
      HAVING count(pp."delivered_at") >= 1
         AND min(pp."delivered_at") >= win."from_at"
         AND max(pp."delivered_at") <= win."to_at"
         AND (bool_or(pp."delivered_at" >= ${start} AND pp."delivered_at" < ${end})
              OR EXISTS (SELECT 1 FROM "bottle_events" s
                          WHERE s."crate_cycle_id" = a."cycle_id" AND s."type" = 'SORTED'
                            AND s."occurred_at" >= ${start} AND s."occurred_at" < ${end})))
    SELECT al."hotel_id", al."alloc", al."delivered_at", al."delivered_parcels",
           (SELECT count(*)::int FROM "bottle_events" e
             WHERE e."bottle_id" = ab."bottle_id" AND e."crate_cycle_id" = al."cycle_id"
               AND e."type" = 'FILLED') AS "filled_events",
           (SELECT min(s."occurred_at") FROM "bottle_events" s
             WHERE s."bottle_id" = ab."bottle_id" AND s."crate_cycle_id" = al."cycle_id"
               AND s."type" = 'SORTED') AS "sorted_at",
           (SELECT json_agg(json_build_object('unit', u."code", 'qty', (-m."quantity_delta")::text))
              FROM "bottle_events" e
              JOIN "inventory_movements" m ON m."bottle_event_id" = e."id" AND m."type" = 'FILL'
              JOIN "inventory_units" u ON u."id" = m."unit_id" AND u."dimension" = 'VOLUME'
             WHERE e."bottle_id" = ab."bottle_id" AND e."crate_cycle_id" = al."cycle_id"
               AND e."type" = 'FILLED') AS "fill",
           -- The fill's circulation anchor (insert-only, R3a): REUSE_READY = the same bottle washed
           -- and filled again; LABEL_APPLIED = its first fill. Only of this bottle and cycle.
           (SELECT min(ce."type"::text) FROM "bottle_events" e
              JOIN "bottle_fill_circulations" c ON c."filled_event_id" = e."id"
              JOIN "bottle_events" ce ON ce."id" = c."circulation_event_id"
                                     AND ce."bottle_id" = e."bottle_id"
                                     AND ce."type" IN ('REUSE_READY', 'LABEL_APPLIED')
             WHERE e."bottle_id" = ab."bottle_id" AND e."crate_cycle_id" = al."cycle_id"
               AND e."type" = 'FILLED') AS "fill_anchor"
      FROM alloc al
      JOIN "order_allocation_bottles" ab ON ab."allocation_id" = al."alloc"`;

  return windows.map((w) => {
    const hotel = emptyHotel(w);
    if (!w.window) return hotel;
    const f = emptyFigures();
    const excluded = new Map<string, number>();
    const crates = new Set<string>();
    let litres = new Prisma.Decimal(0);
    const reuse = { n: 0, litres: new Prisma.Decimal(0) };
    const unconverted = new Map<string, { q: Prisma.Decimal; n: number }>();
    for (const r of rows.filter((x) => x.hotel_id === w.hotelId)) {
      const c = classifyOccurrence(r, w.window, { start, end }, asOf);
      if (c.excluded) {
        excluded.set(c.excluded, (excluded.get(c.excluded) ?? 0) + 1);
        continue;
      }
      if (c.completedInPeriod) f.completedCyclesInPeriod += 1;
      if (!c.deliveredInPeriod) continue;
      // The delivered cohort of the period.
      crates.add(r.alloc);
      f.delivered.occurrences += 1;
      f.cohortReturnedSoFar.delivered += 1;
      if (c.returnedSoFar) f.cohortReturnedSoFar.returned += 1;
      const reused = r.fill_anchor === 'REUSE_READY';
      if (reused) reuse.n += 1;
      else if (r.fill_anchor === 'LABEL_APPLIED') f.reuse.firstFill += 1;
      else f.reuse.undocumented += 1;
      const fill = r.fill ?? [];
      if (fill.length === 0) {
        f.deliveredLiquid.withoutFillLedger += 1;
        continue;
      }
      let converted = true;
      let sum = new Prisma.Decimal(0);
      for (const f of fill) {
        const factor = LITRES[f.unit];
        if (!factor) {
          converted = false;
          const u = unconverted.get(f.unit) ?? { q: new Prisma.Decimal(0), n: 0 };
          unconverted.set(f.unit, { q: u.q.plus(f.qty), n: u.n + 1 });
        } else sum = sum.plus(new Prisma.Decimal(f.qty).times(factor));
      }
      if (converted) {
        litres = litres.plus(sum);
        f.deliveredLiquid.occurrences += 1;
        if (reused) {
          reuse.litres = reuse.litres.plus(sum);
          f.reuse.litresOccurrences += 1;
        }
      }
    }
    f.delivered.crates = crates.size;
    f.deliveredLiquid.litres = litresOrUnavailable(litres, f);
    f.reuse = reuseFigures(f, reuse.n, reuse.litres);
    f.deliveredLiquid.unconverted = [...unconverted].map(([unit, v]) => ({
      unit,
      quantity: v.q.toFixed(),
      occurrences: v.n,
    }));
    f.excluded = [...excluded].map(([reason, occurrences]) => ({
      reason: reason as PortalEsgExclusion,
      occurrences,
    }));
    return { ...hotel, figures: f };
  });
}

/**
 * Litres are a documented figure only when at least one delivered occurrence has its FILL in
 * litres; delivered bottles without any documented litres are "not available" (null), never 0.
 * Nothing delivered is a true 0.
 */
function litresOrUnavailable(litres: Prisma.Decimal, f: PortalEsgFigures): string | null {
  if (f.delivered.occurrences > 0 && f.deliveredLiquid.occurrences === 0) return null;
  return litres.toFixed();
}

/**
 * The reused-bottle figures from their parts, for one hotel and for the sum of one grant's hotels
 * alike.
 * - No documented reuse (n = 0) while some delivered bottle has no documented fill anchor
 *   (`undocumented` > 0): reuse can be neither confirmed nor ruled out for it — BOTH the count and
 *   the litres are "not available" (null), never 0.
 * - 0 is only a truly documented zero: nothing delivered, or every delivered bottle a documented
 *   first fill.
 * - A known positive count stays the documented minimum (with its coverage), even when other
 *   bottles are undocumented. Reused occurrences without any documented litres: litres null.
 * The coverage counts (`firstFill`, `undocumented`, `litresOccurrences`) are kept as they are.
 */
export function reuseFigures(
  f: PortalEsgFigures,
  n: number,
  litres: Prisma.Decimal,
): PortalEsgFigures['reuse'] {
  const occurrences = n === 0 && f.reuse.undocumented > 0 ? null : n;
  return {
    ...f.reuse,
    occurrences,
    litres:
      occurrences === null || (n > 0 && f.reuse.litresOccurrences === 0) ? null : litres.toFixed(),
  };
}

/** A hotel without figures: NOT_OPERATIONAL today shows no numbers at all ("not available"). */
function emptyHotel(w: EsgWindow): PortalEsgHotel {
  return {
    hotelId: w.hotelId,
    name: w.name,
    status: w.window ? 'INCLUDED' : 'NOT_OPERATIONAL',
    window: w.window ? { from: w.window.from.toISOString(), to: w.window.to.toISOString() } : null,
    figures: null,
  };
}

function emptyFigures(): PortalEsgFigures {
  return {
    delivered: { crates: 0, occurrences: 0 },
    deliveredLiquid: { litres: '0', occurrences: 0, unconverted: [], withoutFillLedger: 0 },
    reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill: 0, undocumented: 0 },
    completedCyclesInPeriod: 0,
    cohortReturnedSoFar: { returned: 0, delivered: 0 },
    excluded: [],
  };
}

/**
 * One occurrence against the hotel's access window, the period and the moment of the report
 * (pure; unit tested).
 * - AMBIGUOUS (inside the window only): its allocation has more than one delivered parcel, the bottle has more than one
 *   FILLED event in that cycle, or its SORTED is dated before its delivery — the attribution or
 *   the dates are not safe, so it is never counted.
 * - Outside the window (delivered before or after it): dropped first, never counted or named.
 * Exclusions are reported only for occurrences delivered in the period and inside the window.
 * A SORTED counts (completed in the period, returned so far) only when it is after the delivery,
 * at or before `asOf` and inside the window — never after a payer change or a fence.
 */
export function classifyOccurrence(
  r: Pick<OccurrenceRow, 'delivered_at' | 'delivered_parcels' | 'filled_events' | 'sorted_at'>,
  window: { from: Date; to: Date },
  period: { start: Date; end: Date },
  asOf: Date,
): {
  excluded: PortalEsgExclusion | null;
  deliveredInPeriod: boolean;
  completedInPeriod: boolean;
  returnedSoFar: boolean;
} {
  const inWindow = (at: Date) => at >= window.from && at <= window.to;
  const inPeriod = (at: Date) => at >= period.start && at < period.end;
  const none = { deliveredInPeriod: false, completedInPeriod: false, returnedSoFar: false };
  if (r.delivered_at > asOf) return { excluded: null, ...none }; // not yet, at the report's moment
  // Outside the window: not this payer's to see — dropped before any classification, never
  // counted (the query already leaves such allocations out; this guards the pure function too).
  if (!inWindow(r.delivered_at)) return { excluded: null, ...none };
  const delivered = inPeriod(r.delivered_at);
  if (
    r.delivered_parcels !== 1 ||
    r.filled_events > 1 ||
    (r.sorted_at !== null && r.sorted_at < r.delivered_at)
  )
    return { excluded: delivered ? 'AMBIGUOUS' : null, ...none };
  const sorted = r.sorted_at !== null && r.sorted_at <= asOf && inWindow(r.sorted_at);
  return {
    excluded: null,
    deliveredInPeriod: delivered,
    completedInPeriod: sorted && inPeriod(r.sorted_at!),
    returnedSoFar: sorted,
  };
}

/**
 * The sum over the INCLUDED hotels of ONE grant (never across grants or payers). No included hotel
 * = no figures ("not available"), never zeros.
 */
export function esgTotal(hotels: readonly PortalEsgHotel[]): PortalEsgTotal {
  const inc = hotels.filter((h) => h.status === 'INCLUDED' && h.figures !== null);
  const counts = { included: inc.length, notOperational: hotels.length - inc.length };
  if (inc.length === 0) return { hotels: counts, figures: null };
  const unconverted = new Map<string, { q: Prisma.Decimal; n: number }>();
  const excluded = new Map<PortalEsgExclusion, number>();
  let litres = new Prisma.Decimal(0);
  let reuseN = 0;
  let reuseLitres = new Prisma.Decimal(0);
  const t = emptyFigures();
  for (const { figures: h } of inc) {
    if (!h) continue;
    t.delivered.crates += h.delivered.crates;
    t.delivered.occurrences += h.delivered.occurrences;
    if (h.deliveredLiquid.litres !== null) litres = litres.plus(h.deliveredLiquid.litres);
    t.deliveredLiquid.occurrences += h.deliveredLiquid.occurrences;
    t.deliveredLiquid.withoutFillLedger += h.deliveredLiquid.withoutFillLedger;
    for (const u of h.deliveredLiquid.unconverted) {
      const v = unconverted.get(u.unit) ?? { q: new Prisma.Decimal(0), n: 0 };
      unconverted.set(u.unit, { q: v.q.plus(u.quantity), n: v.n + u.occurrences });
    }
    reuseN += h.reuse.occurrences ?? 0;
    if (h.reuse.litres !== null) reuseLitres = reuseLitres.plus(h.reuse.litres);
    t.reuse.litresOccurrences += h.reuse.litresOccurrences;
    t.reuse.firstFill += h.reuse.firstFill;
    t.reuse.undocumented += h.reuse.undocumented;
    t.completedCyclesInPeriod += h.completedCyclesInPeriod;
    t.cohortReturnedSoFar.returned += h.cohortReturnedSoFar.returned;
    t.cohortReturnedSoFar.delivered += h.cohortReturnedSoFar.delivered;
    for (const e of h.excluded)
      excluded.set(e.reason, (excluded.get(e.reason) ?? 0) + e.occurrences);
  }
  t.deliveredLiquid.litres = litresOrUnavailable(litres, t);
  t.reuse = reuseFigures(t, reuseN, reuseLitres);
  t.deliveredLiquid.unconverted = [...unconverted].map(([unit, v]) => ({
    unit,
    quantity: v.q.toFixed(),
    occurrences: v.n,
  }));
  t.excluded = [...excluded].map(([reason, occurrences]) => ({ reason, occurrences }));
  return { hotels: counts, figures: t };
}

/** The longest period one report covers (bounded work per request). */
export const ESG_MAX_MONTHS = 12;
const monthsBetween = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
  Number(to.slice(5, 7)) -
  Number(from.slice(5, 7)) +
  1;

/** Figures that are never computed without a documented basis (002 #11, doc 011). */
export const ESG_UNAVAILABLE: PortalEsg['unavailable'] = [
  {
    metric: 'consumption',
    reason: 'Actual consumption is not measured; deliveries are not consumption.',
  },
  { metric: 'plasticSaved', reason: 'No approved methodology.' },
  { metric: 'co2e', reason: 'No approved methodology or emission factors.' },
  {
    metric: 'returnRate',
    reason: 'Cohort closure is not decided; only "returned so far" is shown.',
  },
];

/**
 * The whole answer for ONE explicitly named grant of the user and one period: per hotel and the
 * sum of the grant's included hotels. `null` = not this user's active grant (404). Reads only.
 */
export async function esgReport(
  db: Prisma.TransactionClient,
  userId: string,
  query: PortalEsgQuery,
  now: Date = new Date(),
): Promise<PortalEsg | null> {
  const q = portalEsgQuerySchema.parse(query);
  if (q.from > q.to) throw new RangeError('from after to');
  if (monthsBetween(q.from, q.to) > ESG_MAX_MONTHS) throw new RangeError('period too long');
  const windows = await esgWindows(db, userId, q.grantId, now);
  if (!windows) return null;
  const hotels = await esgFigures(db, windows, { from: q.from, to: q.to }, now);
  return portalEsgSchema.parse({
    grantId: q.grantId,
    from: q.from,
    to: q.to,
    asOf: now.toISOString(),
    hotels,
    total: esgTotal(hotels),
    unavailable: ESG_UNAVAILABLE,
  });
}
