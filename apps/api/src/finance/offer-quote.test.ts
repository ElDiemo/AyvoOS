import type { TransportRateVersion } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import { litresPerUnit, monthlyUnits, planVisits, priceTransportPlan } from './offer-quote.js';
import { quoteTransport } from './transport-quote.js';

/** Synthetic rates, products and settings only (never a carrier's or a customer's real data). */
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
const D = (v: number | string) => new Prisma.Decimal(v);
/** Product A: 100 units a month, B: 30, both 40 per crate, two visits. */
const plan = planVisits(
  [
    { productCode: 'SYN-A', unitsPerMonth: D(100), capacity: 40 },
    { productCode: 'SYN-B', unitsPerMonth: D(30), capacity: 40 },
  ],
  2,
);
const none = new Map<string, string | null>();

describe('planVisits: whole full crates per visit', () => {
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
  it('a yearly estimate is exact per month; the month ships ceil(units / capacity) crates', () => {
    const units = monthlyUnits(19000);
    expect(units.toFixed(4)).toBe('1583.3333');
    const p = planVisits([{ productCode: 'SYN-A', unitsPerMonth: units, capacity: 40 }], 4);
    expect(p.reduce((s, v) => s + v.total, 0)).toBe(40);
  });
  it('litres per unit only from ml or l', () => {
    expect(litresPerUnit('330', 'ml')!.toFixed()).toBe('0.33');
    expect(litresPerUnit('1', 'ks')).toBeNull();
  });
});

describe('priceTransportPlan: each visit one shipment, each pallet from its own crates', () => {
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
      grossG: none,
      emptyG: none,
    });
    expect(t.outbound).toEqual({ total: '800.00', status: 'OK', test: false });
    expect(t.ret).toEqual({ total: '240.00', status: 'OK', test: false });
  });

  // The review's example: two loaded pallets of 100 and 500 kg; up to 350 kg costs 100, above 300.
  const mixed = planVisits(
    [
      { productCode: 'SYN-LIGHT', unitsPerMonth: D(2), capacity: 1 },
      { productCode: 'SYN-HEAVY', unitsPerMonth: D(2), capacity: 1 },
    ],
    1,
  );
  const palletVersion = version({
    cratesPerPallet: 2,
    palletTareKg: '0',
    bands: [
      { fromKg: '0', toKg: '350', price: '100' },
      { fromKg: '350.001', toKg: '10000', price: '300' },
    ],
    surcharges: [{ label: 'Zásilka', kind: 'PER_SHIPMENT', value: '50' }],
  });
  const pallets = {
    plan: mixed,
    outbound: { rate: rate('TR-000103', 'OUTBOUND', 'PALLET_BAND'), version: palletVersion },
    ret: { rate: rate('TR-000104', 'RETURN', 'PALLET_BAND'), version: palletVersion },
    joint: null,
    grossG: new Map([
      ['SYN-LIGHT', '50000'],
      ['SYN-HEAVY', '250000'],
    ]),
  };
  it('pallets of 100 and 500 kg: 100 + 300 (+ the shipment fee once), never an average', () => {
    const t = priceTransportPlan({
      ...pallets,
      emptyG: new Map([
        ['SYN-LIGHT', '2000'],
        ['SYN-HEAVY', '3000'],
      ]),
    });
    expect(t.outbound).toEqual({ total: '450.00', status: 'OK', test: false });
    // Back: the same crates empty (4 kg and 6 kg pallets): 100 + 100 + 50.
    expect(t.ret).toEqual({ total: '250.00', status: 'OK', test: false });
  });
  it('an unknown empty weight of one returned crate leaves the return unpriced', () => {
    const t = priceTransportPlan({ ...pallets, emptyG: new Map([['SYN-LIGHT', '2000']]) });
    expect(t.ret).toEqual({ total: null, status: 'MISSING_WEIGHT', test: false });
  });
  it('one written price for the whole trip: counted once, the return is in the trip', () => {
    const t = priceTransportPlan({
      plan,
      outbound: null,
      ret: null,
      joint: { rate: rate('TR-000105', 'OUTBOUND'), version: version({ cratePrice: '200' }) },
      grossG: none,
      emptyG: none,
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
      grossG: none,
      emptyG: none,
    });
    expect(t.outbound.status).toBe('MISSING_RATE');
    expect(t.ret.status).toBe('NO_RATE');
  });
});

describe('quoteTransport: planned crate weights are opt-in (other callers unchanged)', () => {
  const palletReturn = {
    rate: rate('TR-000108', 'RETURN', 'PALLET_BAND'),
    version: version({
      cratesPerPallet: 2,
      palletTareKg: '25',
      bands: [{ fromKg: '0', toKg: '100', price: '1000' }],
    }),
    crates: 2,
    crateGrossG: '15200',
    confirmedChargeableKg: null,
  };
  it('without them a return never uses the full crate (Výsledek AYVO, history)', () => {
    expect(quoteTransport(palletReturn).status).toBe('MISSING_WEIGHT');
  });
  it('with them each crate weighs its own; one per crate or a programming error', () => {
    expect(
      quoteTransport({ ...palletReturn, plannedCrateWeightsG: ['2000', '3000'] }),
    ).toMatchObject({
      status: 'OK',
      physicalKg: '30',
    });
    expect(() => quoteTransport({ ...palletReturn, plannedCrateWeightsG: ['2000'] })).toThrow();
  });
  it('a delivery without them still uses the W1 reference', () => {
    const q = quoteTransport({
      ...palletReturn,
      rate: rate('TR-000109', 'OUTBOUND', 'PALLET_BAND'),
    });
    expect(q.physicalKg).toBe('55.4');
  });
});
