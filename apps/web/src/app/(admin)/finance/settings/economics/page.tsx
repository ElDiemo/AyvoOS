import {
  ECONOMIC_SETTING_GROUPS,
  economicSettingsOverviewSchema,
  type EconomicSettingRow,
  type EconomicSettingVersion,
} from '@ayvo/types';
import Link from 'next/link';
import { ProgramEditor, SettingForm } from '@/components/finance/economic-settings-form';
import { financeAmount, financeDate } from '@/components/finance/finance-format';
import { FinanceHeader } from '@/components/finance/finance-header';
import { Card } from '@/components/ui';
import { economicSettingsCs as t } from '@/i18n/cs/finance-economic-settings';
import { apiGet } from '@/lib/api';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const valueText = (row: EconomicSettingRow, v: EconomicSettingVersion) =>
  v.costRateSubject
    ? t.linkedTo(row.linkedRate?.subjectName ?? v.costRateSubject)
    : `${v.value!.replace('.', ',')} ${row.unit}`;

/**
 * Finance → Nastavení → Ekonomika (ADR 0052 rev. 3, P0b): finance:cost_rates_read to read,
 * finance:cost_rates_manage to record a new version (both ADMIN only, as the cost rates). Every
 * value says its unit, state, the day it applies from, who recorded it and from what source; one
 * not set says "Chybí" (never 0). The overhead is only linked here (Nákladové sazby owns it).
 */
export default async function EconomicSettingsPage() {
  const me = await requirePermission('finance:cost_rates_read');
  const manage = hasPermission(me, 'finance:cost_rates_manage');
  const o = await apiGet('admin/finance/economic-settings', economicSettingsOverviewSchema);
  return (
    <>
      <FinanceHeader active="settings" view="economics" title={t.title} subtitle={t.subtitle} />
      <p
        className={`text-sm ${o.missing > 0 ? 'text-amber-900' : 'text-stone-600'}`}
        data-testid="economics-missing"
      >
        {/* Only what is not filled in: whether an offer is complete decides its own computation
            (an EUR offer needs no SEK rate). */}
        {t.missing(o.missing)}{' '}
        {(() => {
          const first = o.rows.find((r) => r.status === 'MISSING');
          return first ? (
            <a className="underline" href={`#setting-${first.key}`}>
              {first.label}
            </a>
          ) : null;
        })()}
      </p>
      {!manage && <p className="text-sm text-stone-600">{t.readOnly}</p>}
      <p className="text-sm text-stone-600" data-testid="economics-overhead">
        {t.overhead(financeAmount(o.centralOverhead.amount, 'CZK'), o.centralOverhead.items)}{' '}
        <Link className="underline" href={o.centralOverhead.href}>
          {t.overheadLink}
        </Link>
      </p>

      <Card title={t.programs} testId="economics-programs">
        <ul className="divide-y divide-stone-100 text-sm">
          {o.programs.length === 0 && <li className="py-2 text-stone-600">{t.programsNone}</li>}
          {o.programs.map((p) => {
            const v = p.current ?? p.upcoming!;
            return (
              <li
                key={p.code}
                className="flex flex-col gap-1 py-2"
                data-testid={`program-${p.code}`}
              >
                <span className="font-medium">
                  {v.program.label} ({p.code}) · {t.recipeCount(v.program.recipes.length)} ·{' '}
                  {t.positionCount(v.program.products.length)}
                </span>
                <span className="text-xs text-stone-600">
                  {t.from} {financeDate(v.effectiveFrom)} · {t.by} {v.recordedByName} · {t.source}:{' '}
                  {v.source}
                  {v.note ? ` · ${v.note}` : ''}
                </span>
                <ul className="text-xs text-stone-600">
                  {v.program.recipes.map((r) => (
                    <li key={r.ref}>
                      {r.ref} {r.label}:{' '}
                      {r.price
                        ? `${r.price.amount.replace('.', ',')} ${r.price.currency} / ${r.price.perLitres} l (${t.statuses[r.price.status]})`
                        : r.catalogProductCode
                          ? `${t.priceLink} ${r.catalogProductCode} (${t.costRates})`
                          : t.notSet}
                    </li>
                  ))}
                </ul>
                {p.upcoming && p.current && (
                  <span className="text-xs text-stone-600">
                    {t.upcoming(financeDate(p.upcoming.effectiveFrom), p.upcoming.program.label)}
                  </span>
                )}
                {manage && (
                  <ProgramEditor
                    row={p}
                    products={o.products}
                    today={o.day}
                    label={t.programVersion}
                  />
                )}
              </li>
            );
          })}
        </ul>
        {manage && (
          <ProgramEditor row={null} products={o.products} today={o.day} label={t.programNew} />
        )}
      </Card>

      {ECONOMIC_SETTING_GROUPS.map((g) => (
        <Card key={g} title={t.groups[g]!} testId={`economics-${g}`}>
          <ul className="divide-y divide-stone-100 text-sm">
            {o.rows
              .filter((r) => r.group === g)
              .map((r) => (
                <li
                  key={r.key}
                  id={`setting-${r.key}`}
                  className="flex scroll-mt-20 flex-col gap-1 py-2"
                  data-testid={`setting-${r.key}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">{r.label}</span>
                    <span
                      className={r.status === 'MISSING' ? 'font-medium text-amber-900' : ''}
                      data-testid={`setting-${r.key}-value`}
                    >
                      {r.current ? valueText(r, r.current) : t.notSet}
                      {r.current?.costRateSubject &&
                        ` = ${r.linkedRate?.amount ? `${r.linkedRate.amount.replace('.', ',')} ${r.unit}` : t.linkedMissing}`}
                    </span>
                  </div>
                  {r.current && (
                    <span className="text-xs text-stone-600">
                      {t.statuses[r.current.status]} · {t.from}{' '}
                      {financeDate(r.current.effectiveFrom)} · {t.by} {r.current.recordedByName} ·{' '}
                      {t.source}: {r.current.source}
                      {r.current.note ? ` · ${r.current.note}` : ''}
                      {r.linkedRate && (
                        <>
                          {' · '}
                          <Link className="underline" href={r.linkedRate.href}>
                            {t.costRates}
                          </Link>
                        </>
                      )}
                    </span>
                  )}
                  {r.upcoming && (
                    <span
                      className="text-xs text-stone-600"
                      data-testid={`setting-${r.key}-upcoming`}
                    >
                      {t.upcoming(financeDate(r.upcoming.effectiveFrom), valueText(r, r.upcoming))}
                    </span>
                  )}
                  {r.history.length > 1 && (
                    <details className="text-xs text-stone-600">
                      <summary className="cursor-pointer">{t.history}</summary>
                      <ul className="mt-1">
                        {r.history.map((h) => (
                          <li key={h.id}>
                            rev. {h.revision}: {valueText(r, h)} · {t.statuses[h.status]} · {t.from}{' '}
                            {financeDate(h.effectiveFrom)} · {h.recordedByName} · {h.source}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {manage && <SettingForm row={r} components={o.components} today={o.day} />}
                </li>
              ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
