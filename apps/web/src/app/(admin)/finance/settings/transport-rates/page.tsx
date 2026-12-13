import {
  TRANSPORT_CARRIERS,
  TRANSPORT_DIRECTIONS,
  transportRateSchema,
  type TransportRate,
  type TransportRateVersion,
} from '@ayvo/types';
import Link from 'next/link';
import type { ReactNode } from 'react';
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
import { COUNTRY_OPTIONS } from '@/lib/country-options';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const kg = (v: string) => v.replace('.', ',');
const PATH = '/finance/settings/transport-rates';
const control = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900';
const COUNTRY_ORDER = new Map(COUNTRY_OPTIONS.map((c, i) => [c.code, i]));
const countryName = (code: string) => COUNTRY_OPTIONS.find((c) => c.code === code)?.label ?? code;
/**
 * Columns of a row once the country section itself is ≥ 56rem wide (a container query — not the
 * window: the sidebar takes part of it). The minimum of the columns (~50rem with gaps and padding)
 * fits that width; narrower, a row is a stack of short lines.
 */
const COLUMNS =
  '@4xl:grid @4xl:grid-cols-[minmax(10rem,2fr)_4.5rem_minmax(9rem,1.5fr)_minmax(7rem,1fr)_6.5rem_minmax(7.5rem,auto)] @4xl:items-baseline @4xl:gap-x-3';

interface Filter {
  country: string;
  carrier: string;
  direction: string;
  site: string;
  q: string;
}

type Params = Record<string, string | string[] | undefined>;
/** A repeated parameter (?q=a&q=b) counts once: its first value, the same for every field. */
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Only values the list can contain; anything else means "all" (never an error). */
function readFilter(p: Params, sites: string[]): Filter {
  const one = (v: string, allowed: readonly string[]) => (allowed.includes(v) ? v : '');
  const country = first(p.country);
  return {
    country: /^[A-Z]{2}$/.test(country) ? country : '',
    carrier: one(first(p.carrier), TRANSPORT_CARRIERS),
    direction: one(first(p.direction), TRANSPORT_DIRECTIONS),
    site: one(first(p.site), sites),
    q: first(p.q).trim().slice(0, 80),
  };
}

function matches(r: TransportRate, f: Filter) {
  const q = f.q.toLocaleLowerCase('cs');
  return (
    (!f.country || r.countryCode === f.country) &&
    (!f.carrier || r.carrier === f.carrier) &&
    (!f.direction || r.direction === f.direction) &&
    (!f.site || r.siteCode === f.site) &&
    (!q ||
      r.service.toLocaleLowerCase('cs').includes(q) ||
      r.code.toLocaleLowerCase('cs').includes(q))
  );
}

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5): finance:cost_rates_read (ADMIN). A compact
 * list grouped by country — one row per line (carrier and service, direction, site → zone, price,
 * validity, TEST / no rate today), filtered in the URL (country, carrier, direction, site, search;
 * all countries by default). A row opens its bands, dimensions, surcharges, history and the new
 * version form. `?open=<code>` opens and scrolls to one line (the link after "Přidat").
 * Display only: the same DTO, no new API or calculation.
 */
export default async function TransportRatesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const me = await requirePermission('finance:cost_rates_read');
  const manage = hasPermission(me, 'finance:cost_rates_manage');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
  const params = await searchParams;
  const rates = await apiGet('admin/finance/transport-rates', z.array(transportRateSchema));
  const sites = [...new Set(rates.map((r) => r.siteCode))].sort();
  const countries = [...new Set(rates.map((r) => r.countryCode))].sort(
    (a, b) => (COUNTRY_ORDER.get(a) ?? 999) - (COUNTRY_ORDER.get(b) ?? 999),
  );
  const f = readFilter(params, sites);
  const open = first(params.open);
  const shown = rates.filter((r) => matches(r, f));
  const groups = countries
    .map((c) => ({
      country: c,
      rates: shown
        .filter((r) => r.countryCode === c)
        .sort(
          (a, b) =>
            a.carrier.localeCompare(b.carrier) ||
            a.service.localeCompare(b.service, 'cs') ||
            a.direction.localeCompare(b.direction) ||
            a.code.localeCompare(b.code),
        ),
    }))
    .filter((g) => g.rates.length > 0);
  const filtered = Object.values(f).some(Boolean);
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
            <summary className="cursor-pointer text-sm font-semibold text-stone-900">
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
        <div className="mt-4 flex flex-col gap-4">
          <form
            method="get"
            action={PATH}
            role="search"
            aria-label={t.list.filter}
            className="flex flex-wrap items-end gap-2"
            data-testid="transport-rate-filter"
          >
            <Select name="country" label={t.list.country} value={f.country}>
              <option value="">{t.list.allCountries}</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </Select>
            <Select name="carrier" label={t.list.carrier} value={f.carrier}>
              <option value="">{t.list.allCarriers}</option>
              {TRANSPORT_CARRIERS.filter((c) => rates.some((r) => r.carrier === c)).map((c) => (
                <option key={c} value={c}>
                  {carrierName(c)}
                </option>
              ))}
            </Select>
            <Select name="direction" label={t.list.direction} value={f.direction}>
              <option value="">{t.list.allDirections}</option>
              {TRANSPORT_DIRECTIONS.map((d) => (
                <option key={d} value={d}>
                  {t.directionShort[d]}
                </option>
              ))}
            </Select>
            {sites.length > 1 && (
              <Select name="site" label={t.list.site} value={f.site}>
                <option value="">{t.list.allSites}</option>
                {sites.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            )}
            <label className="flex min-w-0 grow basis-48 flex-col gap-1 text-xs font-medium text-stone-700 sm:grow-0">
              {t.list.search}
              <input type="search" name="q" defaultValue={f.q} maxLength={80} className={control} />
            </label>
            <button
              type="submit"
              className="rounded-md bg-stone-900 px-3 py-1.5 text-sm font-semibold text-white"
            >
              {t.list.apply}
            </button>
            {filtered && (
              <Link href={PATH} className="px-1 py-1.5 text-sm text-stone-700 underline">
                {t.list.clear}
              </Link>
            )}
          </form>
          <p className="text-xs text-stone-600" data-testid="transport-rate-shown">
            {t.list.shown(shown.length, rates.length)}
          </p>
          {groups.length === 0 ? (
            <p className="text-sm text-stone-600">{t.list.noMatch}</p>
          ) : (
            groups.map((g) => (
              <section
                key={g.country}
                aria-labelledby={`country-${g.country}`}
                className="@container overflow-hidden rounded-lg border border-stone-200 bg-white"
                data-testid="transport-country"
                data-country={g.country}
              >
                <h2
                  id={`country-${g.country}`}
                  className="flex items-baseline justify-between gap-2 border-b border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-900"
                >
                  <span>{countryName(g.country)}</span>
                  <span className="text-xs font-normal text-stone-600">
                    {t.list.count(g.rates.length)}
                  </span>
                </h2>
                <div
                  aria-hidden="true"
                  className={`hidden border-b border-stone-100 py-1 pr-3 pl-8 text-xs text-stone-500 ${COLUMNS}`}
                >
                  <span>{t.list.head.service}</span>
                  <span>{t.list.head.direction}</span>
                  <span>{t.list.head.zone}</span>
                  <span>{t.list.head.price}</span>
                  <span>{t.list.head.valid}</span>
                  <span>{t.list.head.state}</span>
                </div>
                <ul className="divide-y divide-stone-100">
                  {g.rates.map((r) => (
                    <li key={r.code}>
                      <RateRow r={r} manage={manage} today={today} open={open === r.code} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </>
  );
}

function carrierName(c: TransportRate['carrier']) {
  return c === 'OTHER' ? t.form.other : c === 'GEIS' ? 'Geis' : c;
}

function Select({
  name,
  label,
  value,
  children,
}: {
  name: string;
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-stone-700">
      {label}
      <select name={name} defaultValue={value} className={control}>
        {children}
      </select>
    </label>
  );
}

/** The price in one phrase: the crate price, or how many pallet bands the version has. */
function priceSummary(r: TransportRate) {
  const v = r.current;
  if (!v) return '—';
  if (r.model === 'PER_CRATE')
    return v.cratePrice === null ? '—' : financeAmount(v.cratePrice, 'CZK');
  return t.list.bandCount(v.bands.length);
}

/** One line of the tariff: a compact summary row; opening it shows everything else. */
function RateRow({
  r,
  manage,
  today,
  open,
}: {
  r: TransportRate;
  manage: boolean;
  today: string;
  open: boolean;
}) {
  const v = r.current;
  return (
    <details
      id={`rate-${r.code}`}
      className="group scroll-mt-4"
      data-testid="transport-rate"
      data-code={r.code}
      open={open || undefined}
    >
      <summary
        className={`flex cursor-pointer list-none flex-col gap-0.5 px-3 py-2 text-sm hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stone-900 [&::-webkit-details-marker]:hidden ${COLUMNS}`}
        data-testid="transport-rate-row"
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span
            aria-hidden="true"
            className="w-3 shrink-0 text-stone-500 transition-transform group-open:rotate-90"
          >
            ›
          </span>
          <span className="min-w-0 break-words">
            <span className="font-semibold text-stone-900">
              {carrierName(r.carrier)} · {r.service}
            </span>{' '}
            <span className="text-xs whitespace-nowrap text-stone-500">{r.code}</span>
          </span>
        </span>
        <span className="pl-5 text-stone-700 @4xl:pl-0">{t.directionShort[r.direction]}</span>
        <span className="pl-5 break-words text-stone-700 @4xl:pl-0">
          {r.siteCode} → {t.zone(r.countryCode, r.postalFrom, r.postalTo)}
        </span>
        <span
          className="pl-5 text-stone-900 tabular-nums @4xl:pl-0"
          data-testid="transport-rate-price"
        >
          {priceSummary(r)}
        </span>
        <span className="pl-5 text-xs text-stone-600 @4xl:pl-0">
          {v ? t.list.since(financeDate(v.effectiveFrom)) : '—'}
        </span>
        <span className="pl-5 @4xl:pl-0" data-testid="transport-rate-state">
          {!v ? (
            <span className="rounded border border-amber-700 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
              {t.list.noRate}
            </span>
          ) : v.source === 'TEST' ? (
            <span className="rounded border border-stone-900 px-1.5 py-0.5 text-xs font-semibold text-stone-900">
              {t.list.test}
            </span>
          ) : (
            <span className="text-xs text-stone-600">{t.source[v.source]}</span>
          )}
        </span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-stone-100 bg-stone-50/60 py-3 pr-3 pl-8 text-sm">
        <p className="text-stone-600">
          {r.code} · {t.direction[r.direction]} · {t.model[r.model]}
          {r.palletUnit ? ` (${t.palletUnit[r.palletUnit]})` : ''}
        </p>
        {v ? (
          <Version v={v} model={r.model} />
        ) : (
          <p className="font-medium text-amber-900" data-testid="transport-rate-missing">
            {t.missing}
          </p>
        )}
        {r.history.length > 0 && (
          <details className="text-xs text-stone-600">
            <summary className="cursor-pointer">{t.history(r.history.length)}</summary>
            <ul className="mt-1 space-y-0.5">
              {r.history.map((h) => (
                <li key={h.id}>
                  r{h.revision} · {t.from(financeDate(h.effectiveFrom))} · {t.source[h.source]} ·{' '}
                  {h.reason} · {h.recordedByName}
                </li>
              ))}
            </ul>
          </details>
        )}
        {manage && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold text-stone-900">
              {t.newVersion}
            </summary>
            <div className="mt-2">
              <NewTransportVersionForm rate={r} today={today} />
            </div>
          </details>
        )}
      </div>
    </details>
  );
}

function Version({ v, model }: { v: TransportRateVersion; model: TransportRate['model'] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-stone-500">
        {t.from(financeDate(v.effectiveFrom))} ·{' '}
        <span className={v.source === 'TEST' ? 'font-semibold text-stone-900' : ''}>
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
