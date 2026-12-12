import { COST_RATE_KINDS, costRatesOverviewSchema, type CostRateRow } from '@ayvo/types';
import { CostRateForm, NewOverheadForm } from '@/components/finance/cost-rate-form';
import { financeAmount, financeDate } from '@/components/finance/finance-format';
import { FinanceHeader } from '@/components/finance/finance-header';
import { Card } from '@/components/ui';
import { costRatesCs as t } from '@/i18n/cs/finance-cost-rates';
import { apiGet } from '@/lib/api';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * Finance → Nastavení → Nákladové sazby (ADR 0050): finance:cost_rates_read to read,
 * finance:cost_rates_manage to record a new version (both ADMIN only). Every active product and
 * component of the catalogue is listed; one without a rate in force says "Chybí cena".
 */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export default async function CostRatesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; rate?: string }>;
}) {
  const me = await requirePermission('finance:cost_rates_read');
  // A link from Výsledek AYVO ("Doplnit") names the month and the rate it is missing for; only
  // that row gets the hint — an ordinary visit (no query) has none.
  const params = await searchParams;
  const context =
    params.month && MONTH.test(params.month) && params.rate
      ? { month: params.month, rate: params.rate }
      : null;
  const manage = hasPermission(me, 'finance:cost_rates_manage');
  const o = await apiGet('admin/finance/cost-rates', costRatesOverviewSchema);
  return (
    <>
      <FinanceHeader active="settings" view="costRates" title={t.title} subtitle={t.subtitle} />
      <p
        className={`text-sm ${o.missing > 0 ? 'text-amber-900' : 'text-stone-600'}`}
        data-testid="cost-rates-missing"
      >
        {t.missing(o.missing)}
      </p>
      {COST_RATE_KINDS.map((kind) => {
        const rows = o.rows.filter((r) => r.kind === kind);
        if (rows.length === 0 && kind !== 'OVERHEAD_MONTH') return null;
        return (
          <Card key={kind} title={t.groups[kind]} testId={`cost-rates-${kind}`}>
            {kind === 'OVERHEAD_MONTH' && (
              <div className="mb-3 flex flex-col gap-1">
                <p className="text-sm font-medium text-stone-900" data-testid="overhead-total">
                  {rows.length === 0
                    ? t.overheadNone
                    : t.overheadTotal(financeAmount(o.overhead.amount, 'CZK'), o.overhead.items)}
                </p>
                <p className="text-xs text-stone-500">
                  {t.overhead} {t.overheadEnd}
                </p>
              </div>
            )}
            <ul className="divide-y divide-stone-100 text-sm">
              {rows.map((r) => (
                <RateRow
                  key={r.subjectKey}
                  r={r}
                  day={o.day}
                  manage={manage}
                  coverMonth={
                    context && context.rate === `${r.kind}:${r.subjectKey}` ? context.month : null
                  }
                />
              ))}
            </ul>
            {kind === 'OVERHEAD_MONTH' && manage && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer font-medium text-emerald-900">
                  {t.newOverhead}
                </summary>
                <div className="mt-2">
                  <NewOverheadForm today={o.day} />
                </div>
              </details>
            )}
          </Card>
        );
      })}
    </>
  );
}

function RateRow({
  r,
  day,
  manage,
  coverMonth,
}: {
  r: CostRateRow;
  day: string;
  manage: boolean;
  /** The month a rate is missing for (from Výsledek AYVO), or null. */
  coverMonth: string | null;
}) {
  const chip =
    r.status === 'MISSING'
      ? 'bg-amber-100 text-amber-900'
      : r.status === 'PRICED'
        ? 'bg-emerald-50 text-emerald-900'
        : 'bg-stone-100 text-stone-600';
  return (
    <li
      // An anchor for direct links from Výsledek AYVO ("Doplnit": the exact rate to enter).
      id={`rate-${r.kind}-${r.subjectKey}`}
      className="flex scroll-mt-24 flex-col gap-1 py-3 target:rounded-md target:bg-amber-50 target:px-2"
      data-testid="cost-rate-row"
      data-subject={r.subjectKey}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="font-medium text-stone-900">
          {r.subjectName} <span className="text-xs font-normal text-stone-500">{r.subjectKey}</span>
        </span>
        <span className="flex flex-wrap items-baseline gap-2">
          {r.current && (
            <span className="tabular-nums font-medium">
              {financeAmount(r.current.amount, 'CZK')} {t.unit[r.unit]}{' '}
              <span className="text-xs font-normal text-stone-500">
                {t.from(financeDate(r.current.effectiveFrom))}
              </span>
            </span>
          )}
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${chip}`}>
            {t.status[r.status]}
          </span>
        </span>
      </div>
      {r.upcoming && (
        <p className="text-xs text-stone-600">
          {t.upcoming(
            financeAmount(r.upcoming.amount, 'CZK'),
            financeDate(r.upcoming.effectiveFrom),
          )}
        </p>
      )}
      {r.history.length > 0 && (
        <details className="text-xs text-stone-600">
          <summary className="cursor-pointer">{t.history(r.history.length)}</summary>
          <ul className="mt-1 space-y-0.5">
            {r.history.map((v) => (
              <li key={v.id}>
                {financeAmount(v.amount, 'CZK')} · {t.from(financeDate(v.effectiveFrom))} ·{' '}
                {v.reason} · {v.recordedByName} · r{v.revision}
              </li>
            ))}
          </ul>
        </details>
      )}
      {manage && r.status !== 'INACTIVE' && (
        <details className="text-sm" open={coverMonth !== null}>
          <summary className="cursor-pointer font-medium text-emerald-900">{t.newRate}</summary>
          <div className="mt-2">
            <CostRateForm row={r} today={day} coverMonth={coverMonth} />
          </div>
        </details>
      )}
    </li>
  );
}
