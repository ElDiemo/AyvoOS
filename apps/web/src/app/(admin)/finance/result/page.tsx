import { financeResultSchema, type FinanceResult, type FinanceResultLine } from '@ayvo/types';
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

/**
 * Finance → Výsledek AYVO (ADR 0050 §5): one month, read only. finance:cost_rates_read (ADMIN).
 * Revenue (invoiced), direct costs (rate × measured quantity), contribution, overhead once for the
 * company, operating result and %. A missing amount is shown as missing, never as 0.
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
  return (
    <>
      <FinanceHeader active="result" title={t.title} subtitle={t.subtitle} />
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
      <div className="flex flex-col gap-1 text-sm" data-testid="result-flags">
        {r.hasTestInvoices && <p className="text-amber-900">{t.testApart}</p>}
        <p className={r.complete ? 'text-stone-600' : 'font-medium text-amber-900'}>
          {r.complete ? t.complete : t.incomplete}
        </p>
        <p className="text-stone-500">{t.plan}</p>
      </div>
      <Totals r={r} />
      {(['REVENUE', 'TEST_REVENUE', 'DIRECT', 'OVERHEAD'] as const)
        .filter((g) => g !== 'TEST_REVENUE' || r.hasTestInvoices)
        .map((g) => (
          <Card key={g} title={t.groups[g]} testId={`result-${g}`}>
            <Lines lines={r.lines.filter((l) => l.group === g)} />
            {g === 'REVENUE' && r.otherCurrencies.length > 0 && (
              <p className="mt-2 text-xs text-stone-600">
                {t.otherCurrencies}{' '}
                {r.otherCurrencies.map((c) => financeAmount(c.amount, c.currency)).join(', ')}
              </p>
            )}
          </Card>
        ))}
    </>
  );
}

function Totals({ r }: { r: FinanceResult }) {
  const k = t.totals;
  // An unknown figure (null) is never shown as a number: "Neúplné" — with the partial sum of the
  // amounts that are known, labelled as partial (review of #246).
  const rows: [string, string | null, string | null][] = [
    [k.revenue, czk(r.totals.revenue), null],
    [k.direct, czk(r.totals.direct), t.partial(czk(r.totals.directAvailable)!)],
    [k.contribution, czk(r.totals.contribution), null],
    [k.overhead, czk(r.totals.overhead), null],
    [k.operatingResult, czk(r.totals.operatingResult), null],
    [
      k.operatingPercent,
      r.totals.operatingPercent === null
        ? null
        : `${r.totals.operatingPercent.replace('.', ',')} %`,
      null,
    ],
  ];
  return (
    <dl
      className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6"
      data-testid="result-totals"
    >
      {rows.map(([label, value, partial]) => (
        <div
          key={label}
          className="rounded-xl border border-stone-200 bg-white p-3"
          data-testid="result-total"
          data-unknown={value === null ? 'true' : undefined}
        >
          <dt className="text-xs font-medium text-stone-600">{label}</dt>
          {value !== null ? (
            <dd className="text-lg font-semibold text-stone-900 tabular-nums">{value}</dd>
          ) : (
            <>
              <dd className="text-sm font-semibold text-amber-900">{t.unknown}</dd>
              {partial && <dd className="text-xs text-stone-600">{partial}</dd>}
            </>
          )}
        </div>
      ))}
    </dl>
  );
}

function Lines({ lines }: { lines: FinanceResultLine[] }) {
  if (lines.length === 0) return <p className="text-sm text-stone-500">{t.none}</p>;
  return (
    <ul className="divide-y divide-stone-100 text-sm">
      {lines.map((l) => (
        <li
          key={`${l.kind}-${l.key}`}
          className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
          data-testid="result-line"
          data-key={l.key}
        >
          <span className="min-w-0">
            <span className="font-medium text-stone-900">{l.label}</span>{' '}
            <span className="text-xs text-stone-500">
              {l.quantity !== null && `${l.quantity.replace('.', ',')} ${l.unit} · `}
              {t.origin[l.origin]}
            </span>
          </span>
          {l.amount !== null ? (
            <span className="tabular-nums font-medium">{czk(l.amount)}</span>
          ) : (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
              {t.status[l.status]}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
