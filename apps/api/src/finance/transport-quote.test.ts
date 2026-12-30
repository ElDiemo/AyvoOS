import type { TransportRateVersion } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { quoteTransport, type QuoteInput } from './transport-quote.js';

/** Synthetic rates only (never a carrier's real price list). */
const version = (o: Partial<TransportRateVersion> = {}): TransportRateVersion => ({
  id: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  effectiveFrom: '2027-01-01',
  source: 'TEST',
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
const perCrate = (code: string, direction: 'OUTBOUND' | 'RETURN') => ({
  code,
  direction,
  model: 'PER_CRATE' as const,
  palletUnit: null,
});
const pallet = (unit: 'PER_PALLET' | 'PER_SHIPMENT') => ({
  code: 'TR-000003',
  direction: 'OUTBOUND' as const,
  model: 'PALLET_BAND' as const,
  palletUnit: unit,
});
const swedishPallet = (o: Partial<TransportRateVersion> = {}) =>
  version({
    cratesPerPallet: 12,
    palletTareKg: '25',
    minChargeableKg: '100',
    chargeableStepKg: '10',
    bands: [
      { fromKg: '0', toKg: '300', price: '2500' },
      { fromKg: '300.001', toKg: '1000', price: '3400' },
    ],
    surcharges: [{ label: 'Palivo', kind: 'PERCENT', value: '18' }],
    ...o,
  });
const q = (o: Partial<QuoteInput>) =>
  quoteTransport({
    rate: perCrate('TR-000001', 'OUTBOUND'),
    version: null,
    crates: 1,
    crateGrossG: '15200',
    confirmedChargeableKg: null,
    ...o,
  });

describe('transport quote (synthetic rates)', () => {
  it('domestic PPL by crate: one crate = one parcel; % and per-crate surcharges; physical kg apart', () => {
    const r = q({
      crates: 3,
      version: version({
        cratePrice: '189',
        surcharges: [
          { label: 'Palivo', kind: 'PERCENT', value: '10' },
          { label: 'Mýto', kind: 'PER_UNIT', value: '5' },
        ],
      }),
    });
    expect(r).toMatchObject({
      status: 'OK',
      units: 3,
      physicalKg: '45.6',
      chargeableKg: null,
      base: '567.00',
      total: '638.70',
    });
    expect(r.surcharges).toEqual([
      { label: 'Palivo', amount: '56.70' },
      { label: 'Mýto', amount: '15.00' },
    ]);
  });

  it('the return has its own tariff: a different price per crate, never the outbound one', () => {
    const back = q({
      rate: perCrate('TR-000002', 'RETURN'),
      crates: 2,
      version: version({ cratePrice: '149' }),
    });
    expect(back).toMatchObject({ direction: 'RETURN', status: 'OK', total: '298.00' });
  });

  it('Swedish pallet: 25 crates at a documented 12 per pallet = 3 pallets; physical vs chargeable kg per tariff', () => {
    const r = q({ rate: pallet('PER_PALLET'), crates: 25, version: swedishPallet() });
    // physical: 12 × 15.2 + 25 = 207.4 (twice), 1 × 15.2 + 25 = 40.2
    expect(r).toMatchObject({ units: 3, physicalKg: '455', chargeableBasis: 'TARIFF_RULE' });
    // chargeable: 207.4 → 210 (step 10), 210, 40.2 → 100 (minimum) = 520; each in band 1
    expect(r.chargeableKg).toBe('520');
    expect(r).toMatchObject({ base: '7500.00', total: '8850.00' });
  });

  it('volumetric weight from the tariff pallet dimensions can exceed the physical one', () => {
    const r = q({
      rate: pallet('PER_PALLET'),
      crates: 25,
      version: swedishPallet({
        palletLengthMm: 1200,
        palletWidthMm: 800,
        palletHeightMm: 1600,
        volumetricKgPerM3: '250', // 1.536 m³ × 250 = 384 kg → 390 (step 10)
      }),
    });
    expect(r.chargeableKg).toBe('1170');
    expect(r).toMatchObject({ base: '10200.00', total: '12036.00' });
  });

  it('per shipment: one band price for the total chargeable kg, once (rules once per shipment)', () => {
    const r = q({
      rate: pallet('PER_SHIPMENT'),
      crates: 25,
      version: swedishPallet({ chargeableRuleScope: 'PER_SHIPMENT' }),
    });
    expect(r).toMatchObject({ units: 3, chargeableKg: '460', base: '3400.00' });
  });

  it('per shipment, a minimum PER PALLET vs PER SHIPMENT: two pallets of 150 kg, minimum 250 kg', () => {
    const v = (scope: 'PER_PALLET' | 'PER_SHIPMENT' | null) =>
      version({
        cratesPerPallet: 10,
        palletTareKg: '25',
        minChargeableKg: '250',
        chargeableRuleScope: scope,
        bands: [
          { fromKg: '0', toKg: '400', price: '1000' },
          { fromKg: '400.001', toKg: '1000', price: '1800' },
        ],
      });
    // 10 crates × 12.5 kg + 25 kg tare = 150 kg per pallet, two pallets.
    const at = (scope: 'PER_PALLET' | 'PER_SHIPMENT' | null) =>
      q({ rate: pallet('PER_SHIPMENT'), crates: 20, crateGrossG: '12500', version: v(scope) });
    expect(at('PER_PALLET')).toMatchObject({
      physicalKg: '300',
      chargeableKg: '500',
      base: '1800.00',
    });
    expect(at('PER_SHIPMENT')).toMatchObject({
      physicalKg: '300',
      chargeableKg: '300',
      base: '1000.00',
    });
    // A rule whose scope the tariff does not state: only a confirmed kg prices it.
    expect(at(null)).toMatchObject({ status: 'MISSING_WEIGHT', total: null });
    expect(
      q({
        rate: pallet('PER_SHIPMENT'),
        crates: 20,
        crateGrossG: '12500',
        version: v(null),
        confirmedChargeableKg: '520',
      }),
    ).toMatchObject({ status: 'OK', chargeableBasis: 'CONFIRMED', base: '1800.00' });
  });

  it('stacking is informational: the documented crates per pallet carry the capacity, the price is the same', () => {
    const a = q({
      rate: pallet('PER_PALLET'),
      crates: 25,
      version: swedishPallet({ stackable: true }),
    });
    const b = q({
      rate: pallet('PER_PALLET'),
      crates: 25,
      version: swedishPallet({ stackable: false }),
    });
    expect(a.total).toBe(b.total);
    expect(a.units).toBe(3);
  });

  it('a return never uses the full packed crate: MISSING_WEIGHT unless a chargeable kg is confirmed', () => {
    const back = { ...pallet('PER_PALLET'), direction: 'RETURN' as const };
    expect(q({ rate: back, crates: 25, version: swedishPallet() })).toMatchObject({
      status: 'MISSING_WEIGHT',
      physicalKg: null,
    });
    expect(
      q({ rate: back, crates: 25, version: swedishPallet(), confirmedChargeableKg: '200' }),
    ).toMatchObject({ status: 'OK', physicalKg: null, base: '7500.00' });
    // By crate the return needs no weight; the physical weight stays unknown.
    expect(
      q({
        rate: perCrate('TR-000002', 'RETURN'),
        crates: 2,
        version: version({ cratePrice: '149' }),
      }),
    ).toMatchObject({ status: 'OK', physicalKg: null, total: '298.00' });
  });

  it('an unknown pallet tare is unknown, never 0; an explicit 0 is a real zero', () => {
    const noTare = q({
      rate: pallet('PER_PALLET'),
      crates: 12,
      version: swedishPallet({ palletTareKg: null }),
    });
    expect(noTare).toMatchObject({ status: 'MISSING_WEIGHT', physicalKg: null });
    const confirmed = q({
      rate: pallet('PER_PALLET'),
      crates: 12,
      version: swedishPallet({ palletTareKg: null }),
      confirmedChargeableKg: '200',
    });
    expect(confirmed).toMatchObject({
      status: 'OK',
      physicalKg: null,
      chargeableBasis: 'CONFIRMED',
    });
    const zero = q({
      rate: pallet('PER_PALLET'),
      crates: 12,
      version: swedishPallet({ palletTareKg: '0' }),
    });
    expect(zero.physicalKg).toBe('182.4'); // 12 × 15.2, no tare
  });

  it('a confirmed chargeable kg from the carrier replaces the rule and is labelled CONFIRMED', () => {
    const r = q({
      rate: pallet('PER_PALLET'),
      crates: 25,
      version: swedishPallet(),
      confirmedChargeableKg: '350',
    });
    expect(r).toMatchObject({
      chargeableBasis: 'CONFIRMED',
      chargeableKg: '1050',
      base: '10200.00',
    });
  });

  it('volumetric rule: the whole pallet gives 384 kg from 150 physical; a missing height is never priced by the rule', () => {
    const v = (height: number | null) =>
      version({
        cratesPerPallet: 10,
        palletTareKg: '25',
        palletLengthMm: 1200,
        palletWidthMm: 800,
        palletHeightMm: height,
        volumetricKgPerM3: '250',
        bands: [{ fromKg: '0', toKg: '500', price: '1000' }],
      });
    // 10 × 12.5 kg + 25 kg = 150 kg physical; 1.2 × 0.8 × 1.6 m = 1.536 m³ × 250 = 384 kg.
    const whole = q({
      rate: pallet('PER_PALLET'),
      crates: 10,
      crateGrossG: '12500',
      version: v(1600),
    });
    expect(whole).toMatchObject({
      status: 'OK',
      physicalKg: '150',
      chargeableKg: '384',
      base: '1000.00',
    });
    const noHeight = q({
      rate: pallet('PER_PALLET'),
      crates: 10,
      crateGrossG: '12500',
      version: v(null),
    });
    expect(noHeight).toMatchObject({ status: 'MISSING_RATE', chargeableKg: null, total: null });
    // A confirmed chargeable kg stays the separate explicit path.
    const confirmed = q({
      rate: pallet('PER_PALLET'),
      crates: 10,
      crateGrossG: '12500',
      version: v(null),
      confirmedChargeableKg: '384',
    });
    expect(confirmed).toMatchObject({
      status: 'OK',
      chargeableBasis: 'CONFIRMED',
      base: '1000.00',
    });
  });

  it('missing rate, weight or band: a status, never a price of 0', () => {
    expect(q({ version: null })).toMatchObject({ status: 'MISSING_RATE', total: null });
    const noWeight = q({
      rate: pallet('PER_PALLET'),
      crates: 2,
      version: swedishPallet(),
      crateGrossG: null,
    });
    expect(noWeight).toMatchObject({ status: 'MISSING_WEIGHT', total: null, physicalKg: null });
    const confirmedOnly = q({
      rate: pallet('PER_PALLET'),
      crates: 2,
      version: swedishPallet(),
      crateGrossG: null,
      confirmedChargeableKg: '120',
    });
    expect(confirmedOnly).toMatchObject({ status: 'OK', base: '2500.00', physicalKg: null });
    const heavy = q({
      rate: pallet('PER_PALLET'),
      crates: 12,
      version: swedishPallet({ bands: [{ fromKg: '0', toKg: '100', price: '1' }] }),
    });
    expect(heavy).toMatchObject({ status: 'NO_BAND', total: null });
  });

  it('PER_CRATE across shipments: PER_SHIPMENT once per shipment; base, % and per-crate linear', () => {
    const v = version({
      cratePrice: '150',
      surcharges: [
        { label: 'Palivo', kind: 'PERCENT', value: '10' },
        { label: 'Manipulace', kind: 'PER_UNIT', value: '5' },
        { label: 'Svoz', kind: 'PER_SHIPMENT', value: '100' },
      ],
    });
    // One real shipment (the default): the fee once — unchanged for Výsledek AYVO.
    expect(q({ crates: 6, version: v }).total).toBe('1120.00'); // 900 + 90 + 30 + 100
    expect(q({ crates: 6, version: v, shipments: 1 }).total).toBe('1120.00');
    const two = q({ crates: 6, version: v, shipments: 2 });
    expect(two.total).toBe('1220.00');
    expect(two.surcharges).toEqual([
      { label: 'Palivo', amount: '90.00' },
      { label: 'Manipulace', amount: '30.00' },
      { label: 'Svoz', amount: '200.00' },
    ]);
  });
});
