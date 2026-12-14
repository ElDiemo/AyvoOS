import {
  financeResultSchema,
  type FinanceResult,
  type FinanceResultLine,
  type FinanceTransportDetail,
} from '@ayvo/types';
import Link from 'next/link';
import { financeAmount } from '@/components/finance/finance-format';
import { FinanceHeader } from '@/components/finance/finance-header';
import { Card } from '@/components/ui';
import { resultCs as t } from '@/i18n/cs/finance-result';
import { apiGet } from '@/lib/api';
import { requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const pragueMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);
const czk = (v: string | null) => (v === null ? null : financeAmount(v, 'CZK'));
/** The cost rate a missing line needs (the anchor on Nákladové sazby), or none (no such page). */
const RATE_KIND: Partial<Record<FinanceResultLine['kind'], string>> = {
  FILL: 'FILL_LITRE',
  COMPONENT: 'COMPONENT_PIECE',
  PROCESSING: 'PROCESSING_PIECE',
};
/** Exact 2-decimal strings (the API's totals) added as integer hundredths — never a float. */
const plus = (a: string, b: string) => {
  const h = (v: string) => BigInt(v.replace('.', ''));
  const sum = h(a) + h(b);
  const neg = sum < 0n;
  const s = (neg ? -sum : sum).toString().padStart(3, '0');
  return `${neg ? '-' : ''}${s.slice(0, -2)}.${s.slice(-2)}`;
};

/**
 * Finance → Výsledek AYVO (ADR 0050 §5), read only, finance:cost_rates_read (ADMIN). The same
 * figures as before, laid out for a decision: the month, three main figures (revenue, costs,
 * operating result with %), one completeness line, one short "Doplnit" group linking to the exact
 * missing rate, then the breakdown; TEST invoices under the breakdown. An unknown figure is never
 * shown as a number — a partial sum is labelled as such.
 */
export default async function ResultPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  await requirePermission('finance:cost_rates_read');
  const params = await searchParams;
  const month = params.month && MONTH.test(params.month) ? params.month : pragueMonth();
  const r = await apiGet(`admin/finance/result?month=${month}`, financeResultSchema);
  const missing = r.lines.filter((l) => l.amount === null);
  return (
    <>
      <FinanceHeader active="result" title={t.title} subtitle={t.subtitle} />
      <div className="flex flex-col gap-4">
        <form method="get" className="flex flex-wrap items-end gap-2" data-testid="result-filter">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-stone-600">{t.month}</span>
            <input
              type="month"
              name="month"
              defaultValue={month}
              className="rounded-md border border-stone-300 bg-white px-2 py-1.5"
            />
          </label>
          <button
            type="submit"
            className="rounded-md bg-emerald-900 px-3 py-1.5 text-sm font-semibold text-white"
          >
            {t.show}
          </button>
        </form>
        <MainFigures r={r} />
        <p
          className={`text-sm font-medium ${r.complete ? 'text-emerald-900' : 'text-amber-900'}`}
          data-testid="result-status"
        >
          {r.complete ? t.status.complete : t.status.incomplete(missing.length)}
        </p>
        {missing.length > 0 && <FillIn lines={missing} month={month} />}
        <Card title={t.breakdown} testId="result-breakdown">
          {(['REVENUE', 'DIRECT', 'OVERHEAD'] as const).map((g) => {
            const lines = r.lines.filter((l) => l.group === g);
            if (lines.length === 0) return null;
            return (
              <section key={g} className="mb-4 last:mb-0" data-testid={`result-${g}`}>
                <h3 className="mb-1 text-xs font-semibold tracking-wide text-stone-500 uppercase">
                  {t.groups[g]}
                </h3>
                <Lines lines={lines} />
                {g === 'REVENUE' && r.otherCurrencies.length > 0 && (
                  <p className="mt-1 text-xs text-stone-600">
                    {t.otherCurrencies}{' '}
                    {r.otherCurrencies.map((c) => financeAmount(c.amount, c.currency)).join(', ')}
                  </p>
                )}
              </section>
            );
          })}
        </Card>
        {r.transport.length > 0 && <TransportDetails details={r.transport} />}
        {r.hasTestInvoices && (
          <section
            className="rounded-lg border border-dashed border-amber-300 bg-amber-50/60 p-4 text-sm"
            data-testid="result-TEST_REVENUE"
          >
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-amber-950">{t.test.title}</span>
              <span className="font-medium tabular-nums">{czk(r.totals.testRevenue)}</span>
            </p>
            <p className="text-xs text-amber-900">{t.test.note}</p>
          </section>
        )}
      </div>
    </>
  );
}

/** Revenue, costs (direct + overhead) and the operating result with its % — three, not six. */
function MainFigures({ r }: { r: FinanceResult }) {
  const tot = r.totals;
  const costs = tot.direct === null ? null : plus(tot.direct, tot.overhead);
  const costsPartial = plus(tot.directAvailable, tot.overhead);
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="result-totals">
      <Figure label={t.main.revenue} value={czk(tot.revenue)} testId="result-revenue" />
      <Figure
        label={t.main.costs}
        hint={t.costsHint}
        value={czk(costs)}
        partial={costs === null ? t.partial(czk(costsPartial)!) : null}
        testId="result-costs"
      />
      <Figure
        label={t.main.result}
        value={czk(tot.operatingResult)}
        extra={tot.operatingPercent === null ? null : t.percent(tot.operatingPercent)}
        partial={tot.operatingResult === null ? t.resultUnknown : null}
        testId="result-operating"
        strong
      />
    </dl>
  );
}

function Figure({
  label,
  hint,
  value,
  extra = null,
  partial = null,
  testId,
  strong = false,
}: {
  label: string;
  hint?: string;
  value: string | null;
  extra?: string | null;
  partial?: string | null;
  testId: string;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex flex-col gap-1 rounded-lg border p-4 ${strong ? 'border-emerald-200 bg-emerald-50/50' : 'border-stone-200 bg-white'}`}
      data-testid={testId}
      data-unknown={value === null ? 'true' : undefined}
    >
      <dt className="text-xs font-medium text-stone-600">
        {label}
        {hint && <span className="font-normal text-stone-500"> · {hint}</span>}
      </dt>
      {value !== null ? (
        <dd className="text-2xl font-semibold text-stone-900 tabular-nums">{value}</dd>
      ) : (
        <dd className="text-lg font-semibold text-amber-900">{t.unknown}</dd>
      )}
      {extra && <dd className="text-sm text-stone-700">{extra}</dd>}
      {partial && <dd className="text-xs text-stone-600">{partial}</dd>}
    </div>
  );
}

/** One short list of what is missing: a link to the exact rate, or a plain note (no such page). */
function FillIn({ lines, month }: { lines: FinanceResultLine[]; month: string }) {
  return (
    <section
      className="rounded-lg border border-amber-200 bg-white p-4"
      aria-labelledby="result-fill-title"
      data-testid="result-fill"
    >
      <h2 id="result-fill-title" className="mb-2 text-sm font-semibold text-stone-900">
        {t.fill.title}
      </h2>
      <ul className="flex flex-col gap-1 text-sm">
        {lines.map((l) => {
          const kind = RATE_KIND[l.kind];
          return (
            <li key={`${l.kind}-${l.key}`} data-testid="result-fill-item" data-key={l.key}>
              {kind ? (
                <Link
                  // The month travels as context: the rate's row explains what "Platí od" must cover.
                  href={`/finance/settings/cost-rates?month=${month}&rate=${encodeURIComponent(`${kind}:${l.key}`)}#rate-${kind}-${l.key}`}
                  className="font-medium text-emerald-900 underline-offset-2 hover:underline"
                >
                  {t.fill.rate(l.label)}
                </Link>
              ) : l.kind === 'TRANSPORT' && l.key !== 'TRANSPORT' ? (
                <a
                  href="#result-transport"
                  className="font-medium text-emerald-900 underline-offset-2 hover:underline"
                >
                  {t.fill.transportLine(l.label)}
                </a>
              ) : (
                <span className="text-stone-700">{t.fill.transport}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Lines({ lines }: { lines: FinanceResultLine[] }) {
  return (
    <ul className="divide-y divide-stone-100 text-sm">
      {lines.map((l) => (
        <li
          key={`${l.kind}-${l.key}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5"
          data-testid="result-line"
          data-key={l.key}
        >
          <span className="min-w-0">
            <span className="text-stone-900">{l.label}</span>{' '}
            <span className="text-xs text-stone-500">
              {l.quantity !== null && `${l.quantity.replace('.', ',')} ${l.unit} · `}
              {l.status === 'NOT_AVAILABLE' ? null : t.origin[l.origin]}
            </span>
          </span>
          {l.amount !== null ? (
            <span className="tabular-nums">{czk(l.amount)}</span>
          ) : (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {t.lineStatus[l.status]}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * How each transport movement was priced (ADR 0051): the route (hotel exception or zone default),
 * the rate and its TEST flag, or why it stays unpriced. Open while anything is unpriced.
 */
function TransportDetails({ details }: { details: FinanceTransportDetail[] }) {
  const unpriced = details.filter((d) => d.amount === null).length;
  const sorted = [...details].sort(
    (a, b) => Number(a.amount !== null) - Number(b.amount !== null) || a.day.localeCompare(b.day),
  );
  return (
    <section
      id="result-transport"
      className="scroll-mt-4 rounded-lg border border-stone-200 bg-white p-4 text-sm"
      data-testid="result-transport"
    >
      <details open={unpriced > 0 || undefined}>
        <summary className="cursor-pointer font-semibold text-stone-900">
          {t.transport.title}{' '}
          <span className="font-normal text-stone-600">
            · {t.transport.summary(details.length, unpriced)}
          </span>
        </summary>
        <ul className="mt-2 divide-y divide-stone-100">
          {sorted.map((d) => (
            <li
              key={`${d.direction}-${d.ref}-${d.hotelCode}`}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1.5"
              data-testid="result-transport-item"
              data-ref={d.ref}
            >
              <span className="min-w-0">
                <span className="text-stone-900">
                  {t.transport.direction[d.direction]} · {d.ref} · {d.hotelCode}
                </span>{' '}
                <span className="text-xs text-stone-500">
                  {d.day} · {d.siteCode} → {d.zone} · {t.transport.crates(d.crates)}
                  {d.routeSource && ` · ${t.transport.source[d.routeSource]} ${d.routeCode ?? ''}`}
                  {d.rateCode && ` · ${d.rateCode}`}
                </span>
                {d.test && (
                  <span className="ml-1 rounded border border-stone-900 px-1 text-xs font-semibold">
                    {t.transport.test}
                  </span>
                )}
              </span>
              {d.amount !== null ? (
                <span className="tabular-nums">{czk(d.amount)}</span>
              ) : (
                <span className="flex flex-wrap items-baseline gap-2">
                  {d.estimate !== null && (
                    // An estimate is never counted: shown apart, in muted text.
                    <span className="text-xs text-stone-500 tabular-nums">
                      {t.transport.estimate(czk(d.estimate)!)}
                    </span>
                  )}
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                    {t.transport.status[d.status]}
                  </span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
