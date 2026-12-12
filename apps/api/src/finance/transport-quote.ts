import type { TransportQuote, TransportRateVersion, TransportRate } from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';

const D = (v: string | number) => new Prisma.Decimal(v);
const money = (d: Prisma.Decimal) => d.toDecimalPlaces(2).toFixed(2);
const kg3 = (d: Prisma.Decimal) => d.toDecimalPlaces(3).toFixed();

export interface QuoteInput {
  rate: Pick<TransportRate, 'code' | 'direction' | 'model' | 'palletUnit'>;
  /** The version in force on the day, or null (MISSING_RATE). */
  version: TransportRateVersion | null;
  crates: number;
  /** One crate's physical gross weight from W1 (g), or null when not measured. */
  crateGrossG: string | null;
  /** A chargeable kg confirmed by the carrier (per pallet, or the shipment with PER_SHIPMENT). */
  confirmedChargeableKg: string | null;
}

/**
 * The price of transporting `crates` crates by one rate line (pure; unit tested). The physical
 * weight (W1: crate reference × crates + pallet tare) is kept apart from the CHARGEABLE weight the
 * tariff bills: max(physical, volumetric from the tariff's pallet dimensions × kg/m³, minimum),
 * rounded UP to the tariff's step — or a confirmed figure from the carrier's offer. Pallets come
 * from the documented capacity (crates per pallet), never from kg alone. A missing version, weight
 * or band is a status with no price — never 0.
 * - PER_CRATE: one crate = one parcel = the crate price; PER_UNIT surcharges per crate.
 * - PALLET_BAND + PER_PALLET: each pallet priced by the band of its chargeable kg.
 * - PALLET_BAND + PER_SHIPMENT: one band price for the shipment's total chargeable kg.
 * Surcharges: PERCENT of the base, PER_UNIT × units, PER_SHIPMENT once.
 */
export function quoteTransport(input: QuoteInput): TransportQuote {
  const { rate, version: v, crates } = input;
  const out: TransportQuote = {
    rateCode: rate.code,
    direction: rate.direction,
    model: rate.model,
    source: v?.source ?? null,
    status: 'OK',
    crates,
    units: null,
    physicalKg: null,
    chargeableKg: null,
    chargeableBasis: null,
    base: null,
    surcharges: [],
    total: null,
    crateGrossG: input.crateGrossG,
  };
  if (!v) return { ...out, status: 'MISSING_RATE' };
  const crateKg = input.crateGrossG === null ? null : D(input.crateGrossG).div(1000);

  if (rate.model === 'PER_CRATE') {
    if (v.cratePrice === null) return { ...out, status: 'MISSING_RATE' };
    const base = D(v.cratePrice).times(crates);
    return finish(
      { ...out, units: crates, physicalKg: crateKg ? kg3(crateKg.times(crates)) : null },
      v,
      base,
      crates,
    );
  }

  // PALLET_BAND
  if (!v.cratesPerPallet || v.bands.length === 0) return { ...out, status: 'MISSING_RATE' };
  const perPallet = v.cratesPerPallet;
  const pallets = Math.ceil(crates / perPallet);
  const loads = Array.from({ length: pallets }, (_, i) =>
    i < pallets - 1 ? perPallet : crates - perPallet * (pallets - 1),
  );
  const tare = v.palletTareKg === null ? D(0) : D(v.palletTareKg);
  const physical = crateKg ? loads.map((n) => crateKg.times(n).plus(tare)) : null;
  const withUnits = {
    ...out,
    units: pallets,
    physicalKg: physical ? kg3(physical.reduce((s, x) => s.plus(x), D(0))) : null,
  };
  const confirmed = input.confirmedChargeableKg === null ? null : D(input.confirmedChargeableKg);
  if (!confirmed && !physical) return { ...withUnits, status: 'MISSING_WEIGHT' };
  const chargeable = (physicalKg: Prisma.Decimal) => {
    let c = physicalKg;
    if (v.volumetricKgPerM3 && v.palletLengthMm && v.palletWidthMm && v.palletHeightMm) {
      const m3 = D(v.palletLengthMm).times(v.palletWidthMm).times(v.palletHeightMm).div(1e9);
      c = Prisma.Decimal.max(c, m3.times(v.volumetricKgPerM3));
    }
    if (v.minChargeableKg) c = Prisma.Decimal.max(c, D(v.minChargeableKg));
    if (v.chargeableStepKg && !D(v.chargeableStepKg).isZero())
      c = c.div(v.chargeableStepKg).ceil().times(v.chargeableStepKg);
    return c;
  };
  const band = (c: Prisma.Decimal) =>
    v.bands.find((b) => c.greaterThanOrEqualTo(b.fromKg) && c.lessThanOrEqualTo(b.toKg)) ?? null;

  if (rate.palletUnit === 'PER_SHIPMENT') {
    const total = confirmed ?? chargeable(physical!.reduce((s, x) => s.plus(x), D(0)));
    const b = band(total);
    const at = {
      ...withUnits,
      chargeableKg: kg3(total),
      chargeableBasis: confirmed ? ('CONFIRMED' as const) : ('TARIFF_RULE' as const),
    };
    if (!b) return { ...at, status: 'NO_BAND' };
    return finish(at, v, D(b.price), pallets);
  }
  // PER_PALLET
  const charged = confirmed ? loads.map(() => confirmed) : physical!.map(chargeable);
  const at = {
    ...withUnits,
    chargeableKg: kg3(charged.reduce((s, x) => s.plus(x), D(0))),
    chargeableBasis: confirmed ? ('CONFIRMED' as const) : ('TARIFF_RULE' as const),
  };
  let base = D(0);
  for (const c of charged) {
    const b = band(c);
    if (!b) return { ...at, status: 'NO_BAND' };
    base = base.plus(b.price);
  }
  return finish(at, v, base, pallets);
}

function finish(
  out: TransportQuote,
  v: TransportRateVersion,
  base: Prisma.Decimal,
  units: number,
): TransportQuote {
  const surcharges = v.surcharges.map((s) => ({
    label: s.label,
    amount:
      s.kind === 'PERCENT'
        ? base.times(s.value).div(100)
        : s.kind === 'PER_UNIT'
          ? D(s.value).times(units)
          : D(s.value),
  }));
  const total = surcharges.reduce((sum, s) => sum.plus(s.amount), base);
  return {
    ...out,
    base: money(base),
    surcharges: surcharges.map((s) => ({ label: s.label, amount: money(s.amount) })),
    total: money(total),
  };
}
