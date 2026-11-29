// node --test docs/prototypes/071-hotel-margin.test.mjs — doc 071 §7 example (two circulations).
// Fictional data only: one fictional hotel, made-up prices and rates.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MarginError,
  closingDueMonth,
  companyView,
  hotelMonth,
  priceAt,
  unassignedCosts,
} from './071-hotel-margin.mjs';

const H = 'hotel-smysleny';
const net = { currency: 'CZK', vat: 'EXCLUDED' };
const prices = [
  {
    item: 'BOTTLE_330',
    unit: 'ks',
    price: '18.0000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
  {
    item: 'LABEL_HS',
    unit: 'ks',
    price: '2.5000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
  {
    item: 'PUMP_STD',
    unit: 'ks',
    price: '9.0000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
  {
    item: 'LIQ_HS',
    unit: 'l',
    price: '120.0000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
  // A new price from November …
  {
    item: 'LIQ_HS',
    unit: 'l',
    price: '130.0000',
    effectiveFrom: '2026-11-01',
    recordedAt: '2026-10-28',
    ...net,
  },
  // … corrected later for the same effective day (a new version, never an edit).
  {
    item: 'LIQ_HS',
    unit: 'l',
    price: '128.0000',
    effectiveFrom: '2026-11-01',
    recordedAt: '2026-11-20',
    ...net,
  },
];
const rates = [
  {
    item: 'OUTBOUND_CRATE',
    unit: 'crate',
    price: '95.0000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
  {
    item: 'RETURN_CRATE',
    unit: 'crate',
    price: '80.0000',
    effectiveFrom: '2026-09-01',
    recordedAt: '2026-08-25',
    ...net,
  },
];

// Every consumption is one core inventory movement with its own id (the cost key).
let movementSeq = 0;
const mv = () => `MV-${String(++movementSeq).padStart(4, '0')}`;
const newBottle = (on) => [
  { movementId: mv(), item: 'BOTTLE_330', itemKind: 'BOTTLE_BODY', unit: 'ks', qty: '1', on },
  { movementId: mv(), item: 'LABEL_HS', itemKind: 'LABEL', unit: 'ks', qty: '1', on },
  { movementId: mv(), item: 'PUMP_STD', itemKind: 'PUMP', unit: 'ks', qty: '1', on },
  { movementId: mv(), item: 'LIQ_HS', itemKind: 'LIQUID', unit: 'l', qty: '0.330', on },
];
// The refill: actual consumption is the fill only (washed pump from the pool, same bottle/label).
const refill = (on) => [
  { movementId: mv(), item: 'LIQ_HS', itemKind: 'LIQUID', unit: 'l', qty: '0.330', on },
];
const crate = (cycle, kind, consumed) =>
  Array.from({ length: 40 }, (_, i) => ({
    crateCycleId: cycle,
    bottleId: `B${String(i + 1).padStart(2, '0')}`,
    kind,
    consumed: consumed(kind === 'FIRST_USE' ? '2026-10-05' : '2026-11-04'),
  }));

// The authoritative closing's answer per invoice line (doc 069 §5a–§5c, `computeClosing`): the
// approved items of the line in any statement, and what is still open for it. Salesperson S1 has
// hotel H; the October and November items are approved in their own months.
const line = (lineId, hotelId, billedMonth, { items = [], open = null, company = false } = {}) => ({
  lineId,
  hotelId,
  billedMonth,
  companyHotel: company,
  approvedItems: items.map(([itemId, statementPeriod, amount]) => ({
    itemId,
    statementPeriod,
    amount,
  })),
  open,
});
const pending = (dueMonth, kind = 'REGULAR') => ({ state: 'PENDING', kind, dueMonth });

const input = {
  revenueLines: [
    { lineId: 'IL-1', hotelId: H, periodMonth: '2026-10', amount: '4500.00', cancelled: false },
    { lineId: 'IL-2', hotelId: H, periodMonth: '2026-11', amount: '4500.00', cancelled: false },
    { lineId: 'IL-3', hotelId: H, periodMonth: '2026-11', amount: '4500.00', cancelled: true }, // storno: out
  ],
  circulations: [
    ...crate('CC-1', 'FIRST_USE', newBottle), // circulation 1
    ...crate('CC-2', 'REFILL', refill), // circulation 2 (same 40 bottles)
  ],
  dispatches: [
    { hotelId: H, crateCycleId: 'CC-1', dispatchedOn: '2026-10-06' },
    { hotelId: H, crateCycleId: 'CC-2', dispatchedOn: '2026-11-05' },
  ],
  // The October crate comes back on 3 Nov: the return rate counts only then (November).
  returns: [
    {
      returnLineId: 'RL-1',
      kind: 'CRATE',
      hotelId: H,
      crateCycleId: 'CC-1',
      scannedOn: '2026-11-03',
    },
  ],
  commissionLines: [
    line('IL-1', H, '2026-10', { items: [['CI-1', '2026-10', '900.00']] }),
    line('IL-2', H, '2026-11', { items: [['CI-2', '2026-11', '900.00']] }),
    line('IL-3', H, '2026-11'), // cancelled before any approval: the closing has nothing for it
  ],
  prices,
  rates,
};

test('circulation 1 (October): a new bottle carries its packaging and fill; transport out at dispatch', () => {
  const r = hotelMonth(input, H, '2026-10', '2026-11-15');
  assert.equal(r.complete, true);
  assert.equal(r.revenue, '4500.00');
  // 40 × (18.00 + 2.50 + 9.00 + 0.330 × 120.00 = 69.10)
  assert.deepEqual(r.costs, {
    materials: '2764.00',
    outboundTransport: '95.00',
    returnTransport: '0.00', // not yet received
    commission: '900.00',
  });
  assert.equal(r.marginBeforeCommission, '1641.00');
  assert.equal(r.marginAfterCommission, '741.00');
});

test('circulation 2 (November): the refill carries the fill only; the return rate at the receipt', () => {
  const r = hotelMonth(input, H, '2026-11', '2026-11-15');
  assert.equal(r.complete, true);
  assert.equal(r.revenue, '4500.00'); // the cancelled line is out
  // 40 × 0.330 × 130.00 = 1716.00 — no bottle, label or pump again
  assert.deepEqual(r.costs, {
    materials: '1716.00',
    outboundTransport: '95.00',
    returnTransport: '80.00',
    commission: '900.00',
  });
  assert.equal(r.marginBeforeCommission, '2609.00');
  assert.equal(r.marginAfterCommission, '1709.00');
  assert.ok(r.lines.filter((l) => l.kind === 'MATERIAL').every((l) => l.item === 'LIQ_HS'));
  assert.equal(r.commissionState, 'APPROVED');
});

test('validity: the version in force on the day; a later correction applies only as of its recording', () => {
  assert.equal(priceAt(prices, 'LIQ_HS', '2026-10-31', '2026-12-01').price, '120.0000');
  assert.equal(priceAt(prices, 'LIQ_HS', '2026-11-04', '2026-11-15').price, '130.0000');
  assert.equal(priceAt(prices, 'LIQ_HS', '2026-11-04', '2026-12-01').price, '128.0000');
  assert.equal(priceAt(prices, 'LIQ_HS', '2026-08-31', '2026-12-01'), null);
  // Recomputed after the correction: 40 × 0.330 × 128.00 = 1689.60
  const r = hotelMonth(input, H, '2026-11', '2026-12-01');
  assert.equal(r.costs.materials, '1689.60');
  assert.equal(r.marginBeforeCommission, '2635.40');
});

test('a missing price makes the month visibly incomplete — never a zero cost, never a final margin', () => {
  const december = {
    ...input,
    revenueLines: [
      ...input.revenueLines,
      { lineId: 'IL-4', hotelId: H, periodMonth: '2026-12', amount: '4500.00', cancelled: false },
    ],
    circulations: [
      ...input.circulations,
      // Two replacement bottles with a new label variant that has no standard price yet.
      ...[1, 2].map((n) => ({
        crateCycleId: 'CC-3',
        bottleId: `N${n}`,
        kind: 'FIRST_USE',
        consumed: newBottle('2026-12-03').map((u) =>
          u.item === 'LABEL_HS' ? { ...u, item: 'LABEL_HS_V2' } : u,
        ),
      })),
    ],
    dispatches: [
      ...input.dispatches,
      { hotelId: H, crateCycleId: 'CC-3', dispatchedOn: '2026-12-04' },
    ],
    returns: [
      ...input.returns,
      {
        returnLineId: 'RL-2',
        kind: 'CRATE',
        hotelId: H,
        crateCycleId: 'CC-2',
        scannedOn: '2026-12-02',
      },
    ],
    // The closing has S1's December item, not approved yet: not the same as "no commission".
    commissionLines: [
      ...input.commissionLines,
      line('IL-4', H, '2026-12', { open: pending('2026-12') }),
    ],
  };
  const r = hotelMonth(december, H, '2026-12', '2026-12-31');
  assert.equal(r.complete, false);
  assert.equal(r.marginBeforeCommission, null);
  assert.equal(r.marginAfterCommission, null);
  assert.deepEqual(
    r.missing.map((m) => `${m.kind}:${m.item ?? m.detail}`),
    ['PRICE:LABEL_HS_V2', 'PRICE:LABEL_HS_V2', 'COMMISSION:NOT_YET_APPROVED'],
  );
  assert.equal(r.missing.at(-1).dueMonth, '2026-12');
  assert.equal(r.commissionState, 'NOT_YET_APPROVED');
  // The unapproved commission is never counted as a cost, not even as "known so far".
  assert.equal(r.costs.commission, '0.00');
  // What is known is still shown, labelled as known so far: 2 × (18 + 9 + 0.33 × 128) + 95 + 80.
  assert.equal(r.costs.materials, '138.48');
  assert.equal(r.knownCostsSoFar, '313.48');
});

test('a refill that reports the bottle, the label or the pump again is a data error, never priced', () => {
  const again = (rows) => ({
    ...input,
    circulations: [
      ...input.circulations.slice(0, 40),
      { ...input.circulations[40], consumed: rows },
    ],
  });
  const isPackaging = (e) => e instanceof MarginError && e.code === 'REFILL_CARRIES_PACKAGING';
  assert.throws(
    () => hotelMonth(again(newBottle('2026-11-04')), H, '2026-11', '2026-11-15'),
    isPackaging,
  );
  // The washed pump has no movement on main: a PUMP row on a refill would be a fictional cost.
  const washedPump = newBottle('2026-11-04').filter(
    (u) => u.itemKind !== 'LABEL' && u.itemKind !== 'BOTTLE_BODY',
  );
  assert.throws(() => hotelMonth(again(washedPump), H, '2026-11', '2026-11-15'), isPackaging);
});

test('a replacement really issued from stock is its own event: NEÚPLNÉ until the rule (Q3), never priced', () => {
  const replaced = {
    ...input,
    circulations: [
      ...input.circulations.slice(0, 40),
      {
        ...input.circulations[40],
        replacementIssues: [
          {
            movementId: 'MV-R1',
            item: 'PUMP_STD',
            itemKind: 'PUMP',
            unit: 'ks',
            qty: '1',
            on: '2026-11-04',
          },
        ],
      },
      ...input.circulations.slice(41),
    ],
  };
  const r = hotelMonth(replaced, H, '2026-11', '2026-11-15');
  assert.equal(r.complete, false);
  assert.deepEqual(r.missing, [
    { kind: 'REPLACEMENT_RULE_OPEN', item: 'PUMP_STD', on: '2026-11-04', bottleId: 'B01' },
  ]);
  assert.equal(r.costs.materials, '1716.00'); // the fill only; the replacement is not priced
  assert.equal(r.marginAfterCommission, null);
});

test('only CZK without VAT', () => {
  const eur = [{ ...prices[0], currency: 'EUR' }];
  assert.throws(() => priceAt(eur, 'BOTTLE_330', '2026-10-05', '2026-12-01'), /PRICE_NOT_CZK_NET/);
});

test('the hotel contribution is not the company result (overheads are never allocated)', () => {
  const nov = hotelMonth(input, H, '2026-11', '2026-11-15');
  const company = companyView(
    [nov],
    [
      { name: 'nájem (smyšlený)', amount: '15000.00' },
      { name: 'účetní (smyšlená)', amount: '3000.00' },
    ],
  );
  assert.deepEqual(company, {
    complete: true,
    contributions: '1709.00',
    unassigned: '0.00',
    overheads: '18000.00',
    result: '-16291.00',
  });
  assert.equal(companyView([hotelMonth(input, H, '2026-12', '2026-12-31')], []).complete, false);
});

// --- Firemní hotel: explicitly without commission (fixture) ------------------------------------
const F = 'hotel-firemni-smysleny';
const companyHotel = {
  ...input,
  revenueLines: [
    ...input.revenueLines,
    { lineId: 'IL-F1', hotelId: F, periodMonth: '2026-10', amount: '3000.00', cancelled: false },
  ],
  circulations: [
    ...input.circulations,
    ...Array.from({ length: 40 }, (_, i) => ({
      crateCycleId: 'CC-F1',
      bottleId: `F${String(i + 1).padStart(2, '0')}`,
      kind: 'FIRST_USE',
      consumed: newBottle('2026-10-07'),
    })),
  ],
  dispatches: [
    ...input.dispatches,
    { hotelId: F, crateCycleId: 'CC-F1', dispatchedOn: '2026-10-08' },
  ],
  // The closing: attribution in force with recipient null (Firemní hotel – bez provize), nothing
  // booked and nothing open for the line.
  commissionLines: [...input.commissionLines, line('IL-F1', F, '2026-10', { company: true })],
};

test('Firemní hotel: explicitly no commission is 0.00 and complete — not a missing approval', () => {
  const r = hotelMonth(companyHotel, F, '2026-10', '2026-11-15');
  assert.equal(r.complete, true);
  assert.equal(r.commissionState, 'NONE_COMPANY_HOTEL');
  assert.deepEqual(r.costs, {
    materials: '2764.00',
    outboundTransport: '95.00',
    returnTransport: '0.00',
    commission: '0.00',
  });
  assert.equal(r.marginBeforeCommission, '141.00');
  assert.equal(r.marginAfterCommission, '141.00');
  // Hotel H's October is unchanged by the other hotel's crate.
  assert.equal(hotelMonth(companyHotel, H, '2026-10', '2026-11-15').costs.materials, '2764.00');
});

test('the states come from the closing per line: pending, flagged, before start, unassigned', () => {
  const withF = (open, items = []) => ({
    ...companyHotel,
    commissionLines: [...input.commissionLines, line('IL-F1', F, '2026-10', { open, items })],
  });
  // S2's item for the line is not approved yet: never read as "without commission".
  const waiting = hotelMonth(withF(pending('2026-10')), F, '2026-10', '2026-11-15');
  assert.equal(waiting.commissionState, 'NOT_YET_APPROVED');
  assert.equal(waiting.complete, false);
  assert.equal(waiting.marginAfterCommission, null);
  // A closing flag (terms missing) blocks it.
  const flagged = hotelMonth(
    withF({ state: 'FLAG', code: 'TERMS_MISSING', dueMonth: null }),
    F,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(flagged.commissionState, 'BLOCKED');
  assert.deepEqual(
    flagged.missing.map((m) => m.detail),
    ['TERMS_MISSING'],
  );
  // No revision in force before the first paid month: the closing's own answer, 0.00 (Q14).
  const later = hotelMonth(
    withF({ state: 'UNRESOLVED', reason: 'BEFORE_COMMISSION_START' }),
    F,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(later.commissionState, 'NONE_BEFORE_START');
  assert.equal(later.complete, true);
  assert.equal(later.costs.commission, '0.00');
  // Nobody gets the line.
  const unassigned = hotelMonth(
    withF({ state: 'UNRESOLVED', reason: 'UNASSIGNED' }),
    F,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(unassigned.commissionState, 'UNASSIGNED');
  assert.deepEqual(unassigned.missing, [
    { kind: 'COMMISSION', detail: 'UNASSIGNED', lineId: 'IL-F1', dueMonth: null },
  ]);
  // A valid revenue line the closing has no answer for is never a zero.
  const silent = hotelMonth(
    { ...companyHotel, commissionLines: input.commissionLines },
    F,
    '2026-10',
    '2026-11-15',
  );
  assert.deepEqual(silent.missing, [
    { kind: 'COMMISSION', detail: 'NO_CLOSING_ANSWER', lineId: 'IL-F1' },
  ]);
});

// --- P1 (review 2026-11-29): a late line of an already approved month ---------------------------

test('a late invoice for an approved October: NEÚPLNÉ until its item is approved later, then counted once', () => {
  // S1's October statement was approved on 2 Nov without hotel H2. An invoice for H2's October
  // comes later: the closing makes it due in November (the month after S1's latest statement).
  const H2 = 'hotel-pozdni-smysleny';
  const due = closingDueMonth('2026-10', '2026-10');
  assert.equal(due, '2026-11');
  const base = {
    ...input,
    revenueLines: [
      ...input.revenueLines,
      { lineId: 'IL-L', hotelId: H2, periodMonth: '2026-10', amount: '2000.00', cancelled: false },
    ],
  };
  const before = hotelMonth(
    {
      ...base,
      commissionLines: [
        ...input.commissionLines,
        line('IL-L', H2, '2026-10', { open: pending(due) }),
      ],
    },
    H2,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(before.complete, false);
  assert.equal(before.commissionState, 'NOT_YET_APPROVED');
  assert.equal(before.missing.at(-1).dueMonth, '2026-11'); // later than the billed month
  assert.equal(before.costs.commission, '0.00'); // never counted before its approval…
  assert.equal(before.marginAfterCommission, null); // …and never an early zero margin
  // November approved: the item (statement period 2026-11) belongs to H2's OCTOBER, once.
  const after = {
    ...base,
    commissionLines: [
      ...input.commissionLines,
      line('IL-L', H2, '2026-10', { items: [['CI-L', '2026-11', '200.00']] }),
    ],
  };
  const oct = hotelMonth(after, H2, '2026-10', '2026-11-15');
  assert.equal(oct.commissionState, 'APPROVED');
  assert.equal(oct.costs.commission, '200.00');
  assert.deepEqual(
    oct.lines.filter((l) => l.kind === 'COMMISSION').map((l) => [l.key, l.statementPeriod]),
    [['COMMISSION:CI-L', '2026-11']],
  );
  assert.equal(hotelMonth(after, H2, '2026-11', '2026-11-15').costs.commission, '0.00');
  assert.equal(hotelMonth(after, H, '2026-11', '2026-11-15').costs.commission, '900.00');
});

test('a correction and a re-attribution to the Firemní hotel: NEÚPLNÉ until approved, then netted once', () => {
  // H's November: the approved item plus a correction the closing made due in December.
  const corrected = (open, items) => ({
    ...input,
    commissionLines: [
      line('IL-1', H, '2026-10', { items: [['CI-1', '2026-10', '900.00']] }),
      line('IL-2', H, '2026-11', { open, items }),
      line('IL-3', H, '2026-11'),
    ],
  });
  const open = hotelMonth(
    corrected(pending('2026-12', 'CORRECTION'), [['CI-2', '2026-11', '900.00']]),
    H,
    '2026-11',
    '2026-11-15',
  );
  assert.equal(open.commissionState, 'NOT_YET_APPROVED');
  assert.equal(open.costs.commission, '900.00'); // only what is approved, the rest is listed
  // H is re-attributed to the company from October (Firemní hotel): S1's October item is reversed
  // by a CORRECTION due in November; after its approval October nets to 0.00 — counted once each.
  const reattributed = (open, items) => ({
    ...input,
    commissionLines: [
      line('IL-1', H, '2026-10', { open, items, company: true }),
      ...input.commissionLines.slice(1),
    ],
  });
  const waiting = hotelMonth(
    reattributed(pending('2026-11', 'CORRECTION'), [['CI-1', '2026-10', '900.00']]),
    H,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(waiting.complete, false);
  const done = hotelMonth(
    reattributed(null, [
      ['CI-1', '2026-10', '900.00'],
      ['CI-1R', '2026-11', '-900.00'],
    ]),
    H,
    '2026-10',
    '2026-11-15',
  );
  assert.equal(done.complete, true);
  assert.equal(done.commissionState, 'APPROVED');
  assert.equal(done.costs.commission, '0.00');
  assert.equal(done.marginAfterCommission, done.marginBeforeCommission);
});

// --- P2 (review 2026-11-29): priceAsOf is not a snapshot of the sources -------------------------

test('price change vs source change: priceAsOf keeps the price versions, never the sources', () => {
  const nov = hotelMonth(input, H, '2026-11', '2026-11-15');
  // A price correction recorded after priceAsOf does not change the result…
  assert.equal(nov.priceAsOf, '2026-11-15');
  assert.equal(nov.costs.materials, '1716.00');
  // …but a source that arrives later does, with the same priceAsOf: a late return scan.
  const lateReturn = {
    ...input,
    dispatches: [
      ...input.dispatches,
      { hotelId: H, crateCycleId: 'CC-0', dispatchedOn: '2026-09-20' },
    ],
    returns: [
      ...input.returns,
      {
        returnLineId: 'RL-0',
        kind: 'CRATE',
        hotelId: H,
        crateCycleId: 'CC-0',
        scannedOn: '2026-11-10',
      },
    ],
  };
  const again = hotelMonth(lateReturn, H, '2026-11', '2026-11-15');
  assert.equal(again.costs.returnTransport, '160.00');
  assert.notEqual(again.marginAfterCommission, nov.marginAfterCommission);
});

test('a missing standard price still blocks the Firemní hotel (no commission is no shortcut)', () => {
  const noPump = { ...companyHotel, prices: prices.filter((p) => p.item !== 'PUMP_STD') };
  const r = hotelMonth(noPump, F, '2026-10', '2026-11-15');
  assert.equal(r.complete, false);
  assert.equal(r.commissionState, 'NONE_COMPANY_HOTEL');
  assert.equal(r.marginBeforeCommission, null);
  assert.equal(r.missing.filter((m) => m.kind === 'PRICE' && m.item === 'PUMP_STD').length, 40);
});

// --- Repack: the recipient is the hotel of the crate the bottle was dispatched in ---------------

test('a bottle filled in one crate and repacked into another is costed once, to the dispatched crate’s hotel', () => {
  const fill = newBottle('2026-11-10');
  const repacked = {
    ...companyHotel,
    revenueLines: [
      ...companyHotel.revenueLines,
      { lineId: 'IL-F2', hotelId: F, periodMonth: '2026-11', amount: '3000.00', cancelled: false },
    ],
    commissionLines: [
      ...companyHotel.commissionLines,
      line('IL-F2', F, '2026-11', { company: true }),
    ],
    // P1 was filled in CC-7 (cancelled, never dispatched) and repacked into CC-8 for hotel F.
    // A repack has no movement: the fill movements stay those of 10 Nov.
    circulations: [
      ...companyHotel.circulations,
      {
        crateCycleId: 'CC-8',
        bottleId: 'P1',
        kind: 'FIRST_USE',
        filledInCrateCycleId: 'CC-7',
        consumed: fill,
      },
    ],
    dispatches: [
      ...companyHotel.dispatches,
      { hotelId: F, crateCycleId: 'CC-8', dispatchedOn: '2026-11-12' },
    ],
  };
  const f = hotelMonth(repacked, F, '2026-11', '2026-11-15');
  // 18.00 + 2.50 + 9.00 + 0.330 × 130.00 = 72.40, once
  assert.equal(f.costs.materials, '72.40');
  assert.deepEqual(
    f.lines.filter((l) => l.kind === 'MATERIAL').map((l) => [l.key, l.crateCycleId]),
    fill.map((u) => [`MATERIAL:${u.movementId}`, 'CC-8']),
  );
  // Hotel H's November is untouched.
  assert.equal(hotelMonth(repacked, H, '2026-11', '2026-11-15').costs.materials, '1716.00');

  // If the core ever reported the same fill under the old crate too, it is a data error.
  const twice = {
    ...repacked,
    circulations: [
      ...repacked.circulations,
      { crateCycleId: 'CC-2', bottleId: 'P1', kind: 'FIRST_USE', consumed: fill },
    ],
  };
  assert.throws(
    () => hotelMonth(twice, H, '2026-11', '2026-11-15'),
    (e) => e instanceof MarginError && e.code === 'DUPLICATE_COST_KEY',
  );
  // A circulation of a crate that was never dispatched has no recipient: refused, never guessed.
  const orphan = {
    ...repacked,
    circulations: [
      ...repacked.circulations,
      {
        crateCycleId: 'CC-7',
        bottleId: 'P2',
        kind: 'FIRST_USE',
        consumed: newBottle('2026-11-10'),
      },
    ],
  };
  assert.throws(
    () => hotelMonth(orphan, F, '2026-11', '2026-11-15'),
    (e) => e instanceof MarginError && e.code === 'CIRCULATION_NOT_DISPATCHED',
  );
});

test('every amount has one unique key: a crate dispatched or returned twice is refused', () => {
  const r = hotelMonth(input, H, '2026-11', '2026-11-15');
  const keys = [...r.revenueKeys, ...r.lines.map((l) => l.key)];
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('REVENUE:IL-2') && !keys.includes('REVENUE:IL-3'));
  assert.ok(
    keys.includes('OUTBOUND:CC-2') &&
      keys.includes('RETURN:RL-1') &&
      keys.includes('COMMISSION:CI-2'),
  );
  const dup = (patch) => () => hotelMonth({ ...input, ...patch }, H, '2026-11', '2026-11-15');
  const isDup = (e) => e instanceof MarginError && e.code === 'DUPLICATE_COST_KEY';
  assert.throws(dup({ dispatches: [...input.dispatches, input.dispatches[1]] }), isDup);
  assert.throws(
    dup({ returns: [...input.returns, { ...input.returns[0], returnLineId: 'RL-9' }] }),
    isDup,
  );
  assert.throws(
    dup({
      commissionLines: [
        ...input.commissionLines,
        line('IL-9', H, '2026-11', { items: [['CI-2', '2026-12', '900.00']] }),
      ],
    }),
    isDup,
  );
});

// --- Returns without a proven cycle or hotel: unassigned, never auto-assigned -------------------

test('a return without a proven cycle or hotel is an unassigned cost for the admin, never a hotel’s', () => {
  const loose = {
    ...input,
    returns: [
      ...input.returns,
      // A box without a crate QR, put on a receipt where the operator picked hotel H.
      {
        returnLineId: 'RL-B1',
        kind: 'CONTAINER',
        crateCycleId: null,
        hotelId: null,
        receiptHotelId: H,
        scannedOn: '2026-11-07',
      },
      // A scanned crate whose dispatch hotel the core cannot prove.
      {
        returnLineId: 'RL-B2',
        kind: 'CRATE',
        crateCycleId: 'CC-X',
        hotelId: null,
        scannedOn: '2026-11-08',
      },
    ],
  };
  // Hotel H's November keeps only its own scanned crate (80.00), nothing from the receipt hint.
  const h = hotelMonth(loose, H, '2026-11', '2026-11-15');
  assert.equal(h.costs.returnTransport, '80.00');
  assert.equal(h.marginAfterCommission, '1709.00');
  const u = unassignedCosts(loose, '2026-11', '2026-11-15');
  assert.deepEqual(u, {
    complete: true,
    missing: [],
    rows: [
      { key: 'RETURN:RL-B1', reason: 'NO_CYCLE', receiptHotelHint: H, cost: '80.00' },
      { key: 'RETURN:RL-B2', reason: 'NO_HOTEL', receiptHotelHint: null, cost: '80.00' },
    ],
    total: '160.00',
  });
  // In the company result, not in any contribution: 1709.00 − 160.00 − 18000.00.
  assert.deepEqual(companyView([h], [{ name: 'nájem (smyšlený)', amount: '18000.00' }], u), {
    complete: true,
    contributions: '1709.00',
    unassigned: '160.00',
    overheads: '18000.00',
    result: '-16451.00',
  });
  // The return rate counts on the scan day: the same box scanned in December is not November's.
  assert.equal(unassignedCosts(loose, '2026-12', '2026-12-31').rows.length, 0);
});
