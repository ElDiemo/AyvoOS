import type { TransportQuote, TransportRate, TransportRateVersion } from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { quoteTransport } from './transport-quote.js';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): the pure parts of the offer calculation (unit
 * tested on synthetic data). Exact decimals throughout; a missing input is reported, never 0.
 */
const D = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);
const money = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);

/** An exchange rate as set in Finance: how many CZK one unit of `currency` costs on `day`. */
export interface FxRate {
  currency: string;
  czkPerUnit: string;
  day: string;
  source: string;
}

export type PriceResult =
  | { status: 'OK'; revenueMonth: string; perRoomMonth: string; revenueMonthCzk: string }
  | { status: 'RATES_TOO_HIGH' }
  | { status: 'FX_MISSING' };

/**
 * The recommended monthly price from the complete monthly direct cost C (CZK, transport included,
 * before commission) with the commission and the target contribution margin, both % of revenue:
 * revenue = C / (1 − commission − margin). A sum of rates ≥ 100 % is refused. Another currency is
 * converted by the set rate only (CZK ÷ CZK per unit), never 1:1. The price per room is rounded
 * once (half up, 2 decimals — the rounding is an open question for the owner) and the hotel's
 * month is that price × rooms, so the two figures always agree.
 */
export function recommendedPrice(input: {
  directCostMonthCzk: string;
  commissionPercent: string;
  targetMarginPercent: string;
  rooms: number;
  currency: string;
  fx: FxRate | null;
}): PriceResult {
  const share = D(input.commissionPercent).plus(input.targetMarginPercent).div(100);
  if (share.greaterThanOrEqualTo(1)) return { status: 'RATES_TOO_HIGH' };
  const revenueCzk = D(input.directCostMonthCzk).div(D(1).minus(share));
  let revenue = revenueCzk;
  if (input.currency !== 'CZK') {
    if (!input.fx || input.fx.currency !== input.currency || D(input.fx.czkPerUnit).isZero())
      return { status: 'FX_MISSING' };
    revenue = revenueCzk.div(input.fx.czkPerUnit);
  }
  const perRoom = revenue.div(input.rooms).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return {
    status: 'OK',
    perRoomMonth: perRoom.toFixed(2),
    revenueMonth: perRoom.times(input.rooms).toFixed(2),
    revenueMonthCzk: money(revenueCzk),
  };
}

/** Units per month of a product: a yearly estimate ÷ 12 (exact; the norm path does not exist yet). */
export const monthlyUnits = (unitsPerYear: number) => D(unitsPerYear).div(12);

/**
 * The delivery plan of one month: by the end of visit k (of n) the hotel has received at least
 * k/n of each product's monthly units, always in WHOLE crates of the product's capacity (a crate
 * never mixes products and is never sent partly filled). So the crates of the month are
 * ceil(units / capacity) and a visit may carry fewer (the last one) or none.
 */
export function planVisits(
  products: readonly { productCode: string; unitsPerMonth: Prisma.Decimal; capacity: number }[],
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

/**
 * Transport of the plan: each visit is quoted on its own (its crates; pallets from the tariff's
 * capacity), the visits' totals are added — never a pallet tariff applied to the month's summed
 * weight, never a rounded cost divided. Delivery carries full crates (W1 gross per product); the
 * return carries the same crates EMPTY (an explicit planning weight). With `joint` (one price for
 * the whole trip agreed in writing) each visit is priced once and the return is 0 "in the trip".
 */
export function priceTransportPlan(input: {
  plan: ReturnType<typeof planVisits>;
  outbound: PricedRate | null;
  ret: PricedRate | null;
  joint: PricedRate | null;
  grossG: ReadonlyMap<string, string | null>;
  emptyCrateG: string | null;
}): {
  outbound: { total: string | null; status: TransportQuote['status'] | 'NO_RATE'; test: boolean };
  ret: {
    total: string | null;
    status: TransportQuote['status'] | 'NO_RATE' | 'JOINT';
    test: boolean;
  };
  visits: { visit: number; crates: number; outbound: string | null; ret: string | null }[];
} {
  const visits = input.plan.filter((v) => v.total > 0);
  const avgGross = (v: (typeof visits)[number]) => {
    let g = D(0);
    for (const c of v.crates) {
      const one = input.grossG.get(c.productCode) ?? null;
      if (one === null) return null;
      g = g.plus(D(one).times(c.crates));
    }
    return g.div(v.total).toFixed();
  };
  const run = (p: PricedRate | null, dir: 'OUTBOUND' | 'RETURN') => {
    if (!p)
      return { total: null, status: 'NO_RATE' as const, test: false, per: [] as (string | null)[] };
    let sum = D(0);
    let status: TransportQuote['status'] = 'OK';
    const per: (string | null)[] = [];
    for (const v of visits) {
      const q = quoteTransport({
        rate: p.rate,
        version: p.version,
        crates: v.total,
        crateGrossG: dir === 'OUTBOUND' ? avgGross(v) : null,
        confirmedChargeableKg: null,
        plannedReturnCrateG: dir === 'RETURN' ? input.emptyCrateG : null,
      });
      per.push(q.total);
      if (q.status !== 'OK' || q.total === null) status = status === 'OK' ? q.status : status;
      else sum = sum.plus(q.total);
    }
    const test = p.version?.source === 'TEST';
    return { total: status === 'OK' ? money(sum) : null, status, test, per };
  };
  if (input.joint) {
    const j = run(input.joint, 'OUTBOUND');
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
  const o = run(input.outbound, 'OUTBOUND');
  const r = run(input.ret, 'RETURN');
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
export function litresPerUnit(quantity: string, unit: string): Prisma.Decimal | null {
  if (unit === 'ml') return D(quantity).div(1000);
  if (unit === 'l') return D(quantity);
  return null;
}
