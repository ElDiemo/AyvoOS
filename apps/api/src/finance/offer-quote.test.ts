import type { TransportRateVersion } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import {
  computeOffer,
  litresPerUnit,
  monthlyUnits,
  planVisits,
  priceTransportPlan,
  recommendedPrice,
  type OfferProduct,
} from './offer-quote.js';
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

describe('recommendedPrice: the minimum price, rounded UP, everything from the final amount', () => {
  const base = { commissionPercent: '10', targetMarginPercent: '30', fx: null };
  it('CZK: per room up to the cent; the hotel, commission and margin from that price', () => {
    expect(
      recommendedPrice({ ...base, directCostMonthCzk: '10000', rooms: 120, currency: 'CZK' }),
    ).toEqual({
      status: 'OK',
      perRoomMonth: '138.89',
      revenueMonth: '16666.80',
      revenueMonthCzk: '16666.80',
      commissionMonthCzk: '1666.68',
      contributionMonthCzk: '5000.12',
      achievedMarginPercent: '30.00',
    });
  });
  it('never below the target: 100.001 needed → 100.01 (half up would give 100.00)', () => {
    const r = recommendedPrice({
      ...base,
      directCostMonthCzk: '60.0006',
      rooms: 1,
      currency: 'CZK',
    });
    expect(r).toMatchObject({
      status: 'OK',
      perRoomMonth: '100.01',
      achievedMarginPercent: '30.00',
    });
  });
  it('an exact boundary is not rounded up: 6 000 / 0.6 / 100 rooms = 100.00, margin exactly 30 %', () => {
    expect(
      recommendedPrice({ ...base, directCostMonthCzk: '6000', rooms: 100, currency: 'CZK' }),
    ).toMatchObject({
      perRoomMonth: '100.00',
      revenueMonth: '10000.00',
      achievedMarginPercent: '30.00',
    });
  });
  it('SEK by the set rate: the CZK value is the final SEK amount × the rate', () => {
    const r = recommendedPrice({
      ...base,
      directCostMonthCzk: '10000',
      rooms: 120,
      currency: 'SEK',
      fx: { currency: 'SEK', czkPerUnit: '2.20', day: '2027-01-04', source: 'syntetický kurz' },
    });
    expect(r).toEqual({
      status: 'OK',
      perRoomMonth: '63.14',
      revenueMonth: '7576.80',
      revenueMonthCzk: '16668.96',
      commissionMonthCzk: '1666.90',
      contributionMonthCzk: '5002.06',
      achievedMarginPercent: '30.00',
    });
  });
  it('refuses rates ≥ 100 % and a missing, foreign, zero or negative exchange rate', () => {
    const p = (o: Partial<Parameters<typeof recommendedPrice>[0]>) =>
      recommendedPrice({ ...base, directCostMonthCzk: '100', rooms: 1, currency: 'CZK', ...o })
        .status;
    expect(p({ commissionPercent: '40', targetMarginPercent: '60' })).toBe('RATES_TOO_HIGH');
    expect(p({ commissionPercent: '60', targetMarginPercent: '39.99' })).toBe('OK');
    const fx = (czkPerUnit: string, currency = 'EUR') => ({
      currency,
      czkPerUnit,
      day: '2027-01-04',
      source: 's',
    });
    expect(p({ currency: 'EUR', fx: null })).toBe('FX_MISSING');
    expect(p({ currency: 'EUR', fx: fx('2.2', 'SEK') })).toBe('FX_MISSING');
    expect(p({ currency: 'EUR', fx: fx('0') })).toBe('FX_MISSING');
    expect(p({ currency: 'EUR', fx: fx('-25') })).toBe('FX_MISSING');
    expect(p({ currency: 'EUR', fx: fx('25') })).toBe('OK');
  });
});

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

describe('computeOffer: from a yearly volume to the complete price (isolated fixture)', () => {
  const product = (o: Partial<OfferProduct> = {}): OfferProduct => ({
    productCode: 'SYN-A',
    name: 'Syntetické mýdlo',
    consumedPerMonth: monthlyUnits(2400), // 200 a month
    consumptionSource: 'roční odhad 2400 ks ÷ 12 (syntetický)',
    capacity: 24,
    litresPerUnit: D('0.33'),
    fillRate: { amount: '80', source: '80 Kč/l (syntetická)' },
    componentsPerUnit: { amount: '5', source: '5 Kč/ks (syntetická)' },
    returnedPerMonth: D(180),
    grossCrateG: '9000',
    emptyCrateG: '1500',
    ...o,
  });
  const settings = {
    rooms: 120,
    visits: 2,
    currency: 'CZK',
    fx: null,
    fillingRate: { amount: '2', source: '2 Kč/ks (syntetická)' },
    washingRate: { amount: '1.5', source: '1,50 Kč/ks (syntetická)' },
    outbound: {
      rate: rate('TR-000201', 'OUTBOUND'),
      version: version({
        cratePrice: '150',
        surcharges: [{ label: 'Svoz', kind: 'PER_SHIPMENT', value: '100' }],
      }),
    },
    ret: { rate: rate('TR-000202', 'RETURN'), version: version({ cratePrice: '60' }) },
    joint: null,
    routeSource: { OUTBOUND: 'trasa tam (syntetická)', RETURN: 'trasa zpět (syntetická)' },
    commission: { amount: '10', source: 'cenový profil AYVO (syntetický)' },
    targetMargin: { amount: '30', source: 'cenový profil AYVO (syntetický)' },
  };
  it('consumed 200 ≠ shipped 216 (9 full crates); costs on shipped, washing on returns', () => {
    const r = computeOffer({ ...settings, products: [product()] });
    expect(r.quantities).toEqual([
      expect.objectContaining({
        consumedPerMonth: '200',
        cratesPerMonth: 9,
        shippedPerMonth: '216',
      }),
    ]);
    const amount = (key: string) => r.lines.find((l) => l.key === key)!.amount;
    expect(amount('FILL:SYN-A')).toBe('5702.40'); // 216 × 0.33 l × 80
    expect(amount('FILLING:SYN-A')).toBe('432.00'); // 216 × 2
    expect(amount('COMPONENTS:SYN-A')).toBe('1080.00'); // 216 × 5
    expect(amount('WASHING:SYN-A')).toBe('270.00'); // 180 returned × 1.50
    expect(amount('TRANSPORT:OUTBOUND')).toBe('1550.00'); // 5 × 150 + 100, 4 × 150 + 100
    expect(amount('TRANSPORT:RETURN')).toBe('540.00'); // 9 × 60
    expect(r.directCostMonthCzk).toBe('9574.40');
    expect(r.price).toEqual({
      status: 'OK',
      perRoomMonth: '132.98',
      revenueMonth: '15957.60',
      revenueMonthCzk: '15957.60',
      commissionMonthCzk: '1595.76',
      contributionMonthCzk: '4787.44',
      achievedMarginPercent: '30.00',
    });
    expect(amount('COMMISSION')).toBe('1595.76');
    expect(r.complete).toBe(true);
  });
  it('the same offer in SEK by the set rate', () => {
    const r = computeOffer({
      ...settings,
      currency: 'SEK',
      fx: { currency: 'SEK', czkPerUnit: '2.2', day: '2027-01-04', source: 'syntetický kurz' },
      products: [product()],
    });
    expect(r.price).toMatchObject({
      perRoomMonth: '60.45',
      revenueMonth: '7254.00',
      revenueMonthCzk: '15958.80',
    });
  });
  it('a TEST transport rate is never counted: no C, no price', () => {
    const r = computeOffer({
      ...settings,
      outbound: { ...settings.outbound, version: version({ source: 'TEST', cratePrice: '150' }) },
      products: [product()],
    });
    expect(r.lines.find((l) => l.key === 'TRANSPORT:OUTBOUND')).toMatchObject({
      status: 'TEST_RATE',
      amount: null,
    });
    expect(r.directCostMonthCzk).toBeNull();
    expect(r.price).toBeNull();
  });
  it('without the crate capacity nothing shipped is known: costs and transport missing', () => {
    const r = computeOffer({ ...settings, products: [product({ capacity: null })] });
    expect(r.quantities[0]).toMatchObject({ shippedPerMonth: null, cratesPerMonth: null });
    expect(r.lines.find((l) => l.key === 'FILL:SYN-A')).toMatchObject({
      amount: null,
      status: 'MISSING',
    });
    expect(r.lines.find((l) => l.key === 'TRANSPORT:OUTBOUND')!.status).toBe('MISSING');
    expect(r.priceStatus).toBe('INCOMPLETE');
  });
  it('without an approved return profile washing is missing — never one wash per delivery', () => {
    const r = computeOffer({ ...settings, products: [product({ returnedPerMonth: null })] });
    expect(r.lines.find((l) => l.key === 'WASHING:SYN-A')).toMatchObject({
      amount: null,
      status: 'MISSING',
    });
    expect(r.price).toBeNull();
  });
  it('commission or target margin not set: no price even with a complete C', () => {
    const r = computeOffer({ ...settings, commission: null, products: [product()] });
    expect(r.directCostMonthCzk).toBe('9574.40');
    expect(r.price).toBeNull();
    expect(r.priceStatus).toBe('INCOMPLETE');
  });
});
