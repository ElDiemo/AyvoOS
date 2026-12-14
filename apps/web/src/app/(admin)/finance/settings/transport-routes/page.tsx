import {
  financeContractHotelSchema,
  isoDateSchema,
  transportRateSchema,
  transportRouteEffectiveSchema,
  transportRouteSchema,
  type FinanceContractHotel,
  type TransportRate,
  type TransportRoute,
  type TransportRouteEffective,
} from '@ayvo/types';
import type { ReactNode } from 'react';
import { z } from 'zod';
import { financeDate } from '@/components/finance/finance-format';
import { FinanceHeader } from '@/components/finance/finance-header';
import {
  NewHotelExceptionForm,
  NewRouteVersionForm,
  NewZoneRouteForm,
} from '@/components/finance/transport-route-form';
import { Card, Notice } from '@/components/ui';
import { transportRoutesCs as t } from '@/i18n/cs/finance-transport-routes';
import { apiGet, apiGetResult } from '@/lib/api';
import { rateLabel } from '@/lib/transport-route-options';
import { hasPermission, requirePermission } from '@/lib/session';

export const dynamic = 'force-dynamic';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const Test = () => (
  <span className="rounded border border-stone-900 px-1 text-xs font-semibold text-stone-900">
    {t.test}
  </span>
);

/**
 * Finance → Nastavení → Dopravní trasy (ADR 0051): finance:cost_rates_read to read,
 * finance:cost_rates_manage to record (ADMIN). "Co platí pro hotel" shows, per direction, whether
 * the hotel's exception or the zone default prices its transport on a day — the very choice of
 * Výsledek AYVO (the API's `effective`). Then the zone defaults and the hotel exceptions: compact
 * rows, each opening its history and a new version. Finance owns the routes; history is kept.
 */
export default async function TransportRoutesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requirePermission('finance:cost_rates_read');
  const manage = hasPermission(me, 'finance:cost_rates_manage');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
  const params = await searchParams;
  const [routes, rates, hotels] = await Promise.all([
    apiGet('admin/finance/transport-routes', z.array(transportRouteSchema)),
    apiGet('admin/finance/transport-rates', z.array(transportRateSchema)),
    apiGet('admin/finance/billing/hotels', z.array(financeContractHotelSchema)),
  ]);
  const hotelById = new Map(hotels.map((h) => [h.id, h]));
  // The choice from the URL is checked, never trusted: a real calendar day (2026-02-31 is not
  // one — no silent roll into March) and a hotel of the list just read. Anything else is said
  // next to the form; the routes below stay available.
  const askedHotel = first(params.hotel);
  const askedDay = first(params.day);
  const dayValid = askedDay === '' || isoDateSchema.safeParse(askedDay).success;
  const day = dayValid && askedDay !== '' ? askedDay : today;
  const hotelKnown = askedHotel === '' || hotelById.has(askedHotel);
  const hotelId = hotelKnown ? askedHotel : '';
  const looked =
    hotelId && dayValid
      ? await apiGetResult(
          'admin/finance/transport-routes/effective',
          transportRouteEffectiveSchema,
          {
            hotelId,
            day,
          },
        )
      : null;
  const effective = looked?.ok ? looked.data : null;
  const choiceError = !dayValid
    ? t.effective.invalidDay(askedDay)
    : !hotelKnown || (looked && !looked.ok && looked.status === 404)
      ? t.effective.unknownHotel
      : looked && !looked.ok
        ? t.effective.unavailable
        : null;
  const rateByCode = new Map(rates.map((r) => [r.code, r]));
  const zones = routes.filter((r) => r.scope === 'ZONE');
  const exceptions = routes.filter((r) => r.scope === 'HOTEL');
  return (
    <>
      <FinanceHeader
        active="settings"
        view="transportRoutes"
        title={t.title}
        subtitle={t.subtitle}
      />
      <div className="flex flex-col gap-4">
        <Card title={t.effective.title} testId="route-effective">
          <p className="mb-2 text-xs text-stone-600">{t.effective.hint}</p>
          <form method="get" className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 grow basis-64 flex-col gap-1 text-xs font-medium text-stone-700">
              {t.effective.hotel}
              <select
                name="hotel"
                defaultValue={hotelId}
                className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm"
              >
                <option value="">{t.effective.choose}</option>
                {hotels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.code} · {h.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-stone-700">
              {t.effective.day}
              <input
                type="date"
                name="day"
                defaultValue={day}
                className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm"
              />
            </label>
            <button
              type="submit"
              className="rounded-md bg-stone-900 px-3 py-1.5 text-sm font-semibold text-white"
            >
              {t.effective.show}
            </button>
          </form>
          {choiceError && (
            <div className="mt-3" data-testid="route-effective-error">
              <Notice tone="warning">{choiceError}</Notice>
            </div>
          )}
          {effective && <Effective e={effective} rates={rateByCode} />}
        </Card>

        <RouteList
          title={t.zones.title}
          none={t.zones.none}
          routes={zones}
          rates={rates}
          rateByCode={rateByCode}
          hotelById={hotelById}
          manage={manage}
          today={today}
          testId="route-zones"
        >
          {manage && (
            <details className="border-t border-stone-100 px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold text-stone-900">
                {t.zones.add}
              </summary>
              <div className="mt-3">
                <NewZoneRouteForm rates={rates} today={today} />
              </div>
            </details>
          )}
        </RouteList>

        <RouteList
          title={t.hotels.title}
          none={t.hotels.none}
          routes={exceptions}
          rates={rates}
          rateByCode={rateByCode}
          hotelById={hotelById}
          manage={manage}
          today={today}
          testId="route-hotels"
        >
          <p className="border-t border-stone-100 px-3 py-2 text-xs text-stone-600">
            {t.hotels.noCancel}
          </p>
          {manage && (
            <details className="border-t border-stone-100 px-3 py-2">
              <summary className="cursor-pointer text-sm font-semibold text-stone-900">
                {t.hotels.add}
              </summary>
              <div className="mt-3">
                <NewHotelExceptionForm rates={rates} hotels={hotels} today={today} />
              </div>
            </details>
          )}
        </RouteList>
      </div>
    </>
  );
}

/** Per direction: the exception or the default that applies, or why nothing prices it. */
function Effective({
  e,
  rates,
}: {
  e: TransportRouteEffective;
  rates: Map<string, TransportRate>;
}) {
  return (
    <div className="mt-3 flex flex-col gap-2 text-sm" data-testid="route-effective-result">
      <p className="text-xs text-stone-600">
        {e.hotelCode} · {e.hotelName} ·{' '}
        {t.effective.address(e.siteCode, `${e.countryCode} ${e.postalCode}`)} · {financeDate(e.day)}
      </p>
      <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
        {e.directions.map((d) => (
          <li
            key={d.direction}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2"
            data-testid="route-effective-direction"
            data-direction={d.direction}
            data-source={d.source ?? ''}
            data-status={d.status}
          >
            <span className="w-16 shrink-0 font-semibold text-stone-900">
              {t.direction[d.direction]}
            </span>
            {d.status === 'OK' && d.rate ? (
              <span className="min-w-0 text-stone-900">
                <span className="font-semibold">{t.source[d.source!]}</span> {d.routeCode} →{' '}
                {rates.get(d.rate.code) ? rateLabel(rates.get(d.rate.code)!, false) : d.rate.code}{' '}
                {d.rate.test && <Test />}
                {!d.rate.rateInForce && (
                  <span className="ml-1 font-medium text-amber-900">
                    · {t.effective.rateMissing}
                  </span>
                )}
              </span>
            ) : (
              <span className="font-medium text-amber-900">
                {t.effective.status[d.status]}
                {d.candidates.length > 0 && ` · ${t.effective.candidates(d.candidates.join(', '))}`}
                {d.status === 'RATE_ELSEWHERE' && d.rate && ` · ${d.routeCode} → ${d.rate.code}`}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RouteList({
  title,
  none,
  routes,
  rates,
  rateByCode,
  hotelById,
  manage,
  today,
  testId,
  children,
}: {
  title: string;
  none: string;
  routes: TransportRoute[];
  rates: TransportRate[];
  rateByCode: Map<string, TransportRate>;
  hotelById: Map<string, FinanceContractHotel>;
  manage: boolean;
  today: string;
  testId: string;
  children?: ReactNode;
}) {
  return (
    <section
      className="overflow-hidden rounded-lg border border-stone-200 bg-white"
      data-testid={testId}
    >
      <h2 className="flex items-baseline justify-between border-b border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-900">
        {title}
        <span className="text-xs font-normal text-stone-600">{routes.length}</span>
      </h2>
      {routes.length === 0 ? (
        <p className="px-3 py-2 text-sm text-stone-600">{none}</p>
      ) : (
        <ul className="divide-y divide-stone-100">
          {routes.map((r) => (
            <li key={r.code}>
              <RouteRow
                r={r}
                rates={rates}
                rateByCode={rateByCode}
                hotel={r.hotelId ? (hotelById.get(r.hotelId) ?? null) : null}
                manage={manage}
                today={today}
              />
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

function RouteRow({
  r,
  rates,
  rateByCode,
  hotel,
  manage,
  today,
}: {
  r: TransportRoute;
  rates: TransportRate[];
  rateByCode: Map<string, TransportRate>;
  hotel: FinanceContractHotel | null;
  manage: boolean;
  today: string;
}) {
  const rate = r.current ? rateByCode.get(r.current.rateCode) : undefined;
  // The nearest version from a later day (future validity), shown on the row.
  const planned = r.history
    .filter((h) => h.effectiveFrom > today)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
  return (
    <details className="group" data-testid="route-row" data-code={r.code}>
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-stone-900 [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden="true"
          className="text-stone-500 transition-transform group-open:rotate-90"
        >
          ›
        </span>
        <span className="font-semibold text-stone-900">{t.direction[r.direction]}</span>
        <span className="text-stone-700">
          {r.scope === 'ZONE'
            ? `${r.siteCode} → ${t.zone(r.countryCode, r.postalFrom, r.postalTo)}`
            : `${r.hotelCode}${hotel ? ` · ${hotel.name}` : ''}`}
        </span>
        <span className="min-w-0 text-stone-900">
          {r.current ? (
            <>
              → {rate ? rateLabel(rate, false) : r.current.rateCode}{' '}
              {rate?.current?.source === 'TEST' && <Test />}{' '}
              <span className="text-xs text-stone-600">
                {t.from(financeDate(r.current.effectiveFrom))}
              </span>
            </>
          ) : (
            <span className="font-medium text-amber-900">{t.noVersion}</span>
          )}
        </span>
        {planned && (
          <span className="text-xs font-medium text-stone-900" data-testid="route-planned">
            {t.planned(financeDate(planned.effectiveFrom), planned.rateCode)}
          </span>
        )}
        <span className="text-xs text-stone-500">{r.code}</span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-stone-100 bg-stone-50/60 py-3 pr-3 pl-8 text-sm">
        <ul className="text-xs text-stone-600" aria-label={t.history(r.history.length)}>
          {r.history.map((h) => (
            <li key={h.id}>
              r{h.revision} · {t.from(financeDate(h.effectiveFrom))} · {h.rateCode} · {h.reason} ·{' '}
              {h.recordedByName}
            </li>
          ))}
        </ul>
        {manage && (
          <details>
            <summary className="cursor-pointer font-semibold text-stone-900">
              {t.newVersion}
            </summary>
            <div className="mt-2">
              <NewRouteVersionForm route={r} rates={rates} hotel={hotel} today={today} />
            </div>
          </details>
        )}
      </div>
    </details>
  );
}
