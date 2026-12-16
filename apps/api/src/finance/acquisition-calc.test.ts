import type { AcquisitionPreviewRequest } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import { computeAcquisition, type PriceRow } from './acquisition-calc.js';
import type { RouteRow } from './transport-route-select.js';
import type { RateRow } from './transport-rates.service.js';

const D = (v: string) => new Prisma.Decimal(v);
const T0 = new Date('2027-02-01T08:00:00Z');
const NOW = new Date('2027-03-05T08:00:00Z');

const price = (o: Partial<PriceRow> = {}): PriceRow => ({
  revision: 1n,
  currency: 'CZK',
  pricePerRoomMonth: D('95.50'),
  effectiveFrom: new Date('2027-01-01T00:00:00Z'),
  recordedAt: T0,
  ...o,
});

function rate(
  code: string,
  o: {
    direction?: string;
    price?: string;
    source?: string;
    surcharges?: { label: string; kind: string; value: string }[];
  } = {},
): RateRow {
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
    direction: o.direction ?? 'OUTBOUND',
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
        effectiveFrom: new Date('2027-01-01T00:00:00Z'),
        source: o.source ?? 'QUOTE',
        cratePrice: D(o.price ?? '150'),
        cratesPerPallet: null,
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
        recordedAt: T0,
        recordedBy: 'u',
        recordedByName: 'U',
        requestId: `rq-${code}`,
        bands: [],
        surcharges: (o.surcharges ?? []).map((x, i) => ({
          versionId: `v-${code}`,
          lineNo: i + 1,
          label: x.label,
          kind: x.kind,
          value: D(x.value),
        })),
      },
    ],
  } as RateRow;
}
const route = (code: string, r: RateRow, direction = 'OUTBOUND'): RouteRow => ({
  code,
  scope: 'ZONE',
  direction,
  siteCode: 'CZ-PREROV-01',
  countryCode: 'CZ',
  postalFrom: null,
  postalTo: null,
  hotelId: null,
  versions: [
    {
      effectiveFrom: new Date('2027-01-01T00:00:00Z'),
      recordedAt: T0,
      revision: 1n,
      rate: {
        id: r.id,
        code: r.code,
        siteCode: r.siteCode,
        countryCode: r.countryCode,
        postalFrom: null,
        postalTo: null,
      },
    },
  ],
});

const out = rate('TR-1');
const back = rate('TR-2', { direction: 'RETURN', price: '60' });
const data = {
  priceList: [price()],
  routes: [route('RT-1', out), route('RT-2', back, 'RETURN')],
  rates: [out, back],
  asOf: NOW,
};
const req = (o: Partial<AcquisitionPreviewRequest> = {}): AcquisitionPreviewRequest => ({
  month: '2027-03',
  currency: 'CZK',
  rooms: 120,
  manualPricePerRoomMonth: null,
  directCostMonth: '4200.50',
  transport: {
    siteCode: 'CZ-PREROV-01',
    countryCode: 'CZ',
    postalCode: '750 02',
    cratesPerMonth: 6,
    returnCratesPerMonth: 5,
    visitsPerMonth: null,
    returnMode: 'WITH_DELIVERY',
    returnVisitsPerMonth: null,
  },
  commission: { percent: '10', origin: 'TERMS' },
  ...o,
});
const line = (r: ReturnType<typeof computeAcquisition>, key: string) =>
  r.lines.find((l) => l.key === key)!;

describe('computeAcquisition (internal calculation, first cut)', () => {
  it('a complete month: revenue from the default price list, every cost with its origin, contribution and %', () => {
    const r = computeAcquisition(req(), data);
    expect(line(r, 'REVENUE')).toMatchObject({ origin: 'DEFAULT_PRICE_LIST', amount: '11460.00' }); // 120 × 95.50
    expect(line(r, 'DIRECT')).toMatchObject({ origin: 'MANUAL_ESTIMATE', amount: '4200.50' });
    expect(line(r, 'TRANSPORT_OUT')).toMatchObject({
      origin: 'ROUTE_RATE',
      amount: '900.00', // 6 × 150
      detail: '6 beden × RT-1 → TR-1',
    });
    expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ amount: '300.00' }); // 5 × 60
    expect(line(r, 'COMMISSION')).toMatchObject({ origin: 'COMMISSION_TERMS', amount: '1146.00' });
    expect(r).toMatchObject({
      revenue: '11460.00',
      costs: '6546.50',
      contribution: '4913.50',
      contributionPercent: '42.88',
      complete: true,
      incomparable: false,
    });
  });

  it('a manual price beats the price list; exact decimals, no float drift', () => {
    const r = computeAcquisition(
      req({ manualPricePerRoomMonth: '0.1', rooms: 3, directCostMonth: '0.2' }),
      {
        ...data,
        routes: [],
      },
    );
    expect(line(r, 'REVENUE')).toMatchObject({ origin: 'MANUAL', amount: '0.30' });
  });

  it('anything missing is MISSING (never 0) and no contribution is shown', () => {
    const r = computeAcquisition(
      req({
        directCostMonth: null,
        commission: { percent: null, origin: null },
        transport: { ...req().transport, returnCratesPerMonth: null },
      }),
      data,
    );
    expect(line(r, 'DIRECT')).toMatchObject({ origin: 'MISSING', amount: null, status: 'MISSING' });
    expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ status: 'MISSING', amount: null });
    expect(line(r, 'COMMISSION')).toMatchObject({ status: 'MISSING' });
    expect(r).toMatchObject({
      costs: null,
      contribution: null,
      contributionPercent: null,
      complete: false,
    });
    expect(r.revenue).toBe('11460.00');
  });

  it('no price list version for the currency: revenue MISSING', () => {
    const r = computeAcquisition(req({ currency: 'EUR' }), data);
    expect(line(r, 'REVENUE')).toMatchObject({ origin: 'MISSING', amount: null });
  });

  it('another currency is shown, never converted: contribution incomparable', () => {
    const r = computeAcquisition(req({ currency: 'EUR', manualPricePerRoomMonth: '4' }), data);
    expect(line(r, 'REVENUE')).toMatchObject({ currency: 'EUR', amount: '480.00' });
    expect(r).toMatchObject({
      incomparable: true,
      costs: null,
      contribution: null,
      complete: false,
    });
  });

  it('no route for the zone, or only a TEST rate: unpriced; the TEST price only as an estimate', () => {
    const r1 = computeAcquisition(
      req({ transport: { ...req().transport, countryCode: 'SK' } }),
      data,
    );
    expect(line(r1, 'TRANSPORT_OUT')).toMatchObject({ status: 'NO_ROUTE', amount: null });
    const test = rate('TR-9', { source: 'TEST', price: '999' });
    const r2 = computeAcquisition(req(), {
      ...data,
      routes: [route('RT-9', test), route('RT-2', back, 'RETURN')],
      rates: [test, back],
    });
    expect(line(r2, 'TRANSPORT_OUT')).toMatchObject({
      status: 'TEST_RATE',
      amount: null,
      estimate: '5994.00',
    });
    expect(r2.contribution).toBeNull();
    expect(JSON.stringify([r2.costs, r2.contribution])).not.toContain('5994');
  });

  it('a price list version recorded after asOf or from a later month is not used', () => {
    const r = computeAcquisition(req(), {
      ...data,
      priceList: [price({ recordedAt: new Date('2027-04-01T00:00:00Z') })],
    });
    expect(line(r, 'REVENUE').status).toBe('MISSING');
    const r2 = computeAcquisition(req(), {
      ...data,
      priceList: [
        price(),
        price({
          revision: 2n,
          pricePerRoomMonth: D('120'),
          effectiveFrom: new Date('2027-04-01T00:00:00Z'),
        }),
      ],
    });
    expect(line(r2, 'REVENUE').amount).toBe('11460.00');
  });

  it('zero crates is an explicit 0, not missing', () => {
    const r = computeAcquisition(
      req({ transport: { ...req().transport, returnCratesPerMonth: 0 } }),
      data,
    );
    expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ amount: '0.00', status: 'OK' });
  });

  it('a charge per shipment without an estimated shipment count: the direction stays unpriced, no contribution', () => {
    // Two pick-ups a month at 100 Kč each would be 200 Kč; one quote for all crates would say 100.
    const fixed = rate('TR-5', {
      surcharges: [{ label: 'Svozový poplatek', kind: 'PER_SHIPMENT', value: '100' }],
    });
    const r = computeAcquisition(req(), {
      ...data,
      routes: [route('RT-5', fixed), route('RT-2', back, 'RETURN')],
      rates: [fixed, back],
    });
    expect(line(r, 'TRANSPORT_OUT')).toMatchObject({
      status: 'SHIPMENTS_UNKNOWN',
      amount: null,
      estimate: null,
    });
    expect(line(r, 'TRANSPORT_OUT').detail).toContain('Svozový poplatek');
    expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ status: 'OK', amount: '300.00' });
    expect(r).toMatchObject({ costs: null, contribution: null, complete: false });
  });

  describe('visits per month and the return mode (PER_SHIPMENT surcharge)', () => {
    const fee = (code: string, o: { direction?: string; source?: string; price?: string } = {}) =>
      rate(code, {
        ...o,
        surcharges: [{ label: 'Poplatek za zásilku', kind: 'PER_SHIPMENT', value: '100' }],
      });
    const backFee = fee('TR-FB', { direction: 'RETURN', price: '60' });
    const withRates = (outRate: RateRow, backRate: RateRow) => ({
      ...data,
      routes: [route('RT-O', outRate), route('RT-B', backRate, 'RETURN')],
      rates: [outRate, backRate],
    });
    const tr = (o: Partial<AcquisitionPreviewRequest['transport']>) =>
      req({ transport: { ...req().transport, ...o } });

    it('2 visits × 100 Kč fixed = 200 Kč plus the crates; a monthly estimate, counted', () => {
      const r = computeAcquisition(tr({ visitsPerMonth: 2 }), withRates(fee('TR-F'), back));
      // 6 × 150 = 900 + 2 × 100 = 200.
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({
        status: 'OK',
        amount: '1100.00',
        monthlyEstimate: true,
      });
      expect(line(r, 'TRANSPORT_OUT').detail).toContain('2 × Poplatek za zásilku');
      expect(line(r, 'TRANSPORT_OUT').detail).toContain('rozložení beden mezi zásilky nezadané');
      expect(r).toMatchObject({ costs: '6746.50', contribution: '4713.50', complete: true });
    });

    it('Svoz při dodání (default): the one count serves both directions, each priced by its own rate', () => {
      const r = computeAcquisition(tr({ visitsPerMonth: 2 }), withRates(fee('TR-F'), backFee));
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ amount: '1100.00' }); // 900 + 2 × 100
      expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({
        amount: '500.00', // 5 × 60 + 2 × 100: the return's own rate, its own fee
        monthlyEstimate: true,
      });
    });

    it('Samostatný svoz: the return has its own count; without it the return is missing', () => {
      const r = computeAcquisition(
        tr({ visitsPerMonth: 3, returnMode: 'SEPARATE', returnVisitsPerMonth: 1 }),
        withRates(fee('TR-F'), backFee),
      );
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ amount: '1200.00' }); // 900 + 3 × 100
      expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ amount: '400.00' }); // 300 + 1 × 100
      const r2 = computeAcquisition(
        tr({ visitsPerMonth: 3, returnMode: 'SEPARATE', returnVisitsPerMonth: null }),
        withRates(fee('TR-F'), backFee),
      );
      expect(line(r2, 'TRANSPORT_RETURN')).toMatchObject({
        status: 'SHIPMENTS_UNKNOWN',
        amount: null,
      });
      expect(line(r2, 'TRANSPORT_RETURN').detail).toContain('samostatných svozů');
      expect(r2.contribution).toBeNull();
    });

    it('no visits estimated: a rate with the fee stays "Chybí počet zásilek"; a fee-less direction unchanged', () => {
      const r = computeAcquisition(tr({}), withRates(fee('TR-F'), back));
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ status: 'SHIPMENTS_UNKNOWN', amount: null });
      expect(line(r, 'TRANSPORT_OUT').detail).toContain('návštěv');
      expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({
        amount: '300.00',
        monthlyEstimate: false,
      });
      expect(r).toMatchObject({ costs: null, contribution: null, complete: false });
    });

    it('one price for the whole trip, or unknown whether the return is in it: never a complete result from two rates', () => {
      const r = computeAcquisition(
        tr({ visitsPerMonth: 2, returnMode: 'WITH_DELIVERY_JOINT_PRICE' }),
        withRates(fee('TR-F'), backFee),
      );
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ amount: '1100.00' });
      expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({
        status: 'JOINT_PRICE',
        amount: null,
        estimate: null,
      });
      expect(line(r, 'TRANSPORT_RETURN').detail).toContain('nezadávejte do obou směrů');
      expect(r).toMatchObject({ costs: null, contribution: null, complete: false });
      // No returned crates: the return is 0 whatever the mode.
      const z = computeAcquisition(
        tr({ visitsPerMonth: 2, returnMode: 'WITH_DELIVERY_JOINT_PRICE', returnCratesPerMonth: 0 }),
        withRates(fee('TR-F'), backFee),
      );
      expect(line(z, 'TRANSPORT_RETURN')).toMatchObject({ status: 'OK', amount: '0.00' });
    });

    it('counts must fit the crates where they price the fee (1 … crates); 0 crates is transport 0', () => {
      const d = withRates(fee('TR-F'), backFee);
      for (const [o, key, text] of [
        [{ visitsPerMonth: 7 }, 'TRANSPORT_OUT', 'nejvýše tolik jako beden'],
        [{ visitsPerMonth: 0 }, 'TRANSPORT_OUT', 'aspoň 1 zásilku'],
        // Shared: 6 visits but only 5 crates back — the hint says to choose a separate return.
        [{ visitsPerMonth: 6 }, 'TRANSPORT_RETURN', 'zvolte samostatný svoz'],
        [
          { visitsPerMonth: 2, returnMode: 'SEPARATE', returnVisitsPerMonth: 9 },
          'TRANSPORT_RETURN',
          'nejvýše tolik jako beden',
        ],
      ] as const) {
        const r = computeAcquisition(tr(o), d);
        expect(line(r, key), text).toMatchObject({
          status: 'SHIPMENTS_INCONSISTENT',
          amount: null,
        });
        expect(line(r, key).detail).toContain(text);
        expect(r.contribution).toBeNull();
      }
      // A shared count with no crates back: the return is 0, the delivery priced.
      const z = computeAcquisition(tr({ visitsPerMonth: 2, returnCratesPerMonth: 0 }), d);
      expect(line(z, 'TRANSPORT_RETURN')).toMatchObject({ status: 'OK', amount: '0.00' });
      expect(line(z, 'TRANSPORT_OUT')).toMatchObject({ amount: '1100.00' });
      const max = computeAcquisition(tr({ visitsPerMonth: 5 }), d);
      expect(line(max, 'TRANSPORT_OUT')).toMatchObject({ amount: '1400.00' }); // 900 + 5 × 100
    });

    it('with % and per-crate surcharges: Finance quote, exact decimals, rounded once', () => {
      const mixed = rate('TR-M', {
        price: '33.333',
        surcharges: [
          { label: 'Palivo', kind: 'PERCENT', value: '7.5' },
          { label: 'Manipulace', kind: 'PER_UNIT', value: '1.115' },
          { label: 'Svoz', kind: 'PER_SHIPMENT', value: '49.995' },
        ],
      });
      const r = computeAcquisition(
        tr({ cratesPerMonth: 3, visitsPerMonth: 2 }),
        withRates(mixed, back),
      );
      // base 99.999 + 7.5 % 7.499925 + 3 × 1.115 + 2 × 49.995 = 210.833925 → 210.83.
      // (The % applies to the base only, never to the per-shipment fee.)
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ amount: '210.83', monthlyEstimate: true });
    });

    it('a TEST rate with the fee stays outside the totals (an estimate only)', () => {
      const r = computeAcquisition(
        tr({ visitsPerMonth: 2 }),
        withRates(fee('TR-T', { source: 'TEST' }), back),
      );
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({
        status: 'TEST_RATE',
        amount: null,
        estimate: '1100.00',
        monthlyEstimate: true,
      });
      expect(r).toMatchObject({ costs: null, contribution: null });
    });

    it('plain per-crate rates are unchanged whatever the count (never checked against crates)', () => {
      const r = computeAcquisition(tr({ visitsPerMonth: 40 }), data);
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({
        amount: '900.00',
        monthlyEstimate: false,
        detail: '6 beden × RT-1 → TR-1',
      });
      expect(line(r, 'TRANSPORT_RETURN')).toMatchObject({ amount: '300.00' });
    });

    it('a pallet tariff stays unpriced even with visits', () => {
      const pal = { ...rate('TR-P'), model: 'PALLET_BAND', palletUnit: 'PER_PALLET' } as RateRow;
      const r = computeAcquisition(tr({ visitsPerMonth: 2 }), withRates(pal, back));
      expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ status: 'SHIPMENTS_UNKNOWN', amount: null });
      expect(line(r, 'TRANSPORT_OUT').detail).toContain('paletový tarif');
    });
  });

  it('per-crate surcharges (PER_UNIT, PERCENT) stay linear and are counted', () => {
    const extra = rate('TR-6', {
      surcharges: [
        { label: 'Palivo', kind: 'PERCENT', value: '10' },
        { label: 'Manipulace', kind: 'PER_UNIT', value: '5' },
      ],
    });
    const r = computeAcquisition(req(), {
      ...data,
      routes: [route('RT-6', extra), route('RT-2', back, 'RETURN')],
      rates: [extra, back],
    });
    // 6 × 150 = 900; + 10 % = 90; + 6 × 5 = 30.
    expect(line(r, 'TRANSPORT_OUT')).toMatchObject({ status: 'OK', amount: '1020.00' });
  });

  it('a manual price of 0 is legal: a contribution in Kč, no percentage of a zero revenue', () => {
    const r = computeAcquisition(req({ manualPricePerRoomMonth: '0' }), data);
    expect(r).toMatchObject({ revenue: '0.00', complete: true, contributionPercent: null });
    expect(r.contribution).toBe('-5400.50'); // 0 − (4200.50 + 900 + 300 + commission 0)
  });
});
