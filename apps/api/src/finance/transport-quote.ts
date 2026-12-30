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
  /**
   * PER_CRATE only: the crates travel in this many shipments (default 1 — one real shipment), so a
   * PER_SHIPMENT surcharge counts once per shipment. Base, PERCENT and PER_UNIT do not depend on
   * how the crates are split (linear per crate); the total is rounded once at the end. A monthly
   * estimate passes its estimated shipment count; the split of crates stays unknown.
   */
  shipments?: number;
  /**
   * Finance → Kalkulace nabídky only (an explicit planning input, never a confirmed chargeable kg,
   * never in the transport history or Výsledek AYVO, which never pass it): the physical weight of
   * EACH crate in loading order (g) — full crates out, empty ones back. When given (length =
   * crates) it replaces `crateGrossG` and the return rule, and pallet i carries crates
   * [i × capacity, (i + 1) × capacity) — each pallet weighed from its own crates, never an average.
   * One unknown weight makes the weight unknown (MISSING_WEIGHT where the tariff needs it).
   */
  plannedCrateWeightsG?: readonly (string | null)[] | null;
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
 * - PALLET_BAND + PER_SHIPMENT: one band price for the shipment's total chargeable kg, the rules
 *   applied per pallet or once per shipment as the tariff's `chargeableRuleScope` says (without a
 *   scope only a confirmed kg prices it).
 * A return never uses W1's full packed crate; an unknown pallet tare is unknown, never 0. Pallet
 * stacking is informational (the documented crates per pallet carry the capacity; no loading
 * metres).
 * Surcharges: PERCENT of the base, PER_UNIT × units, PER_SHIPMENT once (PER_CRATE: once per
 * shipment of `shipments`).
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
  // A return never uses W1's full packed crate (it carries no returned content): without a
  // documented weight the return is MISSING_WEIGHT unless a chargeable kg is confirmed.
  const crateKg =
    rate.direction === 'RETURN' || input.crateGrossG === null
      ? null
      : D(input.crateGrossG).div(1000);
  const planned = input.plannedCrateWeightsG ?? null;
  if (planned && planned.length !== crates) throw new Error('one planned weight per crate');
  const plannedKg =
    planned && planned.every((g) => g !== null) ? planned.map((g) => D(g!).div(1000)) : null;
  /** The physical kg of `n` crates starting at crate `from` (planned weights, else the reference). */
  const cratesKg = (from: number, n: number): Prisma.Decimal | null =>
    planned
      ? plannedKg
        ? plannedKg.slice(from, from + n).reduce((s, x) => s.plus(x), D(0))
        : null
      : crateKg
        ? crateKg.times(n)
        : null;

  if (rate.model === 'PER_CRATE') {
    if (v.cratePrice === null) return { ...out, status: 'MISSING_RATE' };
    const base = D(v.cratePrice).times(crates);
    return finish(
      {
        ...out,
        units: crates,
        physicalKg: (() => {
          const kg = cratesKg(0, crates);
          return kg ? kg3(kg) : null;
        })(),
      },
      v,
      base,
      crates,
      input.shipments ?? 1,
    );
  }

  // PALLET_BAND
  if (!v.cratesPerPallet || v.bands.length === 0) return { ...out, status: 'MISSING_RATE' };
  const perPallet = v.cratesPerPallet;
  const pallets = Math.ceil(crates / perPallet);
  const loads = Array.from({ length: pallets }, (_, i) =>
    i < pallets - 1 ? perPallet : crates - perPallet * (pallets - 1),
  );
  // An unknown pallet tare is unknown — never 0 (an explicit 0 is a real zero).
  const tare = v.palletTareKg === null ? null : D(v.palletTareKg);
  const perLoad = loads.map((n, i) => cratesKg(i * perPallet, n));
  const physical =
    tare && perLoad.every((x) => x !== null) ? perLoad.map((x) => x!.plus(tare)) : null;
  const physicalSum = physical ? physical.reduce((s, x) => s.plus(x), D(0)) : null;
  const withUnits = { ...out, units: pallets, physicalKg: physicalSum ? kg3(physicalSum) : null };
  const confirmed = input.confirmedChargeableKg === null ? null : D(input.confirmedChargeableKg);
  if (!confirmed && !physical) return { ...withUnits, status: 'MISSING_WEIGHT' };

  // A volumetric rule without the whole pallet (length, width, height) is an incomplete tariff:
  // never priced by the rule (no silent fall-back to the physical weight); a confirmed kg is the
  // separate explicit path.
  const volumetric = v.volumetricKgPerM3 !== null && !D(v.volumetricKgPerM3).isZero();
  const wholePallet = Boolean(v.palletLengthMm && v.palletWidthMm && v.palletHeightMm);
  if (volumetric && !wholePallet && !confirmed) return { ...withUnits, status: 'MISSING_RATE' };

  const m3 =
    v.palletLengthMm && v.palletWidthMm && v.palletHeightMm
      ? D(v.palletLengthMm).times(v.palletWidthMm).times(v.palletHeightMm).div(1e9)
      : null;
  /** The tariff's rule on a weight that stands for `count` pallets (1 = per pallet). */
  const rule = (physicalKg: Prisma.Decimal, count: number) => {
    let c = physicalKg;
    if (v.volumetricKgPerM3 && m3)
      c = Prisma.Decimal.max(c, m3.times(count).times(v.volumetricKgPerM3));
    if (v.minChargeableKg) c = Prisma.Decimal.max(c, D(v.minChargeableKg));
    if (v.chargeableStepKg && !D(v.chargeableStepKg).isZero())
      c = c.div(v.chargeableStepKg).ceil().times(v.chargeableStepKg);
    return c;
  };
  const hasRules = Boolean(v.volumetricKgPerM3 || v.minChargeableKg || v.chargeableStepKg);
  const band = (c: Prisma.Decimal) =>
    v.bands.find((b) => c.greaterThanOrEqualTo(b.fromKg) && c.lessThanOrEqualTo(b.toKg)) ?? null;
  const basis = confirmed ? ('CONFIRMED' as const) : ('TARIFF_RULE' as const);

  if (rate.palletUnit === 'PER_SHIPMENT') {
    let total: Prisma.Decimal;
    if (confirmed) total = confirmed;
    else if (!hasRules) total = physicalSum!;
    else if (v.chargeableRuleScope === 'PER_PALLET')
      // e.g. a minimum per pallet: each pallet is charged first, the shipment is their sum.
      total = physical!.map((x) => rule(x, 1)).reduce((s, x) => s.plus(x), D(0));
    else if (v.chargeableRuleScope === 'PER_SHIPMENT') total = rule(physicalSum!, pallets);
    // A rule without its scope cannot be applied safely: only a confirmed kg prices it.
    else return { ...withUnits, status: 'MISSING_WEIGHT' };
    const at = { ...withUnits, chargeableKg: kg3(total), chargeableBasis: basis };
    const b = band(total);
    if (!b) return { ...at, status: 'NO_BAND' };
    return finish(at, v, D(b.price), pallets);
  }
  // PER_PALLET: each pallet by its own band; the rules apply per pallet.
  const charged = confirmed ? loads.map(() => confirmed) : physical!.map((x) => rule(x, 1));
  const at = {
    ...withUnits,
    chargeableKg: kg3(charged.reduce((s, x) => s.plus(x), D(0))),
    chargeableBasis: basis,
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
  shipments = 1,
): TransportQuote {
  const surcharges = v.surcharges.map((s) => ({
    label: s.label,
    amount:
      s.kind === 'PERCENT'
        ? base.times(s.value).div(100)
        : s.kind === 'PER_UNIT'
          ? D(s.value).times(units)
          : D(s.value).times(shipments),
  }));
  const total = surcharges.reduce((sum, s) => sum.plus(s.amount), base);
  return {
    ...out,
    base: money(base),
    surcharges: surcharges.map((s) => ({ label: s.label, amount: money(s.amount) })),
    total: money(total),
  };
}
