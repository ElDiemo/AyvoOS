'use client';

import { OFFER_QUOTE_CURRENCIES, offerQuoteSchema, type OfferQuote } from '@ayvo/types';
import Link from 'next/link';
import { useState } from 'react';
import { financeAmount } from '@/components/finance/finance-format';
import { buttonClass, Card } from '@/components/ui';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { apiSend, ClientApiError } from '@/lib/client-api';

const field = 'rounded-md border border-stone-300 bg-white px-2 py-1.5 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
const ROWS = 3;

/** A whole number typed in full within the range; anything else is refused, never rounded. */
function int(v: string, min: number, max: number): number {
  const x = v.trim();
  if (!/^\d{1,8}$/.test(x)) throw new Error('invalid');
  const n = Number(x);
  if (n < min || n > max) throw new Error('invalid');
  return n;
}

/**
 * Finance → Kalkulace nabídky: the basic form (rooms, programme, country, currency, visits, the
 * site when the routes do not decide it) and the advanced yearly estimates. No price per room is
 * typed and no total of direct costs: the server computes, every amount names its source and an
 * incomplete calculation never shows a price.
 */
export function OfferQuoteForm({ countries, sites }: { countries: string[]; sites: string[] }) {
  const [rooms, setRooms] = useState('');
  const [country, setCountry] = useState(countries[0] ?? '');
  const [currency, setCurrency] = useState<(typeof OFFER_QUOTE_CURRENCIES)[number]>('CZK');
  const [visits, setVisits] = useState('');
  const [site, setSite] = useState('');
  const [rows, setRows] = useState(() =>
    Array.from({ length: ROWS }, () => ({ product: '', units: '', note: '' })),
  );
  const [result, setResult] = useState<OfferQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Any change of an input: the previous offer no longer answers these inputs — it is cleared. */
  function edit<T>(set: (v: T) => void, v: T) {
    set(v);
    setResult(null);
  }

  async function compute(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let body;
    try {
      body = {
        rooms: int(rooms, 1, 100000),
        programCode: null,
        countryCode: country,
        currency,
        visitsPerMonth: int(visits, 1, 31),
        siteCode: site || null,
        volumeEstimates: rows
          .filter((r) => r.product.trim() || r.units.trim() || r.note.trim())
          .map((r) => ({
            productCode: r.product.trim(),
            unitsPerYear: int(r.units, 1, 10_000_000),
            note: r.note.trim(),
          })),
      };
    } catch {
      setError(t.invalid);
      return;
    }
    setBusy(true);
    try {
      setResult(await apiSend('POST', 'admin/finance/offer-quote/preview', offerQuoteSchema, body));
    } catch (err) {
      setResult(null);
      setError(err instanceof ClientApiError && err.status === 400 ? t.invalid : t.failed);
    } finally {
      setBusy(false);
    }
  }

  if (countries.length === 0)
    return (
      <Card>
        <p className="text-sm" data-testid="offer-no-countries">
          {t.noCountries}
        </p>
      </Card>
    );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form onSubmit={compute} className="flex flex-col gap-3" data-testid="offer-form">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className={label}>
              {t.rooms}
              <input
                className={field}
                inputMode="numeric"
                value={rooms}
                onChange={(e) => edit(setRooms, e.target.value)}
                required
              />
            </label>
            <label className={label}>
              {t.program}
              <select className={field} value="" disabled>
                <option value="">{t.noProgram}</option>
              </select>
            </label>
            <label className={label}>
              {t.country}
              <select
                className={field}
                value={country}
                onChange={(e) => edit(setCountry, e.target.value)}
              >
                {countries.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              {t.currency}
              <select
                className={field}
                value={currency}
                onChange={(e) => edit(setCurrency, e.target.value as typeof currency)}
              >
                {OFFER_QUOTE_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              {t.visits}
              <input
                className={field}
                inputMode="numeric"
                value={visits}
                onChange={(e) => edit(setVisits, e.target.value)}
                required
              />
            </label>
            <label className={label}>
              {t.site}
              <select
                className={field}
                value={site}
                onChange={(e) => edit(setSite, e.target.value)}
              >
                <option value="">{t.siteAuto}</option>
                {sites.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          </div>
          <details className="text-sm" data-testid="offer-advanced">
            <summary className="cursor-pointer font-medium">{t.advanced}</summary>
            <p className="my-2 text-xs text-stone-500">{t.advancedHint}</p>
            {rows.map((r, i) => (
              <div key={i} className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(['product', 'units', 'note'] as const).map((k) => (
                  <input
                    key={k}
                    className={field}
                    aria-label={`${k === 'product' ? t.product : k === 'units' ? t.unitsPerYear : t.note} ${i + 1}`}
                    placeholder={
                      k === 'product' ? t.product : k === 'units' ? t.unitsPerYear : t.note
                    }
                    value={r[k]}
                    onChange={(e) =>
                      edit(
                        setRows,
                        rows.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)),
                      )
                    }
                  />
                ))}
              </div>
            ))}
          </details>
          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <div>
            <button type="submit" className={buttonClass.primary} disabled={busy}>
              {busy ? t.computing : t.compute}
            </button>
          </div>
        </form>
      </Card>
      {result && <QuoteResult q={result} />}
    </div>
  );
}

function QuoteResult({ q }: { q: OfferQuote }) {
  return (
    <div className="flex flex-col gap-4" data-testid="offer-result">
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.price.title}</h2>
        {q.price ? (
          <div data-testid="offer-price">
            <p className="text-lg">
              {financeAmount(q.price.perRoomMonth, q.currency)} {t.price.perRoom} ·{' '}
              {financeAmount(q.price.revenueMonth, q.currency)} {t.price.hotel}
            </p>
            <p className="text-xs text-stone-600">
              {t.price.breakdown(
                financeAmount(q.directCostMonthCzk!, 'CZK'),
                financeAmount(q.price.commissionMonthCzk, 'CZK'),
                financeAmount(q.price.contributionMonthCzk, 'CZK'),
                q.price.achievedMarginPercent.replace('.', ','),
                financeAmount(q.price.revenueMonthCzk, 'CZK'),
              )}
            </p>
          </div>
        ) : (
          <p className="text-sm text-stone-600" data-testid="offer-price-none">
            {t.price.none}
          </p>
        )}
      </Card>
      {q.missing.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t.missingTitle}</h2>
          <ul className="flex flex-col gap-1 text-sm" data-testid="offer-missing">
            {q.missing.map((m, i) => (
              <li key={`${m.key}-${i}`}>
                {m.detail}{' '}
                {m.settingsHref ? (
                  <Link className="underline" href={m.settingsHref}>
                    {t.toSettings}
                  </Link>
                ) : (
                  <span className="text-xs text-stone-500">({t.noSettingsYet})</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.optionsTitle}</h2>
        <ul className="flex flex-col gap-1 text-sm" data-testid="offer-options">
          {q.options.map((o) => (
            <li key={o.siteCode}>
              <span className="font-medium">{o.siteCode}</span>
              {o.siteCode === q.siteCode ? ' ✓' : ''}:{' '}
              {o.directions
                .map(
                  (d) =>
                    `${t.direction[d.direction]} – ${t.routeStatus[d.status]}${
                      d.rateCode
                        ? ` (${d.carrier} ${d.service}, ${d.rateCode}${d.test ? `, ${t.test}` : ''})`
                        : ''
                    }`,
                )
                .join(' · ')}
            </li>
          ))}
        </ul>
      </Card>
      {q.quantities.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t.volumesTitle}</h2>
          <ul className="text-sm" data-testid="offer-quantities">
            {q.quantities.map((v) => (
              <li key={v.productCode}>
                {v.productCode}: {t.consumed(v.consumedPerMonth.replace('.', ','))} ·{' '}
                {v.shippedPerMonth === null
                  ? t.shippedUnknown
                  : t.shipped(v.shippedPerMonth, v.cratesPerMonth ?? 0)}{' '}
                – {v.source}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.linesTitle}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="offer-lines">
            <thead>
              <tr className="text-left text-xs text-stone-500">
                <th className="py-1 pr-2">{t.cols.item}</th>
                <th className="py-1 pr-2">{t.cols.source}</th>
                <th className="py-1 text-right">{t.cols.amount}</th>
              </tr>
            </thead>
            <tbody>
              {q.lines.map((l) => (
                <tr key={l.key} className="border-t border-stone-100 align-top">
                  <td className="py-1 pr-2">{l.label}</td>
                  <td className="py-1 pr-2 text-xs text-stone-600">{l.source}</td>
                  <td className="py-1 text-right whitespace-nowrap">
                    {l.amount === null ? t.unavailable : financeAmount(l.amount, 'CZK')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
