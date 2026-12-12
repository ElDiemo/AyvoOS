import { transportRateSchema, type TransportRate, type TransportRateVersion } from '@ayvo/types';
import { z } from 'zod';
import { financeAmount, financeDate } from '@/components/finance/finance-format';
import { FinanceHeader } from '@/components/finance/finance-header';
import {
  NewTransportRateForm,
  NewTransportVersionForm,
} from '@/components/finance/transport-rate-form';
import { Card } from '@/components/ui';
import { transportRatesCs as t } from '@/i18n/cs/finance-transport-rates';
import { apiGet } from '@/lib/api';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const kg = (v: string) => v.replace('.', ',');

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5), read only in this cut:
 * finance:cost_rates_read (ADMIN). Every line with the version in force today, its bands,
 * surcharges and history; a line without a version in force says "Chybí sazba".
 */
export default async function TransportRatesPage() {
  const me = await requirePermission('finance:cost_rates_read');
  const manage = hasPermission(me, 'finance:cost_rates_manage');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
  const rates = await apiGet('admin/finance/transport-rates', z.array(transportRateSchema));
  return (
    <>
      <FinanceHeader
        active="settings"
        view="transportRates"
        title={t.title}
        subtitle={t.subtitle}
      />
      <p className="text-xs text-stone-500">
        {t.weightNote} {t.returnNote} {t.stackingNote}
      </p>
      {manage && (
        <Card testId="transport-rate-create">
          <details>
            <summary className="cursor-pointer text-sm font-medium text-emerald-900">
              {t.newRate}
            </summary>
            <div className="mt-3">
              <NewTransportRateForm today={today} />
            </div>
          </details>
        </Card>
      )}
      {rates.length === 0 ? (
        <p className="text-sm text-stone-500">{t.none}</p>
      ) : (
        rates.map((r) => <RateCard key={r.code} r={r} manage={manage} today={today} />)
      )}
    </>
  );
}

function RateCard({ r, manage, today }: { r: TransportRate; manage: boolean; today: string }) {
  return (
    <Card
      title={`${r.carrier} · ${r.service} · ${t.direction[r.direction]}`}
      testId="transport-rate"
    >
      <div className="flex flex-col gap-2 text-sm" data-code={r.code}>
        <p className="text-stone-600">
          {r.code} · {r.siteCode} → {t.zone(r.countryCode, r.postalFrom, r.postalTo)} ·{' '}
          {t.model[r.model]}
          {r.palletUnit ? ` (${t.palletUnit[r.palletUnit]})` : ''}
        </p>
        {r.current ? (
          <Version v={r.current} model={r.model} />
        ) : (
          <p className="font-medium text-amber-900" data-testid="transport-rate-missing">
            {t.missing}
          </p>
        )}
        {manage && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-emerald-900">
              {t.newVersion}
            </summary>
            <div className="mt-2">
              <NewTransportVersionForm rate={r} today={today} />
            </div>
          </details>
        )}
        {r.history.length > 0 && (
          <details className="text-xs text-stone-600">
            <summary className="cursor-pointer">{t.history(r.history.length)}</summary>
            <ul className="mt-1 space-y-0.5">
              {r.history.map((v) => (
                <li key={v.id}>
                  r{v.revision} · {t.from(financeDate(v.effectiveFrom))} · {t.source[v.source]} ·{' '}
                  {v.reason} · {v.recordedByName}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Card>
  );
}

function Version({ v, model }: { v: TransportRateVersion; model: TransportRate['model'] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-stone-500">
        {t.from(financeDate(v.effectiveFrom))} ·{' '}
        <span className={v.source === 'TEST' ? 'font-semibold text-amber-900' : ''}>
          {t.source[v.source]}
        </span>
      </p>
      {model === 'PER_CRATE' && v.cratePrice !== null && (
        <p className="font-medium tabular-nums">
          {t.cratePrice}: {financeAmount(v.cratePrice, 'CZK')}
        </p>
      )}
      {model === 'PALLET_BAND' && (
        <>
          <p className="text-stone-700">
            {v.cratesPerPallet !== null && t.perPallet(v.cratesPerPallet)}
            {v.palletTareKg !== null && ` · ${t.tare(kg(v.palletTareKg))}`}
            {v.palletLengthMm && v.palletWidthMm && v.palletHeightMm
              ? ` · ${t.dims(v.palletLengthMm, v.palletWidthMm, v.palletHeightMm)}`
              : ''}
            {v.stackable !== null && ` · ${t.stackable(v.stackable)}`}
          </p>
          <p className="text-stone-700">
            {t.rules}:{' '}
            {[
              v.volumetricKgPerM3 && t.volumetric(kg(v.volumetricKgPerM3)),
              v.minChargeableKg && t.min(kg(v.minChargeableKg)),
              v.chargeableStepKg && t.step(kg(v.chargeableStepKg)),
              v.chargeableRuleScope && t.ruleScope[v.chargeableRuleScope],
            ]
              .filter(Boolean)
              .join(' · ') || '—'}
          </p>
          <ul className="text-stone-700" aria-label={t.bands}>
            {v.bands.map((b) => (
              <li key={b.fromKg} className="tabular-nums">
                {t.band(kg(b.fromKg), kg(b.toKg))}: {financeAmount(b.price, 'CZK')}
              </li>
            ))}
          </ul>
        </>
      )}
      {v.surcharges.length > 0 && (
        <p className="text-stone-700">
          {t.surcharges}:{' '}
          {v.surcharges
            .map(
              (s) =>
                `${s.label} ${kg(s.value)}${s.kind === 'PERCENT' ? ' %' : ' CZK'} (${t.surchargeKind[s.kind]})`,
            )
            .join(', ')}
        </p>
      )}
    </div>
  );
}
