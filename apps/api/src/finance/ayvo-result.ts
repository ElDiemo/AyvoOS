import type {
  FinanceOperatingQuantities,
  FinanceResult,
  FinanceResultLine,
  FinanceTransportDetail,
} from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { rateOn } from './cost-rates.service.js';

type Rate = Prisma.CostRateVersionGetPayload<object>;
const D = (v: string | number) => new Prisma.Decimal(v);

const STEP_LABEL = { FILLING: 'Plnění', WASHING: 'Mytí', LABELLING: 'Etiketování' } as const;

export interface ResultInput {
  month: string;
  asOf: Date;
  /** Finance invoices of the month that are not cancelled: their currency, net total and kind. */
  invoices: { currency: string; amount: string; kind: string }[];
  quantities: FinanceOperatingQuantities;
  rates: readonly Rate[];
  /**
   * The priced transport (ADR 0051, `priceTransport`), or null when the core gave no transport
   * movements (an older core): then one NOT_AVAILABLE line — never read as "no transport".
   */
  transport?: { lines: FinanceResultLine[]; details: FinanceTransportDetail[] } | null;
}

/**
 * Finance → Výsledek AYVO for one month (pure; unit tested). Revenue = the month's regular
 * invoices in CZK (INVOICED; TEST invoices apart and never in a result; another currency apart,
 * never converted). Direct costs = each measured
 * quantity × the rate in force on its own day as known at `asOf` (CALCULATED) — one missing day
 * makes the whole line MISSING_RATE (amount null, never 0). Overhead = the named items in force on
 * the 1st of the month, once for AYVO. Transport: per direction by its route (ADR 0051), or
 * NOT_AVAILABLE without the core's movements. `complete` only
 * when every line has an amount.
 */
export function computeResult(input: ResultInput): FinanceResult {
  const byKey = new Map<string, Rate[]>();
  for (const r of input.rates) {
    const k = `${r.kind}|${r.subjectKey}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const rate = (kind: string, key: string, day: string) =>
    rateOn(byKey.get(`${kind}|${key}`) ?? [], day, input.asOf);

  const lines: FinanceResultLine[] = [];

  // Revenue: regular invoices only. TEST invoices are a separate line, never in any result; an
  // invoice in another currency is listed apart, never converted (review of #246).
  const regular = new Map<string, Prisma.Decimal>();
  let testRevenue = D(0);
  for (const i of input.invoices) {
    if (i.kind === 'TEST') {
      if (i.currency === 'CZK') testRevenue = testRevenue.plus(i.amount);
      continue;
    }
    regular.set(i.currency, (regular.get(i.currency) ?? D(0)).plus(i.amount));
  }
  const revenue = regular.get('CZK') ?? D(0);
  lines.push({
    group: 'REVENUE',
    origin: 'INVOICED',
    kind: 'INVOICES',
    key: 'CZK',
    label: 'Fakturovaný výnos bez DPH',
    quantity: null,
    unit: null,
    amount: revenue.toFixed(2),
    status: 'OK',
  });
  const hasTestInvoices = input.invoices.some((i) => i.kind === 'TEST');
  if (hasTestInvoices)
    lines.push({
      group: 'TEST_REVENUE',
      origin: 'INVOICED',
      kind: 'INVOICES',
      key: 'TEST',
      label: 'TESTOVACÍ faktury (CZK) – nezapočítávají se do výnosu ani výsledku',
      quantity: null,
      unit: null,
      amount: testRevenue.toFixed(2),
      status: 'OK',
    });

  // Direct costs: per subject, priced day by day.
  const direct = <T extends { day: string }>(
    entries: readonly T[],
    keyOf: (e: T) => string,
    labelOf: (e: T) => string,
    qtyOf: (e: T) => string,
    rateKind: string,
    lineKind: FinanceResultLine['kind'],
    unitOf: (e: T) => string,
  ) => {
    const groups = new Map<string, T[]>();
    for (const e of entries) groups.set(keyOf(e), [...(groups.get(keyOf(e)) ?? []), e]);
    for (const [key, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      let qty = D(0);
      let amount: Prisma.Decimal | null = D(0);
      for (const e of list) {
        qty = qty.plus(qtyOf(e));
        const r = rate(rateKind, key, e.day);
        amount = r && amount ? amount.plus(D(qtyOf(e)).times(r.amount)) : null;
      }
      lines.push({
        group: 'DIRECT',
        origin: 'CALCULATED',
        kind: lineKind,
        key,
        label: labelOf(list[0]!),
        quantity: qty.toFixed(),
        unit: unitOf(list[0]!),
        amount: amount ? amount.toDecimalPlaces(2).toFixed(2) : null,
        status: amount ? 'OK' : 'MISSING_RATE',
      });
    }
  };
  const q = input.quantities;
  direct(
    q.fill,
    (e) => e.productCode,
    (e) => `Náplň – ${e.productName}`,
    (e) => e.litres,
    'FILL_LITRE',
    'FILL',
    () => 'l',
  );
  direct(
    q.components,
    (e) => e.itemCode,
    (e) => e.itemName,
    (e) => e.quantity,
    'COMPONENT_PIECE',
    'COMPONENT',
    (e) => e.unit,
  );
  direct(
    q.processing,
    (e) => e.step,
    (e) => STEP_LABEL[e.step],
    (e) => String(e.count),
    'PROCESSING_PIECE',
    'PROCESSING',
    () => 'ks',
  );
  if (input.transport) lines.push(...input.transport.lines);
  else
    lines.push({
      group: 'DIRECT',
      origin: 'CALCULATED',
      kind: 'TRANSPORT',
      key: 'TRANSPORT',
      label: 'Doprava tam a svoz zpět – pohyby dopravy nejsou k dispozici',
      quantity: null,
      unit: null,
      amount: null,
      status: 'NOT_AVAILABLE',
    });

  // Overhead: the named items in force on the 1st of the month, once for AYVO.
  const first = `${input.month}-01`;
  const items = [
    ...new Set(input.rates.filter((r) => r.kind === 'OVERHEAD_MONTH').map((r) => r.subjectKey)),
  ].sort();
  for (const key of items) {
    const r = rate('OVERHEAD_MONTH', key, first);
    if (!r || r.amount.isZero()) continue; // not started yet, or ended (an explicit 0)
    lines.push({
      group: 'OVERHEAD',
      origin: 'CALCULATED',
      kind: 'OVERHEAD_ITEM',
      key,
      label: r.subjectName,
      quantity: null,
      unit: null,
      amount: r.amount.toDecimalPlaces(2).toFixed(2),
      status: 'OK',
    });
  }

  const sum = (g: FinanceResultLine['group']) =>
    lines
      .filter((l) => l.group === g && l.amount !== null)
      .reduce((s, l) => s.plus(l.amount!), D(0));
  const directAvailable = sum('DIRECT');
  const overhead = sum('OVERHEAD');
  // A margin only from complete figures: any direct line without an amount (a missing rate, no
  // transport rate yet) leaves contribution, operating result and % unknown — never a partial
  // margin presented as the result (review of #246).
  const directComplete = lines.filter((l) => l.group === 'DIRECT').every((l) => l.amount !== null);
  const complete = lines.every((l) => l.amount !== null);
  const m = margins(revenue, directAvailable, overhead);
  const contribution = directComplete ? m.contribution : null;
  const operating = complete ? m.operating : null;
  return {
    month: input.month,
    asOf: input.asOf.toISOString(),
    complete,
    hasTestInvoices,
    lines,
    otherCurrencies: [...regular]
      .filter(([c]) => c !== 'CZK')
      .map(([currency, amount]) => ({ currency, amount: amount.toFixed(2) })),
    transport: input.transport?.details ?? [],
    totals: {
      revenue: revenue.toFixed(2),
      testRevenue: testRevenue.toFixed(2),
      direct: directComplete ? directAvailable.toFixed(2) : null,
      directAvailable: directAvailable.toFixed(2),
      contribution: contribution?.toFixed(2) ?? null,
      overhead: overhead.toFixed(2),
      operatingResult: operating?.toFixed(2) ?? null,
      operatingPercent: operating ? m.percent : null,
    },
  };
}

/** The margins of complete figures (exact; % with 2 decimals, none without revenue). */
export function margins(revenue: Prisma.Decimal, direct: Prisma.Decimal, overhead: Prisma.Decimal) {
  const contribution = revenue.minus(direct);
  const operating = contribution.minus(overhead);
  return {
    contribution,
    operating,
    percent: revenue.isZero() ? null : operating.div(revenue).times(100).toFixed(2),
  };
}
