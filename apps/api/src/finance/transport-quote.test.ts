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

  it('per shipment: one band price for the total chargeable kg, once', () => {
    const r = q({ rate: pallet('PER_SHIPMENT'), crates: 25, version: swedishPallet() });
    expect(r).toMatchObject({ units: 3, chargeableKg: '460', base: '3400.00' });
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
});
