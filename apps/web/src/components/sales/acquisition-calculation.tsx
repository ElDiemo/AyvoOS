'use client';

import {
  acquisitionPreviewSchema,
  ACQUISITION_RETURN_MODES,
  type AcquisitionPreview,
} from '@ayvo/types';
import { useEffect, useId, useState } from 'react';
import { financeAmount } from '@/components/finance/finance-format';
import { buttonClass } from '@/components/ui';
import { calculationCs as t } from '@/i18n/cs/sales-calculation';
import { apiSend, ClientApiError } from '@/lib/client-api';
import { parseDecimalInput } from '@/lib/decimal-input';

const field = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';

export interface CalculationDefaults {
  month: string;
  currency: string;
  rooms: number | null;
  countryCode: string;
  postalCode: string;
  sites: string[];
  /** The owner's valid initial commission rate, when the viewer may read it. */
  termsPercent: string | null;
}

/**
 * A whole number typed in full (digits only, within the form's range); empty = missing. Anything
 * else — 2.5, 2abc, -1 — is refused, never rounded or cut to a prefix.
 */
function intOrNull(v: string, min: number, max: number): number | null {
  const x = v.trim();
  if (x === '') return null;
  if (!/^\d{1,6}$/.test(x)) throw new Error('invalid');
  const n = Number(x);
  if (n < min || n > max) throw new Error('invalid');
  return n;
}

/**
 * The internal calculation of one prospect (read only): the inputs with their origin, then the
 * preview computed by Finance — revenue, costs, the expected contribution in CZK and %. Nothing is
 * stored; an unknown input stays "Chybí" and no contribution is shown from incomplete data.
 */
export function AcquisitionCalculation({ d }: { d: CalculationDefaults }) {
  const id = useId();
  const [v, setV] = useState({
    currency: d.currency,
    rooms: d.rooms === null ? '' : String(d.rooms),
    price: '',
    direct: '',
    site: d.sites[0] ?? '',
    country: d.countryCode,
    postal: d.postalCode,
    crates: '',
    returnCrates: '',
    visits: '',
    returnMode: 'WITH_DELIVERY' as (typeof ACQUISITION_RETURN_MODES)[number],
    returnVisits: '',
    pct: d.termsPercent ?? '',
  });
  const [result, setResult] = useState<AcquisitionPreview | null>(null);
  /** The inputs the shown result was computed from: any later change marks it as previous. */
  const [computedFrom, setComputedFrom] = useState<typeof v | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function compute(state = v) {
    setError(null);
    let body;
    try {
      const parse = (x: string, places: number) => {
        // An empty field is "missing"; a typed value must be a valid number (never silently 0).
        if (x.trim() === '') return null;
        const r = parseDecimalInput(x, places);
        if (r === null) throw new Error('invalid');
        return r;
      };
      const dec = (x: string) => parse(x, 4);
      body = {
        month: d.month,
        currency: state.currency.trim().toUpperCase(),
        rooms: intOrNull(state.rooms, 1, 100000),
        manualPricePerRoomMonth: dec(state.price),
        directCostMonth: dec(state.direct),
        transport: {
          siteCode: state.site || null,
          countryCode: state.country.trim().toUpperCase() || null,
          postalCode: state.postal.trim() || null,
          cratesPerMonth: intOrNull(state.crates, 0, 100000),
          returnCratesPerMonth: intOrNull(state.returnCrates, 0, 100000),
          visitsPerMonth: intOrNull(state.visits, 0, 100000),
          returnMode: state.returnMode,
          // Only a separate return has its own count; otherwise it is not sent at all.
          returnVisitsPerMonth:
            state.returnMode === 'SEPARATE' ? intOrNull(state.returnVisits, 0, 100000) : null,
        },
        commission: {
          percent: parse(state.pct, 2),
          origin:
            state.pct.trim() === ''
              ? null
              : d.termsPercent !== null && state.pct === d.termsPercent
                ? 'TERMS'
                : 'MANUAL',
        },
      };
    } catch {
      setError(t.invalid);
      return;
    }
    setBusy(true);
    try {
      setResult(
        await apiSend('POST', 'admin/finance/acquisition/preview', acquisitionPreviewSchema, body),
      );
      setComputedFrom(state);
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.status === 400
          ? t.invalid
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void compute();
    // The first preview from the defaults; later ones by "Spočítat".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const input = (k: keyof typeof v, text: string, hint?: string, mode?: 'numeric' | 'decimal') => (
    <label className={label} htmlFor={`${id}-${k}`}>
      {text}
      <input
        id={`${id}-${k}`}
        value={v[k]}
        inputMode={mode}
        onChange={(e) => setV({ ...v, [k]: e.target.value })}
        className={field}
      />
      {hint && <span className="font-normal text-stone-500">{hint}</span>}
    </label>
  );
  const money = (a: string | null, currency: string) =>
    a === null ? null : financeAmount(a, currency);
  const stale = result !== null && JSON.stringify(computedFrom) !== JSON.stringify(v);

  return (
    <div className="flex flex-col gap-4">
      <form
        className="rounded-lg border border-stone-200 bg-white p-4"
        data-testid="calc-inputs"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void compute();
        }}
      >
        <h2 className="mb-3 text-sm font-semibold text-stone-900">{t.inputs}</h2>
        <fieldset disabled={busy} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          {input('currency', t.currency)}
          {input('rooms', t.rooms, t.roomsHint(d.rooms), 'numeric')}
          {input('price', t.price, undefined, 'decimal')}
          {input('direct', t.direct, undefined, 'decimal')}
          <label className={label} htmlFor={`${id}-site`}>
            {t.site}
            <select
              id={`${id}-site`}
              value={v.site}
              onChange={(e) => setV({ ...v, site: e.target.value })}
              className={field}
            >
              <option value="">—</option>
              {d.sites.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          {input('country', t.country)}
          {input('postal', t.postal)}
          {input('crates', t.crates, undefined, 'numeric')}
          {input('returnCrates', t.returnCrates, undefined, 'numeric')}
          {input('visits', t.visits, t.visitsHint, 'numeric')}
          <label className={label} htmlFor={`${id}-returnMode`}>
            {t.returnMode}
            <select
              id={`${id}-returnMode`}
              value={v.returnMode}
              onChange={(e) => setV({ ...v, returnMode: e.target.value as typeof v.returnMode })}
              className={field}
            >
              {ACQUISITION_RETURN_MODES.map((m) => (
                <option key={m} value={m}>
                  {t.returnModes[m]}
                </option>
              ))}
            </select>
            <span className="font-normal text-stone-500">{t.returnModeHint[v.returnMode]}</span>
          </label>
          {v.returnMode === 'SEPARATE' &&
            input('returnVisits', t.returnVisits, t.returnVisitsHint, 'numeric')}
          {input('pct', t.commission, t.commissionHint(d.termsPercent), 'decimal')}
        </fieldset>
        {error && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-700">
            {error}
          </p>
        )}
        <div className="mt-3">
          <button type="submit" disabled={busy} className={buttonClass.primary}>
            {t.compute}
          </button>
        </div>
      </form>

      {result && (
        <section
          className="rounded-lg border border-stone-200 bg-white p-4"
          data-testid="calc-result"
          data-stale={stale ? 'true' : undefined}
          aria-live="polite"
        >
          <h2 className="mb-2 text-sm font-semibold text-stone-900">
            {stale ? t.previousResult : t.result}
          </h2>
          {stale && (
            <p
              className="mb-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"
              data-testid="calc-stale"
            >
              {t.stale}
            </p>
          )}
          <ul className={`divide-y divide-stone-100 text-sm ${stale ? 'opacity-50' : ''}`}>
            {result.lines.map((l) => (
              <li
                key={l.key}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
                data-testid="calc-line"
                data-key={l.key}
                data-origin={l.origin}
                data-monthly-estimate={l.monthlyEstimate ? 'true' : undefined}
              >
                <span className="min-w-0">
                  <span className="text-stone-900">{t.lines[l.key]}</span>{' '}
                  <span className="text-xs text-stone-500">
                    {t.origin[l.origin]}
                    {l.detail && ` · ${l.detail}`}
                  </span>
                  {l.monthlyEstimate && (
                    <span className="ml-2 rounded border border-stone-900 px-1 text-xs font-semibold text-stone-900">
                      {t.monthlyEstimate}
                    </span>
                  )}
                </span>
                {l.amount !== null ? (
                  <span className="tabular-nums">{money(l.amount, l.currency)}</span>
                ) : (
                  <span className="flex flex-wrap items-baseline gap-2">
                    {l.estimate && (
                      <span className="text-xs text-stone-500 tabular-nums">
                        {t.estimate(money(l.estimate, l.currency)!)}
                      </span>
                    )}
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      {t.status[l.status]}
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <dl
            className={`mt-3 grid grid-cols-1 gap-2 border-t border-stone-200 pt-3 sm:grid-cols-3 ${stale ? 'opacity-50' : ''}`}
          >
            <Total
              label={t.revenue}
              value={money(result.revenue, result.currency)}
              testId="calc-revenue"
            />
            <Total label={t.costs} value={money(result.costs, 'CZK')} testId="calc-costs" />
            <Total
              label={t.contribution}
              value={
                result.contribution === null
                  ? null
                  : result.contributionPercent === null
                    ? // A zero revenue (a legal manual price 0) has no percentage.
                      `${money(result.contribution, 'CZK')} · ${t.noPercent}`
                    : `${money(result.contribution, 'CZK')} · ${result.contributionPercent.replace('.', ',')} %`
              }
              testId="calc-contribution"
              strong
            />
          </dl>
          {!result.complete && (
            <p className="mt-2 text-sm font-medium text-amber-900" data-testid="calc-incomplete">
              {result.incomparable ? t.incomparable : t.incomplete}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

function Total({
  label,
  value,
  testId,
  strong = false,
}: {
  label: string;
  value: string | null;
  testId: string;
  strong?: boolean;
}) {
  return (
    <div
      className={`rounded-md border p-3 ${strong ? 'border-stone-900' : 'border-stone-200'}`}
      data-testid={testId}
      data-unknown={value === null ? 'true' : undefined}
    >
      <dt className="text-xs text-stone-600">{label}</dt>
      <dd className="text-lg font-semibold text-stone-900 tabular-nums">{value ?? 'Neúplné'}</dd>
    </div>
  );
}
