'use client';

import {
  transportRouteSchema,
  type FinanceContractHotel,
  type TransportRate,
  type TransportRoute,
} from '@ayvo/types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { buttonClass } from '@/components/ui';
import { transportRoutesCs as t } from '@/i18n/cs/finance-transport-routes';
import { apiSend, ClientApiError } from '@/lib/client-api';
import { COUNTRY_OPTIONS } from '@/lib/country-options';
import {
  rateLabel,
  ratesForHotel,
  ratesForZone,
  type NoRateReason,
} from '@/lib/transport-route-options';

const field = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
const countryName = (c: string) => COUNTRY_OPTIONS.find((o) => o.code === c)?.label ?? c;

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const fresh = () => {
    requestId.current = crypto.randomUUID();
    setSaved(null);
  };
  async function save(path: string, body: Record<string, unknown>, done: () => void) {
    setBusy(true);
    setError(null);
    try {
      const route = await apiSend('POST', path, transportRouteSchema, {
        requestId: requestId.current,
        ...body,
      });
      fresh();
      done();
      setSaved(route.code);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.code && t.form.errors[err.code]
          ? t.form.errors[err.code]!
          : err instanceof ClientApiError && err.status === 400
            ? t.form.errors.VALIDATION_FAILED!
            : err instanceof Error
              ? err.message
              : String(err),
      );
      if (err instanceof ClientApiError && err.code === 'CONCURRENT_CHANGE') router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, saved, save, fresh };
}

function reasonText(r: NoRateReason, direction: string) {
  return r.kind === 'DIRECTION'
    ? t.form.noRate.DIRECTION(t.direction[direction]!)
    : t.form.noRate[r.kind];
}

/** The rate select of a form, or — when no rate fits — why, with a way to the rates. */
function RateSelect({
  id,
  options,
  reason,
  direction,
  value,
  onChange,
}: {
  id: string;
  options: TransportRate[];
  reason: NoRateReason | null;
  direction: string;
  value: string;
  onChange: (v: string) => void;
}) {
  if (reason)
    return (
      <p className="text-sm text-amber-900" role="status" data-testid="route-no-rate">
        {reasonText(reason, direction)}{' '}
        <Link href="/finance/settings/transport-rates" className="font-medium underline">
          {t.form.ratesLink}
        </Link>
      </p>
    );
  return (
    <label className={`${label} sm:col-span-3`} htmlFor={id}>
      {t.form.rate}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={field}>
        <option value="">{t.form.chooseRate}</option>
        {options.map((r) => (
          <option key={r.code} value={r.code}>
            {rateLabel(r)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Common({
  id,
  v,
  set,
}: {
  id: string;
  v: { effectiveFrom: string; reason: string };
  set: (k: 'effectiveFrom' | 'reason', value: string) => void;
}) {
  return (
    <>
      <label className={label} htmlFor={`${id}-from`}>
        {t.form.effectiveFrom}
        <input
          id={`${id}-from`}
          type="date"
          value={v.effectiveFrom}
          onChange={(e) => set('effectiveFrom', e.target.value)}
          className={field}
        />
      </label>
      <label className={`${label} sm:col-span-2`} htmlFor={`${id}-reason`}>
        {t.form.reason}
        <input
          id={`${id}-reason`}
          value={v.reason}
          maxLength={500}
          onChange={(e) => set('reason', e.target.value)}
          className={field}
        />
      </label>
    </>
  );
}

function Feedback({ error, saved }: { error: string | null; saved: string | null }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-stone-900" data-testid="route-saved">
          {t.form.saved(saved)}
        </p>
      )}
    </>
  );
}

/** A zone default: direction → site (of the rates) → country → optional postal range → rate. */
export function NewZoneRouteForm({ rates, today }: { rates: TransportRate[]; today: string }) {
  const id = useId();
  const [z, setZ] = useState({
    direction: 'OUTBOUND',
    siteCode: '',
    countryCode: '',
    postalFrom: '',
    postalTo: '',
    rateCode: '',
    effectiveFrom: today,
    reason: '',
  });
  const { busy, error, saved, save, fresh } = useSave();
  const set = (k: keyof typeof z, value: string) => {
    const next = { ...z, [k]: value };
    if (k !== 'rateCode' && k !== 'effectiveFrom' && k !== 'reason') next.rateCode = '';
    // Dependent choices start again: another direction offers other sites, another site other
    // countries — a choice from the previous offer is never carried over.
    if (k === 'direction') next.siteCode = '';
    if (k === 'direction' || k === 'siteCode') next.countryCode = '';
    setZ(next);
    fresh();
  };
  const sites = [
    ...new Set(rates.filter((r) => r.direction === z.direction).map((r) => r.siteCode)),
  ].sort();
  // The value shown is the value used: a choice outside the current offer falls back to its first.
  const site = sites.includes(z.siteCode) ? z.siteCode : (sites[0] ?? '');
  const countries = [
    ...new Set(
      rates
        .filter((r) => r.direction === z.direction && r.siteCode === site)
        .map((r) => r.countryCode),
    ),
  ].sort();
  const country = countries.includes(z.countryCode) ? z.countryCode : (countries[0] ?? '');
  const { options, reason } = ratesForZone(rates, {
    ...z,
    siteCode: site,
    countryCode: country,
  });
  const rateCode = options.some((o) => o.code === z.rateCode) ? z.rateCode : '';
  const select = (
    k: 'direction' | 'siteCode' | 'countryCode',
    text: string,
    opts: [string, string][],
    value: string,
  ) => (
    <label className={label} htmlFor={`${id}-${k}`}>
      {text}
      <select
        id={`${id}-${k}`}
        value={value}
        onChange={(e) => set(k, e.target.value)}
        className={field}
      >
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="route-zone-new"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(
          'admin/finance/transport-routes',
          {
            scope: 'ZONE',
            direction: z.direction,
            siteCode: site,
            countryCode: country,
            postalFrom: z.postalFrom.trim() || null,
            postalTo: z.postalTo.trim() || null,
            hotelId: null,
            version: {
              effectiveFrom: z.effectiveFrom,
              rateCode,
              reason: z.reason.trim(),
            },
          },
          () => setZ({ ...z, rateCode: '', reason: '' }),
        );
      }}
    >
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
        {select(
          'direction',
          t.form.direction,
          [
            ['OUTBOUND', t.direction.OUTBOUND!],
            ['RETURN', t.direction.RETURN!],
          ],
          z.direction,
        )}
        {select(
          'siteCode',
          t.form.site,
          sites.map((s) => [s, s]),
          site,
        )}
        {select(
          'countryCode',
          t.form.country,
          countries.map((c) => [c, countryName(c)]),
          country,
        )}
        {(['postalFrom', 'postalTo'] as const).map((k) => (
          <label key={k} className={label} htmlFor={`${id}-${k}`}>
            {t.form[k]}
            <input
              id={`${id}-${k}`}
              inputMode="numeric"
              value={z[k]}
              onChange={(e) => set(k, e.target.value.replace(/\D/g, ''))}
              className={field}
            />
          </label>
        ))}
        <div className="hidden sm:block" />
        {rates.length === 0 ? (
          <p className="text-sm text-amber-900 sm:col-span-3">{t.form.noRates}</p>
        ) : (
          <RateSelect
            id={`${id}-rate`}
            options={options}
            reason={reason}
            direction={z.direction}
            value={rateCode}
            onChange={(v) => set('rateCode', v)}
          />
        )}
        <Common id={id} v={z} set={set} />
      </fieldset>
      <Feedback error={error} saved={saved} />
      <div>
        <button type="submit" disabled={busy || !rateCode} className={buttonClass.primary}>
          {t.form.save}
        </button>
      </div>
    </form>
  );
}

/** One hotel's exception: hotel → direction → a rate serving the hotel's site and address. */
export function NewHotelExceptionForm({
  rates,
  hotels,
  today,
}: {
  rates: TransportRate[];
  hotels: FinanceContractHotel[];
  today: string;
}) {
  const id = useId();
  const [h, setH] = useState({
    hotelId: '',
    direction: 'OUTBOUND',
    rateCode: '',
    effectiveFrom: today,
    reason: '',
  });
  const { busy, error, saved, save, fresh } = useSave();
  const set = (k: keyof typeof h, value: string) => {
    const next = { ...h, [k]: value };
    if (k === 'hotelId' || k === 'direction') next.rateCode = '';
    setH(next);
    fresh();
  };
  const hotel = hotels.find((x) => x.id === h.hotelId);
  const { options, reason } = hotel
    ? ratesForHotel(
        rates,
        {
          siteCode: hotel.fulfillmentSiteCode ?? null,
          countryCode: hotel.countryCode,
          postalCode: hotel.postalCode,
        },
        h.direction,
      )
    : { options: [], reason: null };
  const rateCode = options.some((o) => o.code === h.rateCode) ? h.rateCode : '';
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="route-hotel-new"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(
          'admin/finance/transport-routes',
          {
            scope: 'HOTEL',
            direction: h.direction,
            siteCode: null,
            countryCode: null,
            postalFrom: null,
            postalTo: null,
            hotelId: h.hotelId,
            version: {
              effectiveFrom: h.effectiveFrom,
              rateCode,
              reason: h.reason.trim(),
            },
          },
          () => setH({ ...h, rateCode: '', reason: '' }),
        );
      }}
    >
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
        <label className={`${label} sm:col-span-2`} htmlFor={`${id}-hotel`}>
          {t.form.hotel}
          <select
            id={`${id}-hotel`}
            value={h.hotelId}
            onChange={(e) => set('hotelId', e.target.value)}
            className={field}
          >
            <option value="">{t.effective.choose}</option>
            {hotels.map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} · {x.name} · {x.postalCode} {x.city}
              </option>
            ))}
          </select>
        </label>
        <label className={label} htmlFor={`${id}-direction`}>
          {t.form.direction}
          <select
            id={`${id}-direction`}
            value={h.direction}
            onChange={(e) => set('direction', e.target.value)}
            className={field}
          >
            <option value="OUTBOUND">{t.direction.OUTBOUND}</option>
            <option value="RETURN">{t.direction.RETURN}</option>
          </select>
        </label>
        {hotel && (
          <RateSelect
            id={`${id}-rate`}
            options={options}
            reason={reason}
            direction={h.direction}
            value={rateCode}
            onChange={(v) => set('rateCode', v)}
          />
        )}
        <Common id={id} v={h} set={set} />
      </fieldset>
      <Feedback error={error} saved={saved} />
      <div>
        <button
          type="submit"
          disabled={busy || !h.hotelId || !rateCode}
          className={buttonClass.primary}
        >
          {t.form.save}
        </button>
      </div>
    </form>
  );
}

/** A new version of a route: the rate from a day (filtered as when it was created). */
export function NewRouteVersionForm({
  route,
  rates,
  hotel,
  today,
}: {
  route: TransportRoute;
  rates: TransportRate[];
  hotel: FinanceContractHotel | null;
  today: string;
}) {
  const id = useId();
  const [v, setV] = useState({ rateCode: '', effectiveFrom: today, reason: '' });
  const { busy, error, saved, save, fresh } = useSave();
  const set = (k: keyof typeof v, value: string) => {
    setV({ ...v, [k]: value });
    fresh();
  };
  const { options, reason } =
    route.scope === 'ZONE'
      ? ratesForZone(rates, {
          direction: route.direction,
          siteCode: route.siteCode!,
          countryCode: route.countryCode!,
          postalFrom: route.postalFrom ?? '',
          postalTo: route.postalTo ?? '',
        })
      : hotel
        ? ratesForHotel(
            rates,
            {
              siteCode: hotel.fulfillmentSiteCode ?? null,
              countryCode: hotel.countryCode,
              postalCode: hotel.postalCode,
            },
            route.direction,
          )
        : { options: rates.filter((r) => r.direction === route.direction), reason: null };
  return (
    <form
      className="flex flex-col gap-3"
      data-testid="route-version-new"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(
          `admin/finance/transport-routes/${route.code}/versions`,
          {
            expectedRevision: route.history[0]?.revision ?? 0,
            version: {
              effectiveFrom: v.effectiveFrom,
              rateCode: v.rateCode,
              reason: v.reason.trim(),
            },
          },
          () => setV({ ...v, rateCode: '', reason: '' }),
        );
      }}
    >
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-3">
        <RateSelect
          id={`${id}-rate`}
          options={options}
          reason={reason}
          direction={route.direction}
          value={v.rateCode}
          onChange={(x) => set('rateCode', x)}
        />
        <Common id={id} v={v} set={set} />
      </fieldset>
      <Feedback error={error} saved={saved} />
      <div>
        <button type="submit" disabled={busy || !v.rateCode} className={buttonClass.primary}>
          {t.form.saveVersion}
        </button>
      </div>
    </form>
  );
}
