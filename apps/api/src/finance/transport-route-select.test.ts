import type { FinanceTransportMovement } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import { computeResult } from './ayvo-result.js';
import { priceTransport, selectRoute, type RouteRow } from './transport-route-select.js';
import type { RateRow } from './transport-rates.service.js';

const D = (v: string) => new Prisma.Decimal(v);
const T0 = new Date('2027-03-01T08:00:00Z');
const LATER = new Date('2027-03-20T08:00:00Z');
const NOW = new Date('2027-04-02T08:00:00Z');

function rateRow(
  code: string,
  o: Partial<RateRow> & { price?: string; source?: string; from?: string; recordedAt?: Date } = {},
): RateRow {
  const { price = '100', source = 'QUOTE', from = '2027-03-01', recordedAt = T0, ...line } = o;
  return {
    id: `id-${code}`,
    serial: 1n,
    code,
    carrier: 'PPL',
    service: 'Parcel',
    siteCode: 'CZ-PREROV-01',
    countryCode: 'CZ',
    postalFrom: null,
    postalTo: null,
    direction: 'OUTBOUND',
    model: 'PER_CRATE',
    palletUnit: null,
    createdAt: T0,
    createdBy: 'u',
    createdByName: 'U',
    requestId: 'r',
    versions: [
      {
        id: `v-${code}`,
        revision: 1n,
        rateId: `id-${code}`,
        effectiveFrom: new Date(`${from}T00:00:00Z`),
        source,
        cratePrice: line.model === 'PALLET_BAND' ? null : D(price),
        cratesPerPallet: line.model === 'PALLET_BAND' ? 12 : null,
        palletTareKg: null,
        palletLengthMm: null,
        palletWidthMm: null,
        palletHeightMm: null,
        stackable: null,
        volumetricKgPerM3: null,
        chargeableRuleScope: null,
        minChargeableKg: null,
        chargeableStepKg: null,
        reason: 'x',
        recordedAt,
        recordedBy: 'u',
        recordedByName: 'U',
        requestId: `rq-${code}`,
        bands:
          line.model === 'PALLET_BAND'
            ? [{ versionId: `v-${code}`, fromKg: D('0'), toKg: D('500'), price: D('900') }]
            : [],
        surcharges: [],
      },
    ],
    ...line,
  } as RateRow;
}

const rateOf = (r: RateRow) => ({
  id: r.id,
  code: r.code,
  siteCode: r.siteCode,
  countryCode: r.countryCode,
  postalFrom: r.postalFrom,
  postalTo: r.postalTo,
});
function routeRow(
  code: string,
  rate: RateRow,
  o: Partial<RouteRow> & { from?: string; recordedAt?: Date } = {},
): RouteRow {
  const { from = '2027-03-01', recordedAt = T0, ...key } = o;
  return {
    code,
    scope: 'ZONE',
    direction: 'OUTBOUND',
    siteCode: 'CZ-PREROV-01',
    countryCode: 'CZ',
    postalFrom: null,
    postalTo: null,
    hotelId: null,
    versions: [
      {
        effectiveFrom: new Date(`${from}T00:00:00Z`),
        recordedAt,
        revision: 1n,
        rate: rateOf(rate),
      },
    ],
    ...key,
  };
}

const move = (o: Partial<FinanceTransportMovement> = {}): FinanceTransportMovement => ({
  direction: 'OUTBOUND',
  day: '2027-03-10',
  ref: 'SHP-000001',
  hotelId: 'hotel-a',
  hotelCode: 'H-A',
  siteCode: 'CZ-PREROV-01',
  countryCode: 'CZ',
  postalCode: '750 02',
  crates: 3,
  ...o,
});

const ppl = rateRow('TR-000001', { price: '150' });
const geis = rateRow('TR-000002', { price: '250', carrier: 'GEIS' });
const zoneAll = routeRow('RT-000001', ppl);
const zone750 = routeRow('RT-000002', geis, { postalFrom: '75000', postalTo: '75099' });
const hotelKey = {
  scope: 'HOTEL',
  siteCode: null,
  countryCode: null,
  hotelId: 'hotel-a',
} as const;
const hotelA = routeRow('RT-000003', geis, hotelKey);

describe('selectRoute (ADR 0051)', () => {
  it('the hotel exception first; another hotel takes the zone default', () => {
    expect(selectRoute(move(), [zoneAll, hotelA], '2027-03-10', NOW)).toEqual({
      status: 'OK',
      source: 'HOTEL',
      routeCode: 'RT-000003',
      rateCode: 'TR-000002',
    });
    expect(selectRoute(move({ hotelId: 'hotel-b' }), [zoneAll, hotelA], '2027-03-10', NOW)).toEqual(
      { status: 'OK', source: 'ZONE', routeCode: 'RT-000001', rateCode: 'TR-000001' },
    );
  });

  it('per direction: an OUTBOUND exception never chooses the RETURN rate', () => {
    const back = selectRoute(move({ direction: 'RETURN' }), [zoneAll, hotelA], '2027-03-10', NOW);
    expect(back).toMatchObject({ status: 'NO_ROUTE' });
  });

  it('an exception not yet in force on the day, or recorded after asOf, leaves the zone default', () => {
    const later = routeRow('RT-000004', geis, { ...hotelKey, from: '2027-03-15' });
    expect(selectRoute(move(), [zoneAll, later], '2027-03-10', NOW)).toMatchObject({
      source: 'ZONE',
    });
    expect(selectRoute(move(), [zoneAll, later], '2027-03-16', NOW)).toMatchObject({
      source: 'HOTEL',
    });
    const recordedLater = routeRow('RT-000005', geis, { ...hotelKey, recordedAt: LATER });
    // The month as known on 2027-03-12 is reproduced: the later exception is not seen.
    expect(
      selectRoute(move(), [zoneAll, recordedLater], '2027-03-10', new Date('2027-03-12T00:00:00Z')),
    ).toMatchObject({ source: 'ZONE', rateCode: 'TR-000001' });
  });

  it('a hotel moved within one country and site: the exception rate of 75000–75099 never prices 110 00', () => {
    const ranged = rateRow('TR-000060', { postalFrom: '75000', postalTo: '75099' });
    const exc = routeRow('RT-000060', ranged, hotelKey);
    expect(selectRoute(move(), [zoneAll, exc], '2027-03-10', NOW)).toMatchObject({
      status: 'OK',
      source: 'HOTEL',
    });
    expect(selectRoute(move({ postalCode: '110 00' }), [zoneAll, exc], '2027-03-10', NOW)).toEqual({
      status: 'RATE_ELSEWHERE',
      source: 'HOTEL',
      routeCode: 'RT-000060',
      rateCode: 'TR-000060',
    });
  });

  it("an exception whose rate serves another site: RATE_ELSEWHERE, never the zone's rate", () => {
    const de = rateRow('TR-000009', { siteCode: 'E2E-DE' });
    const moved = routeRow('RT-000006', de, { ...hotelKey });
    expect(selectRoute(move(), [zoneAll, moved], '2027-03-10', NOW)).toEqual({
      status: 'RATE_ELSEWHERE',
      source: 'HOTEL',
      routeCode: 'RT-000006',
      rateCode: 'TR-000009',
    });
  });

  it('zone: a postal range beats the whole country; spaces in the code are ignored', () => {
    expect(
      selectRoute(move({ hotelId: 'x' }), [zoneAll, zone750], '2027-03-10', NOW),
    ).toMatchObject({ source: 'ZONE', routeCode: 'RT-000002' });
    expect(
      selectRoute(
        move({ hotelId: 'x', postalCode: '110 00' }),
        [zoneAll, zone750],
        '2027-03-10',
        NOW,
      ),
    ).toMatchObject({ routeCode: 'RT-000001' });
    // A code of another length is never inside a range (no padding guess).
    expect(
      selectRoute(move({ hotelId: 'x', postalCode: '7500' }), [zone750], '2027-03-10', NOW),
    ).toMatchObject({ status: 'NO_ROUTE' });
  });

  it('two ranges covering the code: AMBIGUOUS; another site or country: NO_ROUTE', () => {
    const narrow = routeRow('RT-000007', ppl, { postalFrom: '75000', postalTo: '75049' });
    expect(selectRoute(move({ hotelId: 'x' }), [zone750, narrow], '2027-03-10', NOW)).toMatchObject(
      {
        status: 'AMBIGUOUS',
        rateCode: null,
      },
    );
    expect(
      selectRoute(move({ hotelId: 'x', siteCode: 'E2E-DE' }), [zoneAll], '2027-03-10', NOW),
    ).toMatchObject({ status: 'NO_ROUTE' });
    expect(
      selectRoute(move({ hotelId: 'x', countryCode: 'SK' }), [zoneAll], '2027-03-10', NOW),
    ).toMatchObject({ status: 'NO_ROUTE' });
  });
});

describe('priceTransport (ADR 0051)', () => {
  const rates = [ppl, geis];

  it('each movement by its own route and the rate version of its day; the line sums them', () => {
    const { lines, details } = priceTransport({
      movements: [
        move({ ref: 'SHP-1' }),
        move({ ref: 'SHP-2', hotelId: 'hotel-b', crates: 2 }),
        move({ ref: 'RR-1', direction: 'RETURN', hotelId: 'hotel-b', crates: 1 }),
      ],
      unattributedReturns: [],
      routes: [
        zoneAll,
        hotelA,
        routeRow('RT-000010', rateRow('TR-000011', { direction: 'RETURN', price: '40' }), {
          direction: 'RETURN',
        }),
      ],
      rates: [...rates, rateRow('TR-000011', { direction: 'RETURN', price: '40' })],
      asOf: NOW,
    });
    expect(details.map((d) => [d.ref, d.routeSource, d.rateCode, d.amount, d.estimate])).toEqual([
      ['SHP-1', 'HOTEL', 'TR-000002', '750.00', null],
      ['SHP-2', 'ZONE', 'TR-000001', '300.00', null],
      // A scanned return with an active rate but no proof of a paid transport: an estimate only.
      ['RR-1', 'ZONE', 'TR-000011', null, '40.00'],
    ]);
    expect(details[2]!.status).toBe('UNCONFIRMED_RETURN');
    expect(lines).toEqual([
      expect.objectContaining({ key: 'OUTBOUND', quantity: '5', amount: '1050.00', status: 'OK' }),
      expect.objectContaining({
        key: 'RETURN',
        quantity: '1',
        amount: null,
        status: 'NOT_AVAILABLE',
      }),
    ]);
  });

  it('one unpriced movement makes its direction MISSING_RATE (null, never a partial 0)', () => {
    const { lines, details } = priceTransport({
      movements: [
        move({ ref: 'SHP-1', hotelId: 'x' }),
        move({ ref: 'SHP-2', hotelId: 'x', siteCode: 'E2E-DE' }),
      ],
      unattributedReturns: [],
      routes: [zoneAll],
      rates,
      asOf: NOW,
    });
    expect(details.map((d) => d.status)).toEqual(['OK', 'NO_ROUTE']);
    expect(lines[0]).toMatchObject({
      key: 'OUTBOUND',
      quantity: '6',
      amount: null,
      status: 'MISSING_RATE',
    });
  });

  it('a rate version not yet in force on the day: MISSING_RATE; a TEST rate is flagged', () => {
    const future = rateRow('TR-000020', { from: '2027-03-20' });
    const test = rateRow('TR-000021', { source: 'TEST' });
    const r1 = priceTransport({
      movements: [move({ hotelId: 'x' })],
      unattributedReturns: [],
      routes: [routeRow('RT-000020', future)],
      rates: [future],
      asOf: NOW,
    });
    expect(r1.details[0]).toMatchObject({
      status: 'MISSING_RATE',
      rateCode: 'TR-000020',
      amount: null,
    });
    const r2 = priceTransport({
      movements: [move({ hotelId: 'x' })],
      unattributedReturns: [],
      routes: [routeRow('RT-000021', test)],
      rates: [test],
      asOf: NOW,
    });
    expect(r2.details[0]).toMatchObject({
      status: 'TEST_RATE',
      test: true,
      amount: null,
      estimate: '300.00',
    });
    expect(r2.lines[0]).toMatchObject({ amount: null, status: 'MISSING_RATE' });
  });

  it('a pallet tariff without W1 weights stays MISSING_WEIGHT (visible, not 0)', () => {
    const pallet = rateRow('TR-000030', { model: 'PALLET_BAND', palletUnit: 'PER_PALLET' });
    const { details, lines } = priceTransport({
      movements: [move({ hotelId: 'x' })],
      unattributedReturns: [],
      routes: [routeRow('RT-000030', pallet)],
      rates: [pallet],
      asOf: NOW,
    });
    expect(details[0]).toMatchObject({ status: 'MISSING_WEIGHT', amount: null });
    expect(lines[0]).toMatchObject({ amount: null, status: 'MISSING_RATE' });
  });

  it('returns without an order are a separate unpriced line; no movement is an explicit 0', () => {
    const { lines } = priceTransport({
      movements: [],
      unattributedReturns: [{ count: 2 }],
      routes: [],
      rates: [],
      asOf: NOW,
    });
    expect(lines).toEqual([
      expect.objectContaining({ key: 'OUTBOUND', quantity: '0', amount: '0.00', status: 'OK' }),
      expect.objectContaining({ key: 'RETURN', quantity: '0', amount: '0.00', status: 'OK' }),
      expect.objectContaining({
        key: 'RETURN_UNATTRIBUTED',
        quantity: '2',
        amount: null,
        status: 'NOT_AVAILABLE',
      }),
    ]);
  });

  it('computeResult: without the core movements one NOT_AVAILABLE placeholder; with them the lines and details', () => {
    const empty = { month: '2027-03', fill: [], components: [], processing: [] };
    const base = { month: '2027-03', asOf: NOW, invoices: [], quantities: empty, rates: [] };
    expect(computeResult(base).lines.filter((l) => l.kind === 'TRANSPORT')).toEqual([
      expect.objectContaining({ key: 'TRANSPORT', status: 'NOT_AVAILABLE' }),
    ]);
    const priced = priceTransport({
      movements: [move({ hotelId: 'x' })],
      unattributedReturns: [],
      routes: [zoneAll],
      rates,
      asOf: NOW,
    });
    const r = computeResult({ ...base, transport: priced });
    expect(r.lines.filter((l) => l.kind === 'TRANSPORT').map((l) => l.key)).toEqual([
      'OUTBOUND',
      'RETURN',
    ]);
    expect(r.transport).toHaveLength(1);
    expect(r.totals.direct).toBe('450.00');
  });

  it('a live and a TEST rate in one month: the TEST price never reaches a line, total or completeness', () => {
    const test = rateRow('TR-000040', { source: 'TEST', price: '999' });
    const priced = priceTransport({
      movements: [move({ ref: 'SHP-LIVE', hotelId: 'x' }), move({ ref: 'SHP-TEST' })],
      unattributedReturns: [],
      routes: [zoneAll, routeRow('RT-000040', test, hotelKey)],
      rates: [ppl, test],
      asOf: NOW,
    });
    expect(priced.details.map((d) => [d.ref, d.status, d.amount, d.estimate])).toEqual([
      ['SHP-LIVE', 'OK', '450.00', null],
      ['SHP-TEST', 'TEST_RATE', null, '2997.00'],
    ]);
    const r = computeResult({
      month: '2027-03',
      asOf: NOW,
      invoices: [{ currency: 'CZK', amount: '10000.00', kind: 'LIVE' }],
      quantities: { month: '2027-03', fill: [], components: [], processing: [] },
      rates: [],
      transport: priced,
    });
    expect(r.complete).toBe(false);
    expect(r.totals).toMatchObject({
      direct: null,
      operatingResult: null,
      directAvailable: '0.00',
    });
    expect(JSON.stringify(r.totals)).not.toContain('2997');
  });

  it('returned crates with an active rate but no proof of transport: the month is not complete', () => {
    const back = rateRow('TR-000050', { direction: 'RETURN', price: '40' });
    const priced = priceTransport({
      movements: [move({ ref: 'RR-9', direction: 'RETURN', hotelId: 'x', crates: 4 })],
      unattributedReturns: [],
      routes: [routeRow('RT-000050', back, { direction: 'RETURN' })],
      rates: [back],
      asOf: NOW,
    });
    expect(priced.details[0]).toMatchObject({
      status: 'UNCONFIRMED_RETURN',
      amount: null,
      estimate: '160.00',
    });
    const r = computeResult({
      month: '2027-03',
      asOf: NOW,
      invoices: [],
      quantities: { month: '2027-03', fill: [], components: [], processing: [] },
      rates: [],
      transport: priced,
    });
    expect(r.lines.find((l) => l.key === 'RETURN')).toMatchObject({
      quantity: '4',
      amount: null,
      status: 'NOT_AVAILABLE',
    });
    expect(r.complete).toBe(false);
    expect(r.totals.direct).toBeNull();
  });
});
