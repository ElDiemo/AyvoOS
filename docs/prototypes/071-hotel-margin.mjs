// Doc 071 / ADR 0049 — an isolated model of the hotel margin overview (hotel × month), first
// DEV version. PROPOSAL: pure functions over fictional data; no database, no network, nothing
// imported by the application.
//
// Owner decisions (2026-11-19) encoded here:
//   - standard prices are entered in Finance and are effective from a date; nothing is valued
//     from goods receipts;
//   - the core supplies only actual consumption and events; Finance prices them;
//   - a new bottle carries its packaging and fill per actual consumption; a refill carries the
//     fill only — the bottle, the label and the reused (washed) pump are never counted again;
//   - outbound transport per crate at dispatch; the return rate only at the receipt of that
//     returned crate;
//   - the overview shows revenue, costs (incl. transport and commissions) and the margin
//     before / after commission, separately; a hotel's contribution is not the company result.
// Everything else (CZK without VAT, the validity rule, rounding, the month of a cost, how a
// missing price shows) is marked PROPOSAL in doc 071.

export class MarginError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
  }
}

// --- exact decimals ------------------------------------------------------------------------------
// Money in hundredths (BigInt), standard prices with up to 4 decimals, quantities with up to 3.

function fixed(text, places, code) {
  const m = new RegExp(`^(-?)(\\d+)(?:\\.(\\d{1,${places}}))?$`).exec(String(text));
  if (!m) throw new MarginError(code, String(text));
  const v = BigInt(m[2]) * 10n ** BigInt(places) + BigInt((m[3] ?? '').padEnd(places, '0'));
  return m[1] ? -v : v;
}
export const cents = (t) => fixed(t, 2, 'AMOUNT_INVALID');
const price4 = (t) => fixed(t, 4, 'PRICE_INVALID');
const qty3 = (t) => fixed(t, 3, 'QUANTITY_INVALID');
export function text(c) {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}
/** qty × price, half-up to 0.01 CZK (PROPOSAL: once per cost line). */
function lineCost(qtyText, priceText) {
  const raw = qty3(qtyText) * price4(priceText); // 10^-7 CZK
  const neg = raw < 0n;
  const a = neg ? -raw : raw;
  const c = (a + 50_000n) / 100_000n;
  return neg ? -c : c;
}

// --- standard prices and rates (append-only versions in Finance) ---------------------------------

/**
 * The version in force for `item` on `date` (PROPOSAL, doc 071 §4):
 * the greatest `effectiveFrom` ≤ date; among versions with that same `effectiveFrom`, the latest
 * `recordedAt` that is ≤ `priceAsOf`. Only CZK without VAT.
 * `priceAsOf` fixes the CHOICE OF PRICE VERSIONS only. It is not a snapshot of the sources: a late
 * invoice, a recipient correction, a commission or a return that arrives later changes the result
 * of the same `priceAsOf` (review 2026-11-29 P2; the test "price change vs source change").
 */
export function priceAt(versions, item, date, priceAsOf) {
  const candidates = versions.filter(
    (v) => v.item === item && v.effectiveFrom <= date && v.recordedAt <= priceAsOf,
  );
  if (candidates.length === 0) return null;
  for (const v of candidates)
    if (v.currency !== 'CZK' || v.vat !== 'EXCLUDED')
      throw new MarginError('PRICE_NOT_CZK_NET', `${item} ${v.effectiveFrom}`);
  candidates.sort((a, b) =>
    a.effectiveFrom === b.effectiveFrom
      ? a.recordedAt.localeCompare(b.recordedAt)
      : a.effectiveFrom.localeCompare(b.effectiveFrom),
  );
  return candidates.at(-1);
}

const monthOf = (day) => day.slice(0, 7);

/**
 * Item kinds a refill must never carry (owner 2026-11-19; review 2026-11-29 P2): the old body, the
 * old label and the washed pump are not consumed again. On `main` (bf0133c) the refill's FILL
 * skips the recipe's PUMP lines and the washed pump comes from the pool without any movement
 * (filling.service.ts), so a PUMP row on a refill is a data error, never a cost of a washed pump.
 * A replacement really issued from stock is a different, explicit event (`replacementIssues`).
 */
const NEVER_ON_REFILL = new Set(['BOTTLE_BODY', 'LABEL', 'PUMP']);

/**
 * Every amount has one unique key (PROPOSAL, doc 071 §3.3), so nothing is ever counted twice —
 * not across hotels, months or a repack:
 *   REVENUE:<invoiceLineId>  MATERIAL:<inventoryMovementId>  OUTBOUND:<crateCycleId>
 *   RETURN:<returnReceiptLineId>  COMMISSION:<statementItemId>
 * A duplicate key (or a crate cycle returned twice) is a data error of the whole input, never
 * priced. Checked over the whole input, not only the hotel × month being computed.
 */
export function assertUniqueKeys(input) {
  const seen = new Set();
  const once = (key) => {
    if (seen.has(key)) throw new MarginError('DUPLICATE_COST_KEY', key);
    seen.add(key);
  };
  for (const l of input.revenueLines) once(`REVENUE:${l.lineId}`);
  for (const c of input.circulations)
    for (const u of [...c.consumed, ...(c.replacementIssues ?? [])])
      once(`MATERIAL:${u.movementId}`);
  for (const d of input.dispatches) once(`OUTBOUND:${d.crateCycleId}`);
  for (const r of input.returns) {
    once(`RETURN:${r.returnLineId}`);
    if (r.crateCycleId) once(`RETURNED_CYCLE:${r.crateCycleId}`);
  }
  for (const l of input.commissionLines) {
    once(`COMMISSION_LINE:${l.lineId}`);
    for (const i of l.approvedItems) once(`COMMISSION:${i.itemId}`);
  }
}

/**
 * The closing's due-month rule (doc 069 §5a; `computeClosing` in
 * apps/api/src/finance/commission-closing.ts): a line is due in its earliest month, or in the month
 * after the salesperson's latest approved statement if that one is already that late. Only to
 * show, in the tests, that the fixtures' due months are the closing's own — never a second
 * calculation: the margin reads the closing's answer per line, it never computes a rate.
 */
export function closingDueMonth(earliest, latestStatementPeriod) {
  if (!latestStatementPeriod || latestStatementPeriod < earliest) return earliest;
  const [y, m] = latestStatementPeriod.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * The commission of a hotel × month (PROPOSAL, doc 071 §3.4; review 2026-11-29 P1) — read from
 * the AUTHORITATIVE closing per source line, never from "the salesperson's statement for M exists".
 * A line billed for M can be due in a later statement (a late invoice after M was approved, a
 * correction, a re-attribution — `computeClosing` moves it to the month after the latest
 * statement), so an approved statement of M without the hotel proves nothing.
 *   commissionLines  one per Finance invoice line of the hotel and billed month (also a cancelled
 *                    one that was booked), with the closing's answer for it:
 *     {lineId, hotelId, billedMonth, companyHotel,
 *      approvedItems: [{itemId, statementPeriod, amount}]  — every REGULAR / CORRECTION item of
 *                     the line in an APPROVED statement, whatever the statement's period
 *      open: null — the closing has nothing more for the line
 *          | {state: 'PENDING', kind: 'REGULAR'|'CORRECTION', dueMonth}  — an item not approved yet
 *          | {state: 'FLAG', code, dueMonth}  — TERMS_MISSING, CURRENCY_UNSUPPORTED,
 *                     BEFORE_COMMISSION_START (attribution in force, k < 1), EARLIER_PERIOD_OPEN
 *          | {state: 'UNRESOLVED', reason: 'UNASSIGNED'|'BEFORE_COMMISSION_START'}}
 * States of the hotel × month:
 *   NONE_COMPANY_HOTEL  every line settled, Firemní hotel, no item: 0.00 explicit, complete
 *   NONE_BEFORE_START   every line is the closing's UNRESOLVED BEFORE_COMMISSION_START (no revision
 *                       in force before the first paid month): 0.00, complete — recommended
 *                       default for the owner (Q14)
 *   APPROVED            every line settled: Σ of the approved items (a reversal may net to 0.00)
 *   NOT_YET_APPROVED    an item still waits for approval (its due month may be later than M), or a
 *                       valid revenue line has no answer of the closing: NEÚPLNÉ
 *   BLOCKED             a closing flag on a line: NEÚPLNÉ
 *   UNASSIGNED          a line nobody gets (no attribution): NEÚPLNÉ
 */
function commissionOf(input, hotelId, month, revenueRows) {
  const rows = input.commissionLines.filter(
    (l) => l.hotelId === hotelId && l.billedMonth === month,
  );
  const missing = [];
  let beforeStart = 0;
  for (const l of rows) {
    if (!l.open) continue;
    if (l.open.state === 'UNRESOLVED' && l.open.reason === 'BEFORE_COMMISSION_START') {
      beforeStart++;
      continue;
    }
    missing.push({
      kind: 'COMMISSION',
      detail:
        l.open.state === 'PENDING'
          ? 'NOT_YET_APPROVED'
          : l.open.state === 'FLAG'
            ? l.open.code
            : l.open.reason,
      lineId: l.lineId,
      dueMonth: l.open.dueMonth ?? null,
    });
  }
  for (const r of revenueRows)
    if (!rows.some((l) => l.lineId === r.lineId))
      missing.push({ kind: 'COMMISSION', detail: 'NO_CLOSING_ANSWER', lineId: r.lineId });
  const items = rows.flatMap((l) => l.approvedItems);
  const has = (d) => missing.some((m) => m.detail === d);
  const flagged = missing.some(
    (m) => !['NOT_YET_APPROVED', 'NO_CLOSING_ANSWER', 'UNASSIGNED'].includes(m.detail),
  );
  const state = has('UNASSIGNED')
    ? 'UNASSIGNED'
    : flagged
      ? 'BLOCKED'
      : missing.length
        ? 'NOT_YET_APPROVED'
        : items.length === 0 && rows.length > 0 && beforeStart === rows.length
          ? 'NONE_BEFORE_START'
          : items.length === 0 && rows.length > 0 && rows.every((l) => l.companyHotel)
            ? 'NONE_COMPANY_HOTEL'
            : 'APPROVED';
  return {
    state,
    missing,
    amount: items.reduce((s, i) => s + cents(i.amount), 0n),
    lines: items.map((i) => ({
      key: `COMMISSION:${i.itemId}`,
      statementPeriod: i.statementPeriod,
      cost: cents(i.amount),
    })),
  };
}

/**
 * Hotel × month overview. Inputs as the core contract and Finance rows of doc 071 §3:
 *   revenueLines   Finance invoice lines {lineId, hotelId, periodMonth, amount, cancelled}
 *   dispatches     core: crates dispatched {crateCycleId, hotelId, dispatchedOn} — the
 *                  recipient of everything in that crate
 *   circulations   core: one per bottle in a dispatched crate {crateCycleId (the crate it was
 *                  dispatched in), bottleId, kind: FIRST_USE|REFILL, filledInCrateCycleId?,
 *                  consumed: [{movementId, item, itemKind, unit, qty, on}]} — actual consumption
 *                  only, no prices, and no hotel of its own: a bottle repacked after filling
 *                  belongs to the hotel of the crate it was dispatched in
 *   returns        core: return receipt lines {returnLineId, kind: CRATE|CONTAINER,
 *                  crateCycleId|null, hotelId|null, scannedOn} — CRATE = the crate's QR scanned
 *                  at the receipt (the DB allows it only for a delivered cycle held by its live
 *                  allocation); hotelId = the hotel of that cycle's dispatch, never the hotel
 *                  picked on the receipt; scannedOn = the Prague day of that scan
 *   commissionLines   the authoritative closing's answer per invoice line, see commissionOf
 *   prices         Finance standard prices [{item, unit, price, currency, vat, effectiveFrom,
 *                  recordedAt}]
 *   rates          Finance transport rates [{item: 'OUTBOUND_CRATE'|'RETURN_CRATE', …}]
 */
export function hotelMonth(input, hotelId, month, priceAsOf) {
  assertUniqueKeys(input);
  const missing = [];
  const lines = [];

  // Revenue: valid invoice lines of the hotel for the billed month (without VAT).
  const revenueRows = input.revenueLines.filter(
    (l) => l.hotelId === hotelId && l.periodMonth === month && !l.cancelled,
  );
  const revenue = revenueRows.reduce((s, l) => s + cents(l.amount), 0n);
  if (revenueRows.length === 0) missing.push({ kind: 'REVENUE', detail: 'no valid invoice line' });

  const dispatchOf = new Map(input.dispatches.map((d) => [d.crateCycleId, d]));

  // Materials: bottles in crates dispatched to the hotel in the month (PROPOSAL: the dispatch
  // month), each consumption priced on its own day. The recipient comes from the dispatch, never
  // from where the bottle was filled: a repack moves no cost and consumes nothing.
  let materials = 0n;
  for (const c of input.circulations) {
    const d = dispatchOf.get(c.crateCycleId);
    if (!d) throw new MarginError('CIRCULATION_NOT_DISPATCHED', `${c.bottleId} ${c.crateCycleId}`);
    if (d.hotelId !== hotelId || monthOf(d.dispatchedOn) !== month) continue;
    // A replacement really issued from stock (e.g. a broken pump replaced) is its own core event,
    // never a washed pump. Its price waits for the owner's rule (Q3): NEÚPLNÉ, never priced, never 0.
    for (const u of c.replacementIssues ?? [])
      missing.push({ kind: 'REPLACEMENT_RULE_OPEN', item: u.item, on: u.on, bottleId: c.bottleId });
    for (const u of c.consumed) {
      if (c.kind === 'REFILL' && NEVER_ON_REFILL.has(u.itemKind))
        throw new MarginError('REFILL_CARRIES_PACKAGING', `${c.bottleId} ${u.item}`);
      const p = priceAt(input.prices, u.item, u.on, priceAsOf);
      if (!p || p.unit !== u.unit) {
        missing.push({ kind: 'PRICE', item: u.item, on: u.on, bottleId: c.bottleId });
        continue;
      }
      const cost = lineCost(u.qty, p.price);
      materials += cost;
      lines.push({
        key: `MATERIAL:${u.movementId}`,
        kind: 'MATERIAL',
        item: u.item,
        circulation: c.kind,
        crateCycleId: c.crateCycleId,
        cost,
      });
    }
  }

  // Outbound transport: one rate per crate at its dispatch.
  let outbound = 0n;
  for (const d of input.dispatches) {
    if (d.hotelId !== hotelId || monthOf(d.dispatchedOn) !== month) continue;
    const r = priceAt(input.rates, 'OUTBOUND_CRATE', d.dispatchedOn, priceAsOf);
    if (!r) missing.push({ kind: 'RATE', item: 'OUTBOUND_CRATE', on: d.dispatchedOn });
    else {
      const cost = lineCost('1', r.price);
      outbound += cost;
      lines.push({ key: `OUTBOUND:${d.crateCycleId}`, kind: 'OUTBOUND', cost });
    }
  }

  // Return transport: only at the scan of that returned crate. A line without a proven cycle or
  // hotel is never a hotel's cost: it goes to unassignedCosts for the admin (doc 071 §3.5).
  let returnTransport = 0n;
  for (const r of input.returns) {
    if (!returnAssigned(r) || r.hotelId !== hotelId || monthOf(r.scannedOn) !== month) continue;
    const rate = priceAt(input.rates, 'RETURN_CRATE', r.scannedOn, priceAsOf);
    if (!rate) missing.push({ kind: 'RATE', item: 'RETURN_CRATE', on: r.scannedOn });
    else {
      const cost = lineCost('1', rate.price);
      returnTransport += cost;
      lines.push({ key: `RETURN:${r.returnLineId}`, kind: 'RETURN', cost });
    }
  }

  // Commission: explicitly none ≠ not yet approved (commissionOf).
  const commission = commissionOf(input, hotelId, month, revenueRows);
  missing.push(...commission.missing);
  for (const l of commission.lines) lines.push({ ...l, kind: 'COMMISSION' });

  const complete = missing.length === 0;
  const before = revenue - materials - outbound - returnTransport;
  return {
    hotelId,
    month,
    // Only the choice of price versions; the sources are as read now (no source snapshot in v1).
    priceAsOf,
    complete,
    missing,
    revenue: text(revenue),
    revenueKeys: revenueRows.map((l) => `REVENUE:${l.lineId}`),
    costs: {
      materials: text(materials),
      outboundTransport: text(outbound),
      returnTransport: text(returnTransport),
      commission: text(commission.amount),
    },
    commissionState: commission.state,
    // An incomplete month never shows a margin as if it were final (doc 071 §5).
    marginBeforeCommission: complete ? text(before) : null,
    marginAfterCommission: complete ? text(before - commission.amount) : null,
    knownCostsSoFar: text(materials + outbound + returnTransport + commission.amount),
    lines,
  };
}

/** A return line is a hotel's cost only with a scanned crate, its cycle and that cycle's hotel. */
const returnAssigned = (r) => r.kind === 'CRATE' && r.crateCycleId !== null && r.hotelId !== null;

/**
 * Unassigned costs of a month (PROPOSAL, DEV default for the owner to confirm, doc 071 §3.5):
 * return lines without a proven cycle (a box without a QR, CONTAINER) or without its hotel. They
 * are shown to the admin as „nezařazený náklad“ with the reason, and never assigned to a hotel
 * automatically — not even to the hotel picked on the receipt (shown only as a hint).
 */
export function unassignedCosts(input, month, priceAsOf) {
  assertUniqueKeys(input);
  const rows = [];
  const missing = [];
  for (const r of input.returns) {
    if (returnAssigned(r) || monthOf(r.scannedOn) !== month) continue;
    const reason = r.kind !== 'CRATE' || r.crateCycleId === null ? 'NO_CYCLE' : 'NO_HOTEL';
    const rate = priceAt(input.rates, 'RETURN_CRATE', r.scannedOn, priceAsOf);
    if (!rate) {
      missing.push({ kind: 'RATE', item: 'RETURN_CRATE', on: r.scannedOn });
      continue;
    }
    rows.push({
      key: `RETURN:${r.returnLineId}`,
      reason,
      receiptHotelHint: r.receiptHotelId ?? null,
      cost: text(lineCost('1', rate.price)),
    });
  }
  return {
    complete: missing.length === 0,
    missing,
    rows,
    total: text(rows.reduce((s, r) => s + cents(r.cost), 0n)),
  };
}

/**
 * DEFINITION ONLY — not part of the v1 overview, which shows no sum over hotels (ADR 0049 §4: no
 * common Finance + core moment is claimed).
 * The company result is NOT the sum of hotel contributions: rent, the accountant, wages and other
 * overheads are never allocated to a hotel in v1 (doc 071 §6). Shown apart, for contrast only.
 */
export function companyView(hotelRows, overheads, unassigned = null) {
  if (hotelRows.some((r) => !r.complete) || (unassigned && !unassigned.complete))
    return {
      complete: false,
      contributions: null,
      unassigned: null,
      overheads: null,
      result: null,
    };
  const contributions = hotelRows.reduce((s, r) => s + cents(r.marginAfterCommission), 0n);
  const loose = unassigned ? cents(unassigned.total) : 0n;
  const over = overheads.reduce((s, o) => s + cents(o.amount), 0n);
  return {
    complete: true,
    contributions: text(contributions),
    // Real costs of no hotel (doc 071 §3.5): in the company result, never in a contribution.
    unassigned: text(loose),
    overheads: text(over),
    result: text(contributions - loose - over),
  };
}
