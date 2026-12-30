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
