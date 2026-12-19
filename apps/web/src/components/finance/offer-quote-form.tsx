'use client';

import {
  OFFER_QUOTE_CURRENCIES,
  OFFER_SCENARIOS,
  offerQuoteSchema,
  type OfferQuote,
  type OfferQuoteInput,
} from '@ayvo/types';
import Link from 'next/link';
import { useState } from 'react';
import { financeAmount } from '@/components/finance/finance-format';
import { buttonClass, Card } from '@/components/ui';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { apiSend, ClientApiError } from '@/lib/client-api';

const field = 'w-full min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
type Currency = (typeof OFFER_QUOTE_CURRENCIES)[number];
type Scenario = (typeof OFFER_SCENARIOS)[number];
type Hotel = OfferQuoteInput['hotels'][number];
const COLS = [
  'name',
  'countryCode',
  'city',
  'count',
  'rooms',
  'occupancyPercent',
  'guestsPerOccupiedRoom',
  'operatingDays',
  'deliveriesPerMonth',
  'returnsPerMonth',
  'historicalUnitsPerYear',
] as const;
type Col = (typeof COLS)[number];
type HotelRow = Record<Col, string> &
  Pick<Hotel, 'transportOutboundEstimate' | 'transportReturnEstimate' | 'transportJointEstimate'>;
const COL_LABEL: Record<Col, string> = {
  name: t.col.name,
  countryCode: t.col.country,
  city: t.col.city,
  count: t.col.count,
  rooms: t.col.rooms,
  occupancyPercent: t.col.occupancy,
  guestsPerOccupiedRoom: t.col.guests,
  operatingDays: t.col.days,
  deliveriesPerMonth: t.col.deliveries,
  returnsPerMonth: t.col.returns,
  historicalUnitsPerYear: t.col.historical,
};
const emptyHotel = (): HotelRow => ({
  name: '',
  countryCode: '',
  city: '',
  count: '1',
  rooms: '',
  occupancyPercent: '',
  guestsPerOccupiedRoom: '',
  operatingDays: '365',
  deliveriesPerMonth: '1',
  returnsPerMonth: '1',
  historicalUnitsPerYear: '',
  transportOutboundEstimate: null,
  transportReturnEstimate: null,
  transportJointEstimate: null,
});

/** A whole number typed in full; anything else is refused, never rounded. */
function int(v: string): number {
  if (!/^\d{1,9}$/.test(v.trim())) throw new Error('invalid');
  return Number(v.trim());
}
function dec(v: string): string {
  const x = v.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(x)) throw new Error('invalid');
  return x;
}
const czk = (v: string | null | undefined) => (v ? financeAmount(v, 'CZK') : t.unavailable);
const pctText = (v: string) => `${v.replace('.', ',')} %`;

/**
 * Finance → Kalkulace nabídky (doc 072): the basic screen (hotels, location, rooms, occupancy,
 * transport frequency, currency, consumption scenario, own price or target margin); the
 * simulation parameters and a whole-calculation import behind "Pokročilé". Changing an input
 * clears the previous result; switching the scenario recomputes the same inputs.
 */
export function OfferQuoteForm() {
  const [hotels, setHotels] = useState<HotelRow[]>([emptyHotel()]);
  const [currency, setCurrency] = useState<Currency>('EUR');
  const [scenario, setScenario] = useState<Scenario>('PLAN');
  const [mode, setMode] = useState<'TARGET' | 'MANUAL'>('TARGET');
  const [method, setMethod] = useState<'ECONOMIC' | 'CONTRIBUTION'>('ECONOMIC');
  const [manual, setManual] = useState('');
  const [compare, setCompare] = useState('');
  const [estimates, setEstimates] = useState('{}');
  const [importText, setImportText] = useState('');
  const [result, setResult] = useState<OfferQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function edit<T>(set: (v: T) => void, v: T) {
    set(v);
    setResult(null);
  }

  function load() {
    try {
      const x = JSON.parse(importText) as OfferQuoteInput;
      setHotels(
        x.hotels.map((h) => ({
          name: h.name,
          countryCode: h.countryCode,
          city: h.city ?? '',
          count: String(h.count),
          rooms: String(h.rooms),
          occupancyPercent: h.occupancyPercent,
          guestsPerOccupiedRoom: h.guestsPerOccupiedRoom,
          operatingDays: String(h.operatingDays),
          deliveriesPerMonth: String(h.deliveriesPerMonth),
          returnsPerMonth: String(h.returnsPerMonth),
          historicalUnitsPerYear:
            h.historicalUnitsPerYear == null ? '' : String(h.historicalUnitsPerYear),
          transportOutboundEstimate: h.transportOutboundEstimate ?? null,
          transportReturnEstimate: h.transportReturnEstimate ?? null,
          transportJointEstimate: h.transportJointEstimate ?? null,
        })),
      );
      setCurrency(x.currency);
      setScenario(x.scenario ?? 'PLAN');
      setMode(x.pricing.mode);
      setMethod(x.pricing.method ?? 'ECONOMIC');
      setManual(x.pricing.manualPricePerRoomMonth ?? '');
      setCompare((x.pricing.comparePrices ?? []).join(' '));
      setEstimates(JSON.stringify(x.estimates ?? {}, null, 2));
      setResult(null);
      setError(null);
    } catch {
      setError(t.importInvalid);
    }
  }

  async function compute(s: Scenario = scenario) {
    setError(null);
    let body: OfferQuoteInput;
    try {
      body = {
        currency,
        scenario: s,
        stress: false,
        pricing: {
          mode,
          method,
          manualPricePerRoomMonth: mode === 'MANUAL' ? dec(manual) : null,
          comparePrices: compare
            .split(/[\s;]+/)
            .map((v) => v.trim())
            .filter(Boolean)
            .map(dec),
        },
        hotels: hotels.map((h) => ({
          name: h.name.trim(),
          countryCode: h.countryCode.trim().toUpperCase(),
          city: h.city.trim() || null,
          postalCode: null,
          count: int(h.count),
          rooms: int(h.rooms),
          occupancyPercent: dec(h.occupancyPercent),
          guestsPerOccupiedRoom: dec(h.guestsPerOccupiedRoom),
          operatingDays: int(h.operatingDays),
          siteCode: null,
          deliveriesPerMonth: int(h.deliveriesPerMonth),
          returnsPerMonth: int(h.returnsPerMonth),
          historicalUnitsPerYear: h.historicalUnitsPerYear.trim()
            ? int(h.historicalUnitsPerYear)
            : null,
          transportOutboundEstimate: h.transportOutboundEstimate,
          transportReturnEstimate: h.transportReturnEstimate,
          transportJointEstimate: h.transportJointEstimate,
        })),
        estimates: JSON.parse(estimates || '{}') as OfferQuoteInput['estimates'],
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

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form
          className="flex flex-col gap-3"
          data-testid="offer-form"
          onSubmit={(e) => {
            e.preventDefault();
            void compute();
          }}
        >
          <h2 className="text-sm font-semibold">{t.hotels}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="offer-hotels">
              <thead>
                <tr className="text-left text-stone-500">
                  {COLS.map((c) => (
                    <th key={c} className="px-1 py-1 font-medium">
                      {COL_LABEL[c]}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {hotels.map((h, i) => (
                  <tr key={i}>
                    {COLS.map((c) => (
                      <td key={c} className="px-1 py-1">
                        <input
                          className={`${field} ${c === 'name' ? 'min-w-40' : 'min-w-16'}`}
                          aria-label={`${COL_LABEL[c]} ${i + 1}`}
                          value={h[c]}
                          onChange={(e) =>
                            edit(
                              setHotels,
                              hotels.map((x, j) => (j === i ? { ...x, [c]: e.target.value } : x)),
                            )
                          }
                        />
                      </td>
                    ))}
                    <td className="px-1">
                      {hotels.length > 1 && (
                        <button
                          type="button"
                          className="text-xs underline"
                          onClick={() =>
                            edit(
                              setHotels,
                              hotels.filter((_, j) => j !== i),
                            )
                          }
                        >
                          {t.removeHotel}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => edit(setHotels, [...hotels, emptyHotel()])}
            >
              {t.addHotel}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className={label}>
              {t.currency}
              <select
                className={field}
                value={currency}
                onChange={(e) => edit(setCurrency, e.target.value as Currency)}
              >
                {OFFER_QUOTE_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              {t.mode}
              <select
                className={field}
                value={mode}
                onChange={(e) => edit(setMode, e.target.value as typeof mode)}
              >
                <option value="TARGET">{t.modeTarget}</option>
                <option value="MANUAL">{t.modeManual}</option>
              </select>
            </label>
            <label className={label}>
              {t.method}
              <select
                className={field}
                value={method}
                onChange={(e) => edit(setMethod, e.target.value as typeof method)}
              >
                <option value="ECONOMIC">{t.methodEconomic}</option>
                <option value="CONTRIBUTION">{t.methodContribution}</option>
              </select>
            </label>
            {mode === 'MANUAL' && (
              <label className={label}>
                {t.manualPrice}
                <input
                  className={field}
                  inputMode="decimal"
                  value={manual}
                  onChange={(e) => edit(setManual, e.target.value)}
                />
              </label>
            )}
            <label className={label}>
              {t.comparePrices}
              <input
                className={field}
                value={compare}
                onChange={(e) => edit(setCompare, e.target.value)}
              />
            </label>
          </div>
          <fieldset
            className="flex flex-wrap items-center gap-3 text-sm"
            data-testid="offer-scenario"
          >
            <legend className="mb-1 text-xs font-medium">{t.scenario}</legend>
            {OFFER_SCENARIOS.map((s) => (
              <label key={s} className="flex items-center gap-1">
                <input
                  type="radio"
                  name="scenario"
                  checked={scenario === s}
                  onChange={() => {
                    setScenario(s);
                    if (result) void compute(s);
                  }}
                />
                {t.scenarios[s]}
              </label>
            ))}
          </fieldset>
          <details className="text-sm" data-testid="offer-advanced">
            <summary className="cursor-pointer font-medium">{t.advanced}</summary>
            <p className="my-2 text-xs text-stone-500">{t.advancedHint}</p>
            <label className={label}>
              {t.estimatesLabel}
              <textarea
                className={`${field} h-40 font-mono`}
                value={estimates}
                onChange={(e) => edit(setEstimates, e.target.value)}
              />
            </label>
            <label className={`${label} mt-2`}>
              {t.importLabel}
              <textarea
                className={`${field} h-24 font-mono`}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
            </label>
            <button type="button" className={`${buttonClass.secondary} mt-2`} onClick={load}>
              {t.importButton}
            </button>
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

function Figure({ name, value, testId }: { name: string; value: string; testId?: string }) {
  return (
    <div className="flex flex-col" data-testid={testId}>
      <span className="text-xs text-stone-500">{name}</span>
      <span className="text-base font-medium">{value}</span>
    </div>
  );
}

function QuoteResult({ q }: { q: OfferQuote }) {
  const cur = (v: string | null | undefined) => (v ? financeAmount(v, q.currency) : t.unavailable);
  const e = q.economics;
  const tone =
    q.trust === 'INCOMPLETE'
      ? 'text-red-700'
      : q.trust === 'INDICATIVE'
        ? 'text-amber-700'
        : 'text-emerald-700';
  const scenarios = OFFER_SCENARIOS.filter((s) => q.comparison.some((c) => c.scenario === s));
  return (
    <div className="flex flex-col gap-4" data-testid="offer-result">
      <Card>
        <p className={`mb-3 text-sm font-medium ${tone}`} data-testid="offer-trust">
          {t.trust[q.trust]} · {t.scenarios[q.scenario]}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure
            name={t.fig.price}
            value={
              e
                ? `${cur(e.pricePerRoomMonth)} (${cur(e.pricePerRoomDay)} ${t.fig.perDay})`
                : t.unavailable
            }
            testId="offer-price"
          />
          <Figure name={t.fig.recommended} value={cur(q.recommendedPricePerRoomMonth)} />
          <Figure name={t.fig.breakEven} value={cur(q.breakEvenPricePerRoomMonth)} />
          <Figure name={t.fig.costPerRoom} value={czk(q.totals.costPerRoomMonthCzk)} />
          <Figure
            name={t.fig.revenue}
            value={`${cur(q.totals.revenueMonth)} / ${cur(q.totals.revenueYear)}`}
            testId="offer-revenue"
          />
          <Figure
            name={t.fig.result}
            value={
              e ? `${czk(e.resultAfterOverheadMonthCzk)} / ${czk(e.resultYearCzk)}` : t.unavailable
            }
            testId="offer-result-month"
          />
          <Figure
            name={t.fig.margin}
            value={e ? pctText(e.economicMarginPercent) : t.unavailable}
            testId="offer-margin"
          />
          <Figure
            name={t.fig.contribution}
            value={
              e
                ? `${czk(e.contributionMonthCzk)} (${pctText(e.contributionPercent)})`
                : t.unavailable
            }
          />
          <Figure name={t.fig.investment} value={czk(q.totals.investmentCzk)} />
          <Figure
            name={t.fig.payback}
            value={
              q.paybackMonths
                ? `${q.paybackMonths.replace('.', ',')} ${t.fig.months}`
                : t.unavailable
            }
          />
          <Figure name={t.fig.rooms} value={String(q.roomsTotal)} />
        </div>
        <p className="mt-3 text-xs text-stone-500">
          {t.methodology}: {q.methodology}
        </p>
      </Card>
      {q.warnings.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t.warnings}</h2>
          <ul className="list-disc pl-5 text-sm" data-testid="offer-warnings">
            {q.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.hotelsResult}</h2>
        <div className="flex flex-col gap-3" data-testid="offer-hotel-results">
          {q.hotels.map((h, i) => (
            <details key={i} className="text-sm">
              <summary className="cursor-pointer">
                <span className="font-medium">
                  {h.name} {h.count > 1 ? `× ${h.count}` : ''}
                </span>{' '}
                · {h.rooms} pok. · {t.direct}: {czk(h.directMonthCzk)} · {t.atGroup}:{' '}
                {czk(h.atGroupPrice?.resultMonthCzk)}
                {h.atGroupPrice?.loss && (
                  <span className="ml-1 font-medium text-red-700">({t.loss})</span>
                )}{' '}
                · {t.crates}: {h.cratesPerDelivery ?? t.unavailable}
              </summary>
              <CostTable lines={h.lines} />
            </details>
          ))}
          <div className="text-sm">
            <h3 className="font-medium">{t.central}</h3>
            <CostTable lines={q.central} />
          </div>
        </div>
      </Card>
      {q.comparison.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t.comparisonTitle}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="offer-comparison">
              <thead>
                <tr className="text-left text-xs text-stone-500">
                  <th className="py-1 pr-2">{t.fig.price}</th>
                  {scenarios.map((s) => (
                    <th key={s} className="py-1 pr-2">
                      {t.scenarios[s]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...new Set(q.comparison.map((c) => c.pricePerRoomMonth))].map((p) => (
                  <tr key={p} className="border-t border-stone-100">
                    <td className="py-1 pr-2">{cur(p)}</td>
                    {q.comparison
                      .filter((c) => c.pricePerRoomMonth === p)
                      .map((c) => (
                        <td key={c.scenario} className="py-1 pr-2">
                          {c.resultMonthCzk && c.economicMarginPercent
                            ? `${czk(c.resultMonthCzk)} · ${pctText(c.economicMarginPercent)}`
                            : t.unavailable}
                        </td>
                      ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.paramsTitle}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs" data-testid="offer-params">
            <tbody>
              {q.params.map((p) => (
                <tr key={p.key} className="border-t border-stone-100 align-top">
                  <td className="py-1 pr-2 font-medium">{p.label}</td>
                  <td className="py-1 pr-2 whitespace-nowrap">
                    {p.value === null ? t.unavailable : `${p.value} ${p.unit}`}
                  </td>
                  <td className="py-1 pr-2">
                    {t.origin[p.origin]} · {t.status[p.status]}
                  </td>
                  <td className="py-1 pr-2 text-stone-600">
                    {p.source}{' '}
                    {p.settingsHref && (
                      <Link className="underline" href={p.settingsHref}>
                        {t.toSettings}
                      </Link>
                    )}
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

function CostTable({ lines }: { lines: OfferQuote['central'] }) {
  return (
    <div className="overflow-x-auto">
      <table className="mt-1 w-full text-xs">
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} className="border-t border-stone-100 align-top">
              <td className="py-1 pr-2">
                {l.label}
                {l.estimated && <span className="ml-1 text-amber-700">({t.estimated})</span>}
              </td>
              <td className="py-1 pr-2 text-stone-600">{l.source}</td>
              <td className="py-1 text-right whitespace-nowrap">
                {l.amount === null ? t.unavailable : financeAmount(l.amount, 'CZK')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
