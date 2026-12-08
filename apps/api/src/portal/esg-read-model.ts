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
  const out: EsgWindow[] = [];
  // A hotel the grant opens for its invoices only is not part of ESG at all: not listed, no name.
  for (const h of grant.hotels.filter((x) => x.access === 'OPERATIONS')) {
    const own = fences.filter((f) => f.hotelId === h.hotelId);
    if (!isOperational(h, own, today)) {
      out.push({ hotelId: h.hotelId, name: h.hotel.name, window: null });
      continue;
    }
    // Walk back the replacement chain (same payer by rule) while it held the hotel with OPERATIONS.
    let from = grant.grantedAt;
    let cursor = grant.replacesId;
    while (cursor) {
      const prev = await db.portalGrant.findUnique({
        where: { id: cursor },
        include: { hotels: { where: { hotelId: h.hotelId } } },
      });
      if (!prev || prev.payerCustomerId !== grant.payerCustomerId) break;
      if (prev.hotels[0]?.access !== 'OPERATIONS') break;
      from = prev.grantedAt;
      cursor = prev.replacesId;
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
      const end = await endOfPragueDay(db, d.toISOString().slice(0, 10));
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
    WITH alloc AS (
      SELECT a."id" AS "alloc", a."cycle_id", o."hotel_id",
             count(pp."delivered_at")::int AS "delivered_parcels",
             min(pp."delivered_at") AS "delivered_at"
        FROM "order_crate_allocations" a
        JOIN "orders" o ON o."id" = a."order_id"
        JOIN "shipment_parcels" sp ON sp."allocation_id" = a."id"
        LEFT JOIN "shipment_parcel_progress" pp ON pp."parcel_id" = sp."id"
       WHERE a."released_at" IS NULL
         AND o."hotel_id" = ANY(${open.map((w) => w.hotelId)}::uuid[])
       GROUP BY 1, 2, 3
      -- Only what the period needs: allocations delivered in it (the period's cohort, with its
      -- later returns) or with a SORTED in it (cycles completed in the period) — never the
      -- hotels' whole history.
      HAVING count(pp."delivered_at") >= 1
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
               AND e."type" = 'FILLED') AS "fill"
      FROM alloc al
      JOIN "order_allocation_bottles" ab ON ab."allocation_id" = al."alloc"`;

  return windows.map((w) => {
    const hotel = emptyHotel(w);
    if (!w.window) return hotel;
    const f = emptyFigures();
    const excluded = new Map<string, number>();
    const crates = new Set<string>();
    let litres = new Prisma.Decimal(0);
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
      }
    }
    f.delivered.crates = crates.size;
    f.deliveredLiquid.litres = litresOrUnavailable(litres, f);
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
    completedCyclesInPeriod: 0,
    cohortReturnedSoFar: { returned: 0, delivered: 0 },
    excluded: [],
  };
}

/**
 * One occurrence against the hotel's access window, the period and the moment of the report
 * (pure; unit tested).
 * - AMBIGUOUS: its allocation has more than one delivered parcel, the bottle has more than one
 *   FILLED event in that cycle, or its SORTED is dated before its delivery — the attribution or
 *   the dates are not safe, so it is never counted.
 * - BEFORE_ACCESS_WINDOW: delivered outside the window (no safely traceable right of this payer).
 * Exclusions are reported only for occurrences delivered in the period (coverage of the period).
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
  const delivered = inPeriod(r.delivered_at);
  if (
    r.delivered_parcels !== 1 ||
    r.filled_events > 1 ||
    (r.sorted_at !== null && r.sorted_at < r.delivered_at)
  )
    return { excluded: delivered ? 'AMBIGUOUS' : null, ...none };
  if (!inWindow(r.delivered_at))
    return { excluded: delivered ? 'BEFORE_ACCESS_WINDOW' : null, ...none };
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
    t.completedCyclesInPeriod += h.completedCyclesInPeriod;
    t.cohortReturnedSoFar.returned += h.cohortReturnedSoFar.returned;
    t.cohortReturnedSoFar.delivered += h.cohortReturnedSoFar.delivered;
    for (const e of h.excluded)
      excluded.set(e.reason, (excluded.get(e.reason) ?? 0) + e.occurrences);
  }
  t.deliveredLiquid.litres = litresOrUnavailable(litres, t);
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
