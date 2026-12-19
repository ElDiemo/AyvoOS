import type { TransportRateVersion } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import {
  litresPerUnit,
  monthlyUnits,
  planVisits,
  priceTransportPlan,
  recommendedPrice,
} from './offer-quote.js';
import { quoteTransport } from './transport-quote.js';

/** Synthetic rates and products only (never a carrier's or a customer's real data). */
const version = (o: Partial<TransportRateVersion> = {}): TransportRateVersion => ({
  id: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  effectiveFrom: '2027-01-01',
  source: 'QUOTE',
  cratePrice: null,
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
  bands: [],
  surcharges: [],
  reason: 'syntetická sazba',
  recordedAt: '2027-01-01T00:00:00.000Z',
  recordedByName: 'test',
  ...o,
});
const rate = (
  code: string,
  direction: 'OUTBOUND' | 'RETURN',
  model: 'PER_CRATE' | 'PALLET_BAND' = 'PER_CRATE',
) => ({
  code,
  direction,
  model,
  palletUnit: model === 'PALLET_BAND' ? ('PER_PALLET' as const) : null,
});
const bands = [
  { fromKg: '0', toKg: '100', price: '1000' },
  { fromKg: '100.001', toKg: '300', price: '1500' },
];
const D = (v: number) => new Prisma.Decimal(v);
/** Product A: 100 units a month, B: 30, both 40 per crate, two visits. */
const plan = planVisits(
  [
    { productCode: 'SYN-A', unitsPerMonth: D(100), capacity: 40 },
    { productCode: 'SYN-B', unitsPerMonth: D(30), capacity: 40 },
  ],
  2,
);
const gross = new Map<string, string | null>([
  ['SYN-A', '15200'],
  ['SYN-B', '12000'],
]);

describe('recommendedPrice: C / (1 − commission − margin), exact', () => {
  it('CZK: per room rounded once, the hotel = per room × rooms', () => {
    expect(
      recommendedPrice({
        directCostMonthCzk: '10000',
        commissionPercent: '10',
        targetMarginPercent: '30',
        rooms: 120,
        currency: 'CZK',
        fx: null,
      }),
    ).toEqual({
      status: 'OK',
      perRoomMonth: '138.89',
      revenueMonth: '16666.80',
      revenueMonthCzk: '16666.67',
    });
  });
  it('refuses a sum of rates of 100 % or more; 99.99 % still prices', () => {
    const p = (c: string, m: string) =>
      recommendedPrice({
        directCostMonthCzk: '100',
        commissionPercent: c,
        targetMarginPercent: m,
        rooms: 1,
        currency: 'CZK',
        fx: null,
      }).status;
    expect(p('40', '60')).toBe('RATES_TOO_HIGH');
    expect(p('70', '45')).toBe('RATES_TOO_HIGH');
    expect(p('60', '39.99')).toBe('OK');
  });
  it('another currency only with the set rate (never 1:1); a missing rate is FX_MISSING', () => {
    const base = {
      directCostMonthCzk: '10000',
      commissionPercent: '10',
      targetMarginPercent: '30',
      rooms: 120,
      currency: 'EUR',
    };
    expect(
      recommendedPrice({
        ...base,
        fx: { currency: 'EUR', czkPerUnit: '25.00', day: '2027-01-01', source: 'syntetický kurz' },
      }),
    ).toMatchObject({ status: 'OK', perRoomMonth: '5.56', revenueMonth: '667.20' });
    expect(recommendedPrice({ ...base, fx: null })).toEqual({ status: 'FX_MISSING' });
    expect(
      recommendedPrice({
        ...base,
        fx: { currency: 'SEK', czkPerUnit: '2.2', day: '2027-01-01', source: 'jiná měna' },
      }),
    ).toEqual({ status: 'FX_MISSING' });
  });
});

describe('planVisits: whole crates per visit, an incomplete last visit', () => {
  it('100 + 30 units in crates of 40 over 2 visits: 3 crates, then 1', () => {
    expect(plan.map((v) => [v.visit, v.total, v.crates])).toEqual([
      [
        1,
        3,
        [
          { productCode: 'SYN-A', crates: 2 },
          { productCode: 'SYN-B', crates: 1 },
        ],
      ],
      [2, 1, [{ productCode: 'SYN-A', crates: 1 }]],
    ]);
  });
  it('a yearly estimate is exact per month; the month never exceeds ceil(units / capacity)', () => {
    const units = monthlyUnits(19000);
    expect(units.toFixed(4)).toBe('1583.3333');
    const p = planVisits([{ productCode: 'SYN-A', unitsPerMonth: units, capacity: 40 }], 4);
    expect(p.map((v) => v.total)).toEqual([10, 10, 10, 10]);
    expect(p.reduce((s, v) => s + v.total, 0)).toBe(40); // ceil(1583.33 / 40)
  });
  it('litres per unit only from ml or l', () => {
    expect(litresPerUnit('330', 'ml')!.toFixed()).toBe('0.33');
    expect(litresPerUnit('0.5', 'l')!.toFixed()).toBe('0.5');
    expect(litresPerUnit('1', 'ks')).toBeNull();
  });
});

describe('priceTransportPlan: each visit quoted on its own', () => {
  it('crates: a per-shipment surcharge once per visit, both directions apart', () => {
    const t = priceTransportPlan({
      plan,
      outbound: {
        rate: rate('TR-000101', 'OUTBOUND'),
        version: version({
          cratePrice: '150',
          surcharges: [{ label: 'Svoz', kind: 'PER_SHIPMENT', value: '100' }],
        }),
      },
      ret: { rate: rate('TR-000102', 'RETURN'), version: version({ cratePrice: '60' }) },
      joint: null,
      grossG: gross,
      emptyCrateG: null,
    });
    // 3 × 150 + 100, then 1 × 150 + 100; return 3 × 60, then 1 × 60.
    expect(t.outbound).toEqual({ total: '800.00', status: 'OK', test: false });
    expect(t.ret).toEqual({ total: '240.00', status: 'OK', test: false });
    expect(t.visits).toEqual([
      { visit: 1, crates: 3, outbound: '550.00', ret: '180.00' },
      { visit: 2, crates: 1, outbound: '250.00', ret: '60.00' },
    ]);
  });
  it('pallets: full gross out, empty crates back; never the month summed into pallets', () => {
    const palletVersion = version({ cratesPerPallet: 2, palletTareKg: '25', bands });
    const args = {
      plan,
      outbound: { rate: rate('TR-000103', 'OUTBOUND', 'PALLET_BAND'), version: palletVersion },
      ret: { rate: rate('TR-000104', 'RETURN', 'PALLET_BAND'), version: palletVersion },
      joint: null,
      grossG: gross,
    };
    const t = priceTransportPlan({ ...args, emptyCrateG: '2000' });
    // Visit 1: 3 crates = 2 pallets (1000 + 1000), visit 2: 1 pallet — 3 pallets, not
    // the month's 4 crates as 2 pallets.
    expect(t.outbound).toEqual({ total: '3000.00', status: 'OK', test: false });
    expect(t.ret).toEqual({ total: '3000.00', status: 'OK', test: false });
    // Without the empty crate's weight the return stays unavailable — never the full weight.
    const noEmpty = priceTransportPlan({ ...args, emptyCrateG: null });
    expect(noEmpty.ret).toEqual({ total: null, status: 'MISSING_WEIGHT', test: false });
    // An unmeasured product's gross: the delivery is unavailable too.
    const noGross = priceTransportPlan({
      ...args,
      grossG: new Map([['SYN-A', '15200']]),
      emptyCrateG: '2000',
    });
    expect(noGross.outbound.status).toBe('MISSING_WEIGHT');
  });
  it('one written price for the whole trip: counted once, the return is in the trip', () => {
    const t = priceTransportPlan({
      plan,
      outbound: null,
      ret: null,
      joint: { rate: rate('TR-000105', 'OUTBOUND'), version: version({ cratePrice: '200' }) },
      grossG: gross,
      emptyCrateG: null,
    });
    expect(t.outbound).toEqual({ total: '800.00', status: 'OK', test: false });
    expect(t.ret).toEqual({ total: '0.00', status: 'JOINT', test: false });
  });
  it('an incomplete tariff or no rate stays unavailable; a TEST rate is flagged', () => {
    const t = priceTransportPlan({
      plan,
      outbound: { rate: rate('TR-000106', 'OUTBOUND'), version: null },
      ret: null,
      joint: null,
      grossG: gross,
      emptyCrateG: null,
    });
    expect(t.outbound).toEqual({ total: null, status: 'MISSING_RATE', test: false });
    expect(t.ret).toEqual({ total: null, status: 'NO_RATE', test: false });
    const test = priceTransportPlan({
      plan,
      outbound: {
        rate: rate('TR-000107', 'OUTBOUND'),
        version: version({ source: 'TEST', cratePrice: '10' }),
      },
      ret: null,
      joint: null,
      grossG: gross,
      emptyCrateG: null,
    });
    expect(test.outbound).toEqual({ total: '40.00', status: 'OK', test: true });
  });
});

describe('quoteTransport: the planned empty weight is opt-in and RETURN only', () => {
  const palletReturn = {
    rate: rate('TR-000108', 'RETURN', 'PALLET_BAND'),
    version: version({ cratesPerPallet: 2, palletTareKg: '25', bands }),
    crates: 2,
    crateGrossG: '15200',
    confirmedChargeableKg: null,
  };
  it('without it a return never uses the full crate (unchanged for Výsledek AYVO)', () => {
    expect(quoteTransport(palletReturn).status).toBe('MISSING_WEIGHT');
  });
  it('with it the return weighs the empty crates', () => {
    const q = quoteTransport({ ...palletReturn, plannedReturnCrateG: '2000' });
    expect(q).toMatchObject({ status: 'OK', physicalKg: '29', total: '1000.00' });
  });
  it('a delivery ignores it', () => {
    const q = quoteTransport({
      ...palletReturn,
      rate: rate('TR-000109', 'OUTBOUND', 'PALLET_BAND'),
      plannedReturnCrateG: '2000',
    });
    expect(q.physicalKg).toBe('55.4');
  });
});
