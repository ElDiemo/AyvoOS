import type { TransportQuote, TransportRate, TransportRateVersion } from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { quoteTransport } from './transport-quote.js';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): the pure parts of the offer calculation (unit
 * tested on synthetic data). Exact decimals throughout; a missing input is reported, never 0.
 */
type Dec = Prisma.Decimal;
const D = (v: string | number | Dec) => new Prisma.Decimal(v);
const money = (d: Dec) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);

/** An exchange rate as set in Finance: how many CZK one unit of `currency` costs on `day`. */
export interface FxRate {
  currency: string;
  czkPerUnit: string;
  day: string;
  source: string;
}

export type PriceResult =
  | {
      status: 'OK';
      /** The minimum price per room and month, rounded UP to 2 decimals, in the offer currency. */
      perRoomMonth: string;
      /** perRoomMonth × rooms, in the offer currency. */
      revenueMonth: string;
      /** The CZK value of that same final amount (× the set rate), 2 decimals. */
      revenueMonthCzk: string;
      commissionMonthCzk: string;
      contributionMonthCzk: string;
      /** The contribution margin the final price reaches (% of revenue, 2 decimals, rounded down). */
      achievedMarginPercent: string;
    }
  | { status: 'RATES_TOO_HIGH' }
  | { status: 'FX_MISSING' };

/**
 * The recommended minimum price from the complete monthly direct cost C (CZK, transport included,
 * before commission) with the commission and the target contribution margin, both % of revenue:
 * required revenue = C / (1 − commission − margin); a sum of rates ≥ 100 % is refused. Another
 * currency only by a set rate > 0 (never 1:1). The price per room is rounded UP to 2 decimals, so
 * the final price never falls below the target; the hotel's month, its CZK value, the commission
 * and the margin reached are all derived from that same final amount.
 */
export function recommendedPrice(input: {
  directCostMonthCzk: string;
  commissionPercent: string;
  targetMarginPercent: string;
  rooms: number;
  currency: string;
  fx: FxRate | null;
}): PriceResult {
  const c = D(input.commissionPercent).div(100);
  const share = c.plus(D(input.targetMarginPercent).div(100));
  if (share.greaterThanOrEqualTo(1)) return { status: 'RATES_TOO_HIGH' };
  let czkPerUnit = D(1);
  if (input.currency !== 'CZK') {
    if (!input.fx || input.fx.currency !== input.currency) return { status: 'FX_MISSING' };
    czkPerUnit = D(input.fx.czkPerUnit);
    if (!czkPerUnit.greaterThan(0)) return { status: 'FX_MISSING' };
  }
  const cost = D(input.directCostMonthCzk);
  const required = cost.div(D(1).minus(share)).div(czkPerUnit);
  const perRoom = required.div(input.rooms).toDecimalPlaces(2, Prisma.Decimal.ROUND_UP);
  const revenue = perRoom.times(input.rooms);
  const revenueCzk = revenue.times(czkPerUnit);
  const commission = revenueCzk.times(c);
  const contribution = revenueCzk.minus(cost).minus(commission);
  return {
    status: 'OK',
    perRoomMonth: perRoom.toFixed(2),
    revenueMonth: revenue.toFixed(2),
    revenueMonthCzk: money(revenueCzk),
    commissionMonthCzk: money(commission),
    contributionMonthCzk: money(contribution),
    achievedMarginPercent: revenueCzk.isZero()
      ? '0.00'
      : contribution
          .div(revenueCzk)
          .times(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN)
          .toFixed(2),
  };
}

/** Units per month of a product: a yearly estimate ÷ 12 (exact; the norm path does not exist yet). */
export const monthlyUnits = (unitsPerYear: number) => D(unitsPerYear).div(12);

/**
 * The delivery plan of one month: by the end of visit k (of n) the hotel has received at least
 * k/n of each product's monthly consumption, always in WHOLE full crates of the product's capacity
 * (a crate never mixes products and is never sent partly filled). So the month ships
 * ceil(consumption / capacity) crates — more units than consumed — and a visit may carry fewer
 * crates (the last one) or none.
 */
export function planVisits(
  products: readonly { productCode: string; unitsPerMonth: Dec; capacity: number }[],
  visits: number,
): { visit: number; crates: { productCode: string; crates: number }[]; total: number }[] {
  const plan = Array.from({ length: visits }, (_, i) => ({
    visit: i + 1,
    crates: [] as { productCode: string; crates: number }[],
    total: 0,
  }));
  for (const p of products) {
    let before = 0;
    for (let k = 1; k <= visits; k++) {
      const needed = p.unitsPerMonth.times(k).div(visits).ceil();
      const byNow = needed.div(p.capacity).ceil().toNumber();
      const n = byNow - before;
      before = byNow;
      if (n > 0) {
        plan[k - 1]!.crates.push({ productCode: p.productCode, crates: n });
        plan[k - 1]!.total += n;
      }
    }
  }
  return plan;
}

type Rate = Pick<TransportRate, 'code' | 'direction' | 'model' | 'palletUnit'>;
export interface PricedRate {
  rate: Rate;
  version: TransportRateVersion | null;
}
type DirStatus = TransportQuote['status'] | 'NO_RATE';

/**
 * Transport of the plan: each visit is ONE shipment quoted on its own; the visits' totals are
 * added (never a pallet tariff on the month's summed weight, never a rounded cost divided). Every
 * crate keeps its own weight in loading order (the plan's product order): full crates out (W1
 * gross of its product), the same crates back empty (the documented empty weight of its product's
 * crate) — planning assumption: all crates of a visit come back. Each pallet is weighed from its
 * own crates; a per-shipment surcharge counts once per visit. With `joint` (one price for the
 * whole trip agreed in writing) each visit is priced once and the return is 0 "in the trip".
 */
export function priceTransportPlan(input: {
  plan: ReturnType<typeof planVisits>;
  outbound: PricedRate | null;
  ret: PricedRate | null;
  joint: PricedRate | null;
  grossG: ReadonlyMap<string, string | null>;
  emptyG: ReadonlyMap<string, string | null>;
}): {
  outbound: { total: string | null; status: DirStatus; test: boolean };
  ret: { total: string | null; status: DirStatus | 'JOINT'; test: boolean };
  visits: { visit: number; crates: number; outbound: string | null; ret: string | null }[];
} {
  const visits = input.plan.filter((v) => v.total > 0);
  const weights = (v: (typeof visits)[number], m: ReadonlyMap<string, string | null>) =>
    v.crates.flatMap((c) => Array.from({ length: c.crates }, () => m.get(c.productCode) ?? null));
  const run = (p: PricedRate | null, full: boolean) => {
    if (!p)
      return {
        total: null,
        status: 'NO_RATE' as DirStatus,
        test: false,
        per: [] as (string | null)[],
      };
    let sum = D(0);
    let status: DirStatus = 'OK';
    const per: (string | null)[] = [];
    for (const v of visits) {
      const q = quoteTransport({
        rate: p.rate,
        version: p.version,
        crates: v.total,
        crateGrossG: null,
        confirmedChargeableKg: null,
        plannedCrateWeightsG: weights(v, full ? input.grossG : input.emptyG),
      });
      per.push(q.total);
      if (q.status !== 'OK' || q.total === null) status = status === 'OK' ? q.status : status;
      else sum = sum.plus(q.total);
    }
    return {
      total: status === 'OK' ? money(sum) : null,
      status,
      test: p.version?.source === 'TEST',
      per,
    };
  };
  if (input.joint) {
    const j = run(input.joint, true);
    return {
      outbound: { total: j.total, status: j.status, test: j.test },
      ret: { total: j.total === null ? null : '0.00', status: 'JOINT', test: j.test },
      visits: visits.map((v, i) => ({
        visit: v.visit,
        crates: v.total,
        outbound: j.per[i] ?? null,
        ret: null,
      })),
    };
  }
  const o = run(input.outbound, true);
  const r = run(input.ret, false);
  return {
    outbound: { total: o.total, status: o.status, test: o.test },
    ret: { total: r.total, status: r.status, test: r.test },
    visits: visits.map((v, i) => ({
      visit: v.visit,
      crates: v.total,
      outbound: o.per[i] ?? null,
      ret: r.per[i] ?? null,
    })),
  };
}

/** Litres in one unit of a product from its nominal quantity (ml or l only; else null). */
export function litresPerUnit(quantity: string, unit: string): Dec | null {
  if (unit === 'ml') return D(quantity).div(1000);
  if (unit === 'l') return D(quantity);
  return null;
}

// --- the whole offer -------------------------------------------------------------------------

/** A sourced figure: an exact amount and where it comes from (a rate code, a setting …). */
export interface Sourced {
  amount: string;
  source: string;
}

export interface OfferProduct {
  productCode: string;
  name: string;
  /** The catalogue does not know the product (nothing about it can be priced). */
  catalogMissing?: boolean;
  /** Consumption per month (a documented norm or a documented yearly estimate ÷ 12). */
  consumedPerMonth: Dec;
  consumptionSource: string;
  /** Units per full crate (the core's recipe / crate type); null = not available. */
  capacity: number | null;
  litresPerUnit: Dec | null;
  /** CZK per litre of the product's fill (FILL_LITRE). */
  fillRate: Sourced | null;
  /** CZK of components per filled unit (the recipe's BOM × component rates); null = not available. */
  componentsPerUnit: Sourced | null;
  /** Returned units per month by an approved return profile; null = no profile. */
  returnedPerMonth: Dec | null;
  /** W1: one full crate's gross and one empty crate's weight (g); null = not measured. */
  grossCrateG: string | null;
  emptyCrateG: string | null;
}

export interface OfferLine {
  key: string;
  group: 'UNIT_COST' | 'TRANSPORT' | 'COMMISSION';
  label: string;
  source: string;
  /** Per month in CZK; null = not available (see status). Only OK lines are counted. */
  amount: string | null;
  status: 'OK' | 'MISSING' | 'TEST_RATE' | 'MISSING_RATE' | 'MISSING_WEIGHT' | 'NO_BAND';
}

export interface OfferResult {
  quantities: {
    productCode: string;
    consumedPerMonth: string;
    cratesPerMonth: number | null;
    /** Units shipped in whole crates (crates × capacity) — what is filled and priced. */
    shippedPerMonth: string | null;
    source: string;
  }[];
  visits: { visit: number; crates: number; outbound: string | null; ret: string | null }[];
  lines: OfferLine[];
  directCostMonthCzk: string | null;
  price: Extract<PriceResult, { status: 'OK' }> | null;
  priceStatus: 'OK' | 'INCOMPLETE' | 'RATES_TOO_HIGH' | 'FX_MISSING';
  complete: boolean;
}

const statusOf = (s: string): OfferLine['status'] =>
  s === 'MISSING_RATE' || s === 'MISSING_WEIGHT' || s === 'NO_BAND' ? s : 'MISSING';

/**
 * The whole offer from its inputs (pure): consumption → plan of whole crates → shipped units;
 * fill, filling and components priced on SHIPPED units (what is filled), washing on the planned
 * RETURNS (an approved return profile, else missing), transport per visit and pallet, commission
 * from the final price. C counts only OK lines (a TEST rate is an estimate apart); the price
 * exists only when C, the commission, the target margin (and FX) are all known.
 */
export function computeOffer(input: {
  rooms: number;
  visits: number;
  currency: string;
  fx: FxRate | null;
  products: readonly OfferProduct[];
  /** CZK per filled unit (PROCESSING_PIECE FILLING). */
  fillingRate: Sourced | null;
  /** CZK per washed unit (PROCESSING_PIECE WASHING). */
  washingRate: Sourced | null;
  outbound: PricedRate | null;
  ret: PricedRate | null;
  joint: PricedRate | null;
  routeSource: { OUTBOUND: string; RETURN: string };
  commission: Sourced | null;
  targetMargin: Sourced | null;
}): OfferResult {
  const lines: OfferLine[] = [];
  const quantities: OfferResult['quantities'] = [];
  const planned = input.products.filter((p) => p.capacity !== null);
  const plan =
    planned.length === input.products.length && input.products.length > 0
      ? planVisits(
          planned.map((p) => ({
            productCode: p.productCode,
            unitsPerMonth: p.consumedPerMonth,
            capacity: p.capacity!,
          })),
          input.visits,
        )
      : null;
  for (const p of input.products) {
    const crates = plan
      ? plan.reduce(
          (s, v) => s + (v.crates.find((c) => c.productCode === p.productCode)?.crates ?? 0),
          0,
        )
      : null;
    const shipped = crates !== null && p.capacity !== null ? D(crates).times(p.capacity) : null;
    quantities.push({
      productCode: p.productCode,
      consumedPerMonth: p.consumedPerMonth.toDecimalPlaces(4).toFixed(),
      cratesPerMonth: crates,
      shippedPerMonth: shipped?.toFixed() ?? null,
      source: p.consumptionSource,
    });
    const per = (
      key: string,
      label: string,
      rate: Sourced | null,
      qty: Dec | null,
      why: string,
      noRate: OfferLine['status'] = 'MISSING_RATE',
    ) =>
      lines.push(
        rate && qty
          ? {
              key: `${key}:${p.productCode}`,
              group: 'UNIT_COST',
              label: `${label} – ${p.name}`,
              source: `${qty.toFixed()} × ${rate.source}`,
              amount: money(qty.times(rate.amount)),
              status: 'OK',
            }
          : {
              key: `${key}:${p.productCode}`,
              group: 'UNIT_COST',
              label: `${label} – ${p.name}`,
              source: why,
              amount: null,
              status: rate ? 'MISSING' : noRate,
            },
      );
    const noShipped = 'Odeslané kusy nejsou známé (chybí kapacita bedny).';
    per(
      'FILL',
      'Náplň',
      p.fillRate && p.litresPerUnit
        ? {
            amount: D(p.fillRate.amount).times(p.litresPerUnit).toFixed(),
            source: `${p.litresPerUnit.toFixed()} l × ${p.fillRate.source}`,
          }
        : null,
      shipped,
      p.catalogMissing
        ? 'Produkt není v katalogu.'
        : !p.litresPerUnit
          ? 'Jmenovité množství nelze převést na litry.'
          : !p.fillRate
            ? 'Chybí sazba náplně za litr.'
            : noShipped,
      p.catalogMissing || !p.litresPerUnit ? 'MISSING' : 'MISSING_RATE',
    );
    per(
      'FILLING',
      'Plnění',
      input.fillingRate,
      shipped,
      !input.fillingRate ? 'Chybí sazba plnění.' : noShipped,
    );
    per(
      'COMPONENTS',
      'Komponenty',
      p.componentsPerUnit,
      shipped,
      !p.componentsPerUnit ? 'Složení receptury (komponenty) není dostupné.' : noShipped,
      'MISSING',
    );
    per(
      'WASHING',
      'Mytí vratek',
      input.washingRate,
      p.returnedPerMonth,
      !input.washingRate
        ? 'Chybí sazba mytí.'
        : 'Chybí schválený profil vratek (mytí se počítá z vrácených kusů).',
    );
  }

  // Transport per visit and pallet.
  let visits: OfferResult['visits'] = [];
  const transport = plan
    ? priceTransportPlan({
        plan,
        outbound: input.outbound,
        ret: input.ret,
        joint: input.joint,
        grossG: new Map(input.products.map((p) => [p.productCode, p.grossCrateG])),
        emptyG: new Map(input.products.map((p) => [p.productCode, p.emptyCrateG])),
      })
    : null;
  if (transport) visits = transport.visits;
  for (const dir of ['OUTBOUND', 'RETURN'] as const) {
    const t = transport ? (dir === 'OUTBOUND' ? transport.outbound : transport.ret) : null;
    const label = dir === 'OUTBOUND' ? 'Doprava tam (plné bedny)' : 'Svoz zpět (prázdné bedny)';
    const src = `${input.routeSource[dir]}; ${input.visits} závozů měsíčně`;
    if (!t)
      lines.push({
        key: `TRANSPORT:${dir}`,
        group: 'TRANSPORT',
        label,
        source: `${src} – plán závozů čeká na kapacitu beden`,
        amount: null,
        status: 'MISSING',
      });
    else if (t.status === 'OK' && t.test)
      lines.push({
        key: `TRANSPORT:${dir}`,
        group: 'TRANSPORT',
        label,
        source: `${src} – TEST sazba, odhad ${t.total} Kč se nezapočítává`,
        amount: null,
        status: 'TEST_RATE',
      });
    else if (t.status === 'OK' || t.status === 'JOINT')
      lines.push({
        key: `TRANSPORT:${dir}`,
        group: 'TRANSPORT',
        label,
        source: t.status === 'JOINT' ? 'V ceně celé cesty (počítá se jednou u cesty tam).' : src,
        amount: t.total,
        status: t.total === null ? 'MISSING' : 'OK',
      });
    else
      lines.push({
        key: `TRANSPORT:${dir}`,
        group: 'TRANSPORT',
        label,
        source: t.status === 'NO_RATE' ? 'Bez trasy a sazby.' : src,
        amount: null,
        status: statusOf(t.status),
      });
  }

  const costLines = lines.filter((l) => l.group !== 'COMMISSION');
  const costComplete = costLines.length > 0 && costLines.every((l) => l.status === 'OK');
  const directCost = costComplete ? costLines.reduce((s, l) => s.plus(l.amount!), D(0)) : null;
  let price: OfferResult['price'] = null;
  let priceStatus: OfferResult['priceStatus'] = 'INCOMPLETE';
  if (directCost && input.commission && input.targetMargin) {
    const r = recommendedPrice({
      directCostMonthCzk: directCost.toFixed(),
      commissionPercent: input.commission.amount,
      targetMarginPercent: input.targetMargin.amount,
      rooms: input.rooms,
      currency: input.currency,
      fx: input.fx,
    });
    priceStatus = r.status;
    if (r.status === 'OK') price = r;
  }
  lines.push({
    key: 'COMMISSION',
    group: 'COMMISSION',
    label: 'Provize',
    source: input.commission
      ? `${input.commission.amount} % z výsledné ceny (${input.commission.source})`
      : 'Chybí sazba provize pro nabídky.',
    amount: price ? price.commissionMonthCzk : null,
    status: price ? 'OK' : 'MISSING',
  });
  return {
    quantities,
    visits,
    lines,
    directCostMonthCzk: directCost ? money(directCost) : null,
    price,
    priceStatus,
    complete: price !== null,
  };
}
