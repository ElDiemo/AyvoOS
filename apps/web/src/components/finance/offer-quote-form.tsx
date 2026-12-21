'use client';

import {
  OFFER_LABOUR_ACTIVITIES,
  OFFER_QUOTE_CURRENCIES,
  OFFER_SCENARIOS,
  OFFER_VALUE_STATES,
  offerQuoteRequestSchema,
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
/** The first column of the hotel rows: pinned to the left of the scrolling table. */
/** The hotel name: a fixed readable width (not `field`'s w-full, which a narrow table shrinks). */
const nameField = 'w-24 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm sm:w-44';
const stickyName =
  'sticky left-0 z-10 whitespace-nowrap bg-white px-1 py-1 shadow-[1px_0_0_0_#e7e5e4]';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
type Currency = (typeof OFFER_QUOTE_CURRENCIES)[number];
type Scenario = (typeof OFFER_SCENARIOS)[number];
type State = (typeof OFFER_VALUE_STATES)[number];
type Estimate = { value: string; source: string; status: State };
const ESTIMATE_KEYS = Object.keys(t.estimateLabels);
const COUNTRIES = [
  'AT',
  'BE',
  'CH',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'HR',
  'HU',
  'IE',
  'IS',
  'IT',
  'LI',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
];
const HOTEL_COLS = [
  'name',
  'city',
  'postalCode',
  'count',
  'rooms',
  'occupancyPercent',
  'guestsPerOccupiedRoom',
  'operatingDays',
  'deliveriesPerMonth',
  'returnsPerMonth',
  'historicalUnitsPerYear',
] as const;
type HotelCol = (typeof HOTEL_COLS)[number];
const HOTEL_LABEL: Record<HotelCol, string> = {
  name: t.col.name,
  city: t.col.city,
  postalCode: t.postal,
  count: t.col.count,
  rooms: t.col.rooms,
  occupancyPercent: t.col.occupancy,
  guestsPerOccupiedRoom: t.col.guests,
  operatingDays: t.col.days,
  deliveriesPerMonth: t.col.deliveries,
  returnsPerMonth: t.col.returns,
  historicalUnitsPerYear: t.col.historical,
};
type HotelRow = Record<HotelCol | 'countryCode' | 'siteCode', string> & {
  out: Estimate;
  ret: Estimate;
  joint: Estimate;
};
const emptyEstimate = (): Estimate => ({ value: '', source: '', status: 'ESTIMATED' });
const emptyHotel = (): HotelRow => ({
  name: '',
  countryCode: '',
  city: '',
  postalCode: '',
  siteCode: '',
  count: '1',
  rooms: '',
  occupancyPercent: '',
  guestsPerOccupiedRoom: '',
  operatingDays: '365',
  deliveriesPerMonth: '1',
  returnsPerMonth: '1',
  historicalUnitsPerYear: '',
  out: emptyEstimate(),
  ret: emptyEstimate(),
  joint: emptyEstimate(),
});
type Recipe = {
  ref: string;
  label: string;
  catalogProductCode: string;
  amount: string;
  currency: Currency;
  perLitres: string;
  source: string;
  status: State;
};
type Position = {
  key: string;
  label: string;
  recipeRef: string;
  LOW: string;
  MID: string;
  PLAN: string;
  HIGH: string;
  source: string;
  status: State;
};
const emptyRecipe = (): Recipe => ({
  ref: '',
  label: '',
  catalogProductCode: '',
  amount: '',
  currency: 'EUR',
  perLitres: '',
  source: '',
  status: 'ESTIMATED',
});
const emptyPosition = (): Position => ({
  key: '',
  label: '',
  recipeRef: '',
  LOW: '',
  MID: '',
  PLAN: '',
  HIGH: '',
  source: '',
  status: 'ESTIMATED',
});
const num = (v: string) => v.trim().replace(',', '.');
const czk = (v: string | null | undefined) => (v ? financeAmount(v, 'CZK') : t.unavailable);
const pctText = (v: string) => `${v.replace('.', ',')} %`;
const toEstimate = (e: Estimate) =>
  e.value.trim()
    ? { value: num(e.value), source: e.source.trim() || t.defaultSource, status: e.status }
    : null;

/**
 * The form's request generation: every request, edit, scenario switch and import takes the next
 * one, and only an answer of the latest one may touch the screen. Used only in event handlers and
 * after awaits, never during render (a holder, not a ref, so the row handlers stay lint-clean).
 */
function requestGeneration() {
  let n = 0;
  return { next: () => ++n, is: (g: number) => g === n };
}

/**
 * Finance → Kalkulace nabídky (doc 072). The basic screen: hotels (country, site, postal code,
 * rooms, occupancy …), currency, scenario, own price or target margin. "Pokročilé": the programme
 * (recipes with ONE price each, positions with norms), editable simulation estimates with their
 * source and state, transport per hotel and direction, and an optional JSON import. The inputs are
 * checked by the same contract as the API before anything is computed; a change clears the result.
 */
export function OfferQuoteForm({ sites }: { sites: string[] }) {
  const [hotels, setHotels] = useState<HotelRow[]>([emptyHotel()]);
  const [currency, setCurrency] = useState<Currency>('EUR');
  const [scenario, setScenario] = useState<Scenario>('PLAN');
  const [stress, setStress] = useState(false);
  const [stressValue, setStressValue] = useState('');
  const [mode, setMode] = useState<'TARGET' | 'MANUAL'>('TARGET');
  const [method, setMethod] = useState<'ECONOMIC' | 'CONTRIBUTION'>('ECONOMIC');
  const [manual, setManual] = useState('');
  const [margin, setMargin] = useState<Estimate>(emptyEstimate());
  const [compare, setCompare] = useState('');
  const [programCode, setProgramCode] = useState('');
  const [programLabel, setProgramLabel] = useState('');
  const [recipes, setRecipes] = useState<Recipe[]>([emptyRecipe()]);
  const [positions, setPositions] = useState<Position[]>([emptyPosition()]);
  const [estimates, setEstimates] = useState<Record<string, Estimate>>(() =>
    Object.fromEntries(ESTIMATE_KEYS.map((k) => [k, emptyEstimate()])),
  );
  const [labourMethod, setLabourMethod] = useState<'NORMATIVE' | 'CAPACITY'>('NORMATIVE');
  const [labourInputs, setLabourInputs] = useState<Record<string, Estimate>>(() =>
    Object.fromEntries(
      [...OFFER_LABOUR_ACTIVITIES, ...Object.keys(t.labourInputs)].map((k) => [k, emptyEstimate()]),
    ),
  );
  const [wc, setWc] = useState<Record<string, Estimate>>(() =>
    Object.fromEntries(Object.keys(t.wcInputs).map((k) => [k, emptyEstimate()])),
  );
  const [simMonths, setSimMonths] = useState('12');
  const [importText, setImportText] = useState('');
  const [result, setResult] = useState<OfferQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Every request, edit, scenario switch and import takes a new generation; an answer (or error)
  // of an older generation is dropped, so it never overwrites newer inputs, result or loading.
  const [generation] = useState(requestGeneration);
  function invalidate() {
    generation.next();
    setResult(null);
    setBusy(false);
  }

  function edit<T>(set: (v: T) => void, v: T) {
    set(v);
    invalidate();
  }
  const setHotel = (i: number, patch: Partial<HotelRow>) =>
    edit(
      setHotels,
      hotels.map((x, j) => (j === i ? { ...x, ...patch } : x)),
    );

  /** The request from the current fields, with the scenario and stress the caller intends. */
  function body({ scenario: s, stress }: { scenario: Scenario; stress: boolean }): OfferQuoteInput {
    const est: Record<string, unknown> = {};
    for (const k of ESTIMATE_KEYS) est[k] = toEstimate(estimates[k]!);
    est.targetMarginPercent = mode === 'TARGET' ? toEstimate(margin) : null;
    est.stressExchangesPerRoomMonth = stress
      ? toEstimate({ value: stressValue, source: t.stress, status: 'ESTIMATED' })
      : null;
    const usedPositions = positions.filter((p) => p.key.trim());
    est.program =
      programCode.trim() || usedPositions.length
        ? {
            code: programCode.trim().toUpperCase(),
            label: programLabel.trim() || programCode.trim(),
            recipes: recipes
              .filter((r) => r.ref.trim())
              .map((r) => ({
                ref: r.ref.trim(),
                label: r.label.trim() || r.ref.trim(),
                catalogProductCode: r.catalogProductCode.trim() || null,
                price: r.amount.trim()
                  ? {
                      amount: num(r.amount),
                      currency: r.currency,
                      perLitres: num(r.perLitres),
                      source: r.source.trim() || t.defaultSource,
                      status: r.status,
                    }
                  : null,
              })),
            products: usedPositions.map((p) => ({
              key: p.key.trim().toUpperCase(),
              label: p.label.trim() || p.key.trim(),
              recipeRef: p.recipeRef.trim(),
              normsMl: { LOW: num(p.LOW), MID: num(p.MID), PLAN: num(p.PLAN), HIGH: num(p.HIGH) },
              normsSource: p.source.trim() || t.defaultSource,
              normsStatus: p.status,
            })),
          }
        : null;
    return {
      currency,
      scenario: s,
      stress,
      pricing: {
        mode,
        method,
        manualPricePerRoomMonth: mode === 'MANUAL' ? num(manual) : null,
        comparePrices: compare
          .split(/[\s;]+/)
          .map(num)
          .filter(Boolean),
      },
      hotels: hotels.map((h) => ({
        name: h.name.trim(),
        countryCode: h.countryCode,
        city: h.city.trim() || null,
        postalCode: h.postalCode.trim() || null,
        count: Number(h.count),
        rooms: Number(h.rooms),
        occupancyPercent: num(h.occupancyPercent),
        guestsPerOccupiedRoom: num(h.guestsPerOccupiedRoom),
        operatingDays: Number(h.operatingDays),
        siteCode: h.siteCode || null,
        deliveriesPerMonth: Number(h.deliveriesPerMonth),
        returnsPerMonth: Number(h.returnsPerMonth),
        historicalUnitsPerYear: h.historicalUnitsPerYear.trim()
          ? Number(h.historicalUnitsPerYear)
          : null,
        transportOutboundEstimate: toEstimate(h.out),
        transportReturnEstimate: toEstimate(h.ret),
        transportJointEstimate: toEstimate(h.joint),
      })),
      estimates: est as OfferQuoteInput['estimates'],
      labour: {
        method: labourMethod,
        minutesPerExchange: Object.fromEntries(
          OFFER_LABOUR_ACTIVITIES.map((a) => [a, toEstimate(labourInputs[a]!)]),
        ) as never,
        ...(Object.fromEntries(
          Object.keys(t.labourInputs).map((k) => [k, toEstimate(labourInputs[k]!)]),
        ) as object),
      },
      workingCapital: Object.fromEntries(
        Object.keys(t.wcInputs).map((k) => [k, toEstimate(wc[k]!)]),
      ) as OfferQuoteInput['workingCapital'],
      simulationMonths: Number(simMonths),
    };
  }

  async function compute(intended: { scenario: Scenario; stress: boolean } = { scenario, stress }) {
    const gen = generation.next();
    setError(null);
    const b = body(intended);
    // The same contract as the API, before anything is computed.
    const check = offerQuoteRequestSchema.safeParse(b);
    if (!check.success) {
      setResult(null);
      setBusy(false);
      setError(
        `${t.invalid} ${[...new Set(check.error.issues.map((i) => i.message))].slice(0, 4).join(' ')}`,
      );
      return;
    }
    setResult(null);
    setBusy(true);
    try {
      const q = await apiSend('POST', 'admin/finance/offer-quote/preview', offerQuoteSchema, b);
      if (generation.is(gen)) setResult(q);
    } catch (err) {
      if (generation.is(gen))
        setError(err instanceof ClientApiError && err.status === 400 ? t.invalid : t.failed);
    } finally {
      if (generation.is(gen)) setBusy(false);
    }
  }

  function load() {
    // The whole import is checked by the API contract before any field changes; an invalid one
    // leaves the form and its result exactly as they were.
    let x: OfferQuoteInput;
    try {
      const parsed = offerQuoteRequestSchema.safeParse(JSON.parse(importText));
      if (!parsed.success) {
        setError(
          `${t.importInvalid} ${[...new Set(parsed.error.issues.map((i) => i.message))].slice(0, 4).join(' ')}`,
        );
        return;
      }
      x = parsed.data;
    } catch {
      setError(t.importInvalid);
      return;
    }
    const e = (v: unknown): Estimate =>
      v && typeof v === 'object' ? { ...(v as Estimate) } : emptyEstimate();
    setHotels(
      x.hotels.map((h) => ({
        name: h.name,
        countryCode: h.countryCode,
        city: h.city ?? '',
        postalCode: h.postalCode ?? '',
        siteCode: h.siteCode ?? '',
        count: String(h.count),
        rooms: String(h.rooms),
        occupancyPercent: h.occupancyPercent,
        guestsPerOccupiedRoom: h.guestsPerOccupiedRoom,
        operatingDays: String(h.operatingDays),
        deliveriesPerMonth: String(h.deliveriesPerMonth),
        returnsPerMonth: String(h.returnsPerMonth),
        historicalUnitsPerYear:
          h.historicalUnitsPerYear == null ? '' : String(h.historicalUnitsPerYear),
        out: e(h.transportOutboundEstimate),
        ret: e(h.transportReturnEstimate),
        joint: e(h.transportJointEstimate),
      })),
    );
    setCurrency(x.currency);
    setScenario(x.scenario ?? 'PLAN');
    setStress(x.stress ?? false);
    setStressValue(x.estimates?.stressExchangesPerRoomMonth?.value ?? '');
    setMode(x.pricing.mode);
    setMethod(x.pricing.method ?? 'ECONOMIC');
    setManual(x.pricing.manualPricePerRoomMonth ?? '');
    setMargin(e(x.estimates?.targetMarginPercent));
    setCompare((x.pricing.comparePrices ?? []).join(' '));
    const prog = x.estimates?.program;
    setProgramCode(prog?.code ?? '');
    setProgramLabel(prog?.label ?? '');
    setRecipes(
      prog?.recipes.map((r) => ({
        ref: r.ref,
        label: r.label,
        catalogProductCode: r.catalogProductCode ?? '',
        amount: r.price?.amount ?? '',
        currency: r.price?.currency ?? 'EUR',
        perLitres: r.price?.perLitres ?? '',
        source: r.price?.source ?? '',
        status: r.price?.status ?? 'ESTIMATED',
      })) ?? [emptyRecipe()],
    );
    setPositions(
      prog?.products.map((p) => ({
        key: p.key,
        label: p.label,
        recipeRef: p.recipeRef,
        ...p.normsMl,
        source: p.normsSource,
        status: p.normsStatus,
      })) ?? [emptyPosition()],
    );
    setEstimates(
      Object.fromEntries(
        ESTIMATE_KEYS.map((k) => [k, e((x.estimates as Record<string, unknown> | undefined)?.[k])]),
      ),
    );
    // Labour, working capital and the simulation length come only from the import: anything it
    // leaves out goes back to the contract's default, never kept from the previous offer.
    const lab = (x.labour ?? {}) as Record<string, unknown> & {
      minutesPerExchange?: Record<string, unknown>;
    };
    setLabourMethod(x.labour?.method ?? 'NORMATIVE');
    setLabourInputs(
      Object.fromEntries([
        ...OFFER_LABOUR_ACTIVITIES.map((a) => [a, e(lab.minutesPerExchange?.[a])]),
        ...Object.keys(t.labourInputs).map((k) => [k, e(lab[k])]),
      ]),
    );
    const wci = (x.workingCapital ?? {}) as Record<string, unknown>;
    setWc(Object.fromEntries(Object.keys(t.wcInputs).map((k) => [k, e(wci[k])])));
    setSimMonths(String(x.simulationMonths ?? 12));
    invalidate();
    setError(null);
  }

  const statusSelect = (value: State, onChange: (s: State) => void, aria: string) => (
    <select
      className={field}
      aria-label={aria}
      value={value}
      onChange={(e) => onChange(e.target.value as State)}
    >
      {OFFER_VALUE_STATES.map((s) => (
        <option key={s} value={s}>
          {t.statusOptions[s]}
        </option>
      ))}
    </select>
  );

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <form
          className="flex flex-col gap-3"
          data-testid="offer-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void compute();
          }}
        >
          <h2 className="text-sm font-semibold">{t.hotels}</h2>
          {/* The hotel name stays in view while the row scrolls sideways (owner review 2026-12-20);
              the scroll padding keeps a focused field from sliding under it. */}
          <div className="scroll-pl-32 overflow-x-auto sm:scroll-pl-52">
            <table className="w-full text-xs" data-testid="offer-hotels">
              <thead>
                <tr className="text-left text-stone-500">
                  <th className={`${stickyName} font-medium`}>{HOTEL_LABEL.name}</th>
                  <th className="px-1 py-1 font-medium">{t.col.country}</th>
                  <th className="px-1 py-1 font-medium">{t.site}</th>
                  {HOTEL_COLS.slice(1).map((c) => (
                    <th key={c} className="px-1 py-1 font-medium">
                      {HOTEL_LABEL[c]}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {hotels.map((h, i) => (
                  <tr key={i}>
                    <td className={stickyName}>
                      {/* The row number names the hotel even when a long name is cut. */}
                      <span
                        className="mr-1 inline-block w-4 text-right text-stone-500"
                        aria-hidden="true"
                        data-testid={`offer-hotel-row-${i + 1}`}
                      >
                        {i + 1}.
                      </span>
                      <input
                        className={nameField}
                        aria-label={`${HOTEL_LABEL.name} ${i + 1}`}
                        title={h.name}
                        value={h.name}
                        onChange={(e) => setHotel(i, { name: e.target.value })}
                      />
                    </td>
                    <td className="px-1 py-1">
                      <select
                        className={`${field} min-w-16`}
                        aria-label={`${t.col.country} ${i + 1}`}
                        value={h.countryCode}
                        onChange={(e) => setHotel(i, { countryCode: e.target.value })}
                      >
                        <option value="">–</option>
                        {COUNTRIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1 py-1">
                      <select
                        className={`${field} min-w-28`}
                        aria-label={`${t.site} ${i + 1}`}
                        value={h.siteCode}
                        onChange={(e) => setHotel(i, { siteCode: e.target.value })}
                      >
                        <option value="">{t.siteAuto}</option>
                        {sites.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    {HOTEL_COLS.slice(1).map((c) => (
                      <td key={c} className="px-1 py-1">
                        <input
                          className={`${field} ${c === 'city' ? 'min-w-28' : 'min-w-16'}`}
                          aria-label={`${HOTEL_LABEL[c]} ${i + 1}`}
                          value={h[c]}
                          onChange={(e) => setHotel(i, { [c]: e.target.value })}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className={label}>
              {t.currency}
              <select
                className={field}
                aria-label={t.currency}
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
                aria-label={t.mode}
                value={mode}
                onChange={(e) => edit(setMode, e.target.value as typeof mode)}
              >
                <option value="TARGET">{t.modeTarget}</option>
                <option value="MANUAL">{t.modeManual}</option>
              </select>
            </label>
            {mode === 'MANUAL' ? (
              <label className={label}>
                {t.manualPrice}
                <input
                  className={field}
                  inputMode="decimal"
                  aria-label={t.manualPrice}
                  value={manual}
                  onChange={(e) => edit(setManual, e.target.value)}
                />
              </label>
            ) : (
              <label className={label}>
                {t.targetMargin}
                <input
                  className={field}
                  inputMode="decimal"
                  aria-label={t.targetMargin}
                  value={margin.value}
                  onChange={(e) => edit(setMargin, { ...margin, value: e.target.value })}
                />
              </label>
            )}
            <label className={label}>
              {t.method}
              <select
                className={field}
                aria-label={t.method}
                value={method}
                onChange={(e) => edit(setMethod, e.target.value as typeof method)}
              >
                <option value="ECONOMIC">{t.methodEconomic}</option>
                <option value="CONTRIBUTION">{t.methodContribution}</option>
              </select>
            </label>
            <label className={label}>
              {t.comparePrices}
              <input
                className={field}
                aria-label={t.comparePrices}
                value={compare}
                onChange={(e) => edit(setCompare, e.target.value)}
              />
            </label>
            <label className={label}>
              {t.program}
              <input className={field} value={programLabel || programCode || '–'} readOnly />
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
                  checked={scenario === s && !stress}
                  onChange={() => {
                    // Recompute only what was already computed (or is being computed), with the
                    // whole intended state — never the stress flag of the previous render.
                    const recompute = result !== null || busy;
                    setScenario(s);
                    setStress(false);
                    invalidate();
                    if (recompute) void compute({ scenario: s, stress: false });
                  }}
                />
                {t.scenarios[s]}
              </label>
            ))}
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={stress}
                onChange={(e) => edit(setStress, e.target.checked)}
              />
              {t.stress}
            </label>
            {stress && (
              <input
                className={`${field} w-24`}
                aria-label={t.stressExchanges}
                value={stressValue}
                onChange={(e) => edit(setStressValue, e.target.value)}
              />
            )}
          </fieldset>

          <details className="text-sm" data-testid="offer-advanced">
            <summary className="cursor-pointer font-medium">{t.advanced}</summary>
            <p className="my-2 text-xs text-stone-500">{t.advancedHint}</p>

            <h3 className="mt-3 text-xs font-semibold">{t.program}</h3>
            <div className="grid grid-cols-2 gap-2 sm:w-1/2">
              <label className={label}>
                {t.programCode}
                <input
                  className={field}
                  aria-label={t.programCode}
                  value={programCode}
                  onChange={(e) => edit(setProgramCode, e.target.value)}
                />
              </label>
              <label className={label}>
                {t.programLabel}
                <input
                  className={field}
                  aria-label={t.programLabel}
                  value={programLabel}
                  onChange={(e) => edit(setProgramLabel, e.target.value)}
                />
              </label>
            </div>
            <h4 className="mt-2 text-xs font-medium">{t.recipes}</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="offer-recipes">
                <tbody>
                  {recipes.map((r, i) => (
                    <tr key={i}>
                      {(
                        [
                          'ref',
                          'label',
                          'catalogProductCode',
                          'amount',
                          'perLitres',
                          'source',
                        ] as const
                      ).map((k) => (
                        <td key={k} className="px-1 py-1">
                          <input
                            className={`${field} min-w-20`}
                            aria-label={`${t.r[k === 'catalogProductCode' ? 'catalog' : k]} (receptura ${i + 1})`}
                            placeholder={t.r[k === 'catalogProductCode' ? 'catalog' : k]}
                            value={r[k]}
                            onChange={(e) =>
                              edit(
                                setRecipes,
                                recipes.map((x, j) =>
                                  j === i ? { ...x, [k]: e.target.value } : x,
                                ),
                              )
                            }
                          />
                        </td>
                      ))}
                      <td className="px-1 py-1">
                        <select
                          className={field}
                          aria-label={`${t.r.currency} (receptura ${i + 1})`}
                          value={r.currency}
                          onChange={(e) =>
                            edit(
                              setRecipes,
                              recipes.map((x, j) =>
                                j === i ? { ...x, currency: e.target.value as Currency } : x,
                              ),
                            )
                          }
                        >
                          {OFFER_QUOTE_CURRENCIES.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1">
                        {statusSelect(
                          r.status,
                          (s) =>
                            edit(
                              setRecipes,
                              recipes.map((x, j) => (j === i ? { ...x, status: s } : x)),
                            ),
                          `${t.r.status} (receptura ${i + 1})`,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className={`${buttonClass.secondary} mt-1`}
              onClick={() => edit(setRecipes, [...recipes, emptyRecipe()])}
            >
              {t.addRecipe}
            </button>
            <h4 className="mt-2 text-xs font-medium">{t.positions}</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="offer-positions">
                <tbody>
                  {positions.map((p, i) => (
                    <tr key={i}>
                      {(
                        [
                          'key',
                          'label',
                          'recipeRef',
                          'LOW',
                          'MID',
                          'PLAN',
                          'HIGH',
                          'source',
                        ] as const
                      ).map((k) => {
                        const name =
                          k === 'key'
                            ? t.pcol.key
                            : k === 'label'
                              ? t.pcol.label
                              : k === 'recipeRef'
                                ? t.pcol.recipe
                                : k === 'source'
                                  ? t.r.source
                                  : t.scenarios[k];
                        return (
                          <td key={k} className="px-1 py-1">
                            <input
                              className={`${field} min-w-14`}
                              aria-label={`${name} (pozice ${i + 1})`}
                              placeholder={name}
                              value={p[k]}
                              onChange={(e) =>
                                edit(
                                  setPositions,
                                  positions.map((x, j) =>
                                    j === i ? { ...x, [k]: e.target.value } : x,
                                  ),
                                )
                              }
                            />
                          </td>
                        );
                      })}
                      <td className="px-1 py-1">
                        {statusSelect(
                          p.status,
                          (s) =>
                            edit(
                              setPositions,
                              positions.map((x, j) => (j === i ? { ...x, status: s } : x)),
                            ),
                          `${t.r.status} (pozice ${i + 1})`,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              type="button"
              className={`${buttonClass.secondary} mt-1`}
              onClick={() => edit(setPositions, [...positions, emptyPosition()])}
            >
              {t.addPosition}
            </button>

            <h3 className="mt-4 text-xs font-semibold">{t.estimatesTitle}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="offer-estimates">
                <tbody>
                  {ESTIMATE_KEYS.map((k) => (
                    <tr key={k} className="border-t border-stone-100">
                      <td className="py-1 pr-2">{t.estimateLabels[k]}</td>
                      <td className="py-1 pr-2">
                        <input
                          className={`${field} w-28`}
                          aria-label={t.estimateLabels[k]}
                          value={estimates[k]!.value}
                          onChange={(e) =>
                            edit(setEstimates, {
                              ...estimates,
                              [k]: { ...estimates[k]!, value: e.target.value },
                            })
                          }
                        />
                      </td>
                      <td className="py-1 pr-2">
                        {statusSelect(
                          estimates[k]!.status,
                          (s) =>
                            edit(setEstimates, {
                              ...estimates,
                              [k]: { ...estimates[k]!, status: s },
                            }),
                          `${t.r.status} ${t.estimateLabels[k]}`,
                        )}
                      </td>
                      <td className="py-1">
                        <input
                          className={field}
                          aria-label={`${t.r.source} ${t.estimateLabels[k]}`}
                          placeholder={t.r.source}
                          value={estimates[k]!.source}
                          onChange={(e) =>
                            edit(setEstimates, {
                              ...estimates,
                              [k]: { ...estimates[k]!, source: e.target.value },
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="mt-4 text-xs font-semibold">{t.labourTitle}</h3>
            <label className={`${label} sm:w-1/2`}>
              {t.labourMethod}
              <select
                className={field}
                aria-label={t.labourMethod}
                value={labourMethod}
                onChange={(e) => edit(setLabourMethod, e.target.value as typeof labourMethod)}
              >
                <option value="NORMATIVE">{t.labourNormative}</option>
                <option value="CAPACITY">{t.labourCapacity}</option>
              </select>
            </label>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="offer-labour-inputs">
                <tbody>
                  {[
                    ...(labourMethod === 'CAPACITY'
                      ? OFFER_LABOUR_ACTIVITIES.map((a) => [a, `${t.activities[a]} (${t.minutes})`])
                      : []),
                    ...Object.entries(t.labourInputs).filter(
                      ([k]) =>
                        labourMethod === 'CAPACITY' ||
                        k === 'adminMonthCzk' ||
                        k === 'managementMonthCzk',
                    ),
                  ].map(([k, name]) => (
                    <tr key={k} className="border-t border-stone-100">
                      <td className="py-1 pr-2">{name}</td>
                      <td className="py-1 pr-2">
                        <input
                          className={`${field} w-28`}
                          aria-label={name}
                          value={labourInputs[k!]!.value}
                          onChange={(e) =>
                            edit(setLabourInputs, {
                              ...labourInputs,
                              [k!]: { ...labourInputs[k!]!, value: e.target.value },
                            })
                          }
                        />
                      </td>
                      <td className="py-1">
                        <input
                          className={field}
                          aria-label={`${t.r.source} ${name}`}
                          placeholder={t.r.source}
                          value={labourInputs[k!]!.source}
                          onChange={(e) =>
                            edit(setLabourInputs, {
                              ...labourInputs,
                              [k!]: { ...labourInputs[k!]!, source: e.target.value },
                            })
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3 className="mt-4 text-xs font-semibold">{t.wcTitle}</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              {Object.entries(t.wcInputs).map(([k, name]) => (
                <label key={k} className={label}>
                  {name}
                  <input
                    className={field}
                    aria-label={name}
                    value={wc[k]!.value}
                    onChange={(e) =>
                      edit(setWc, { ...wc, [k]: { ...wc[k]!, value: e.target.value } })
                    }
                  />
                  <input
                    className={field}
                    aria-label={`${t.r.source} ${name}`}
                    placeholder={t.r.source}
                    value={wc[k]!.source}
                    onChange={(e) =>
                      edit(setWc, { ...wc, [k]: { ...wc[k]!, source: e.target.value } })
                    }
                  />
                </label>
              ))}
              <label className={label}>
                {t.simMonths}
                <input
                  className={field}
                  aria-label={t.simMonths}
                  inputMode="numeric"
                  value={simMonths}
                  onChange={(e) => edit(setSimMonths, e.target.value)}
                />
              </label>
            </div>

            <h3 className="mt-4 text-xs font-semibold">{t.transportTitle}</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="offer-transport">
                <tbody>
                  {hotels.map((h, i) =>
                    (['out', 'ret', 'joint'] as const).map((d) => {
                      const name = d === 'out' ? t.tOut : d === 'ret' ? t.tRet : t.tJoint;
                      return (
                        <tr key={`${i}-${d}`} className="border-t border-stone-100">
                          <td className="py-1 pr-2">
                            {h.name || `${t.col.name} ${i + 1}`} – {name}
                          </td>
                          <td className="py-1 pr-2">
                            <input
                              className={`${field} w-28`}
                              aria-label={`${name} ${i + 1}`}
                              value={h[d].value}
                              onChange={(e) =>
                                setHotel(i, { [d]: { ...h[d], value: e.target.value } })
                              }
                            />
                          </td>
                          <td className="py-1">
                            <input
                              className={field}
                              aria-label={`${t.r.source} ${name} ${i + 1}`}
                              placeholder={t.r.source}
                              value={h[d].source}
                              onChange={(e) =>
                                setHotel(i, { [d]: { ...h[d], source: e.target.value } })
                              }
                            />
                          </td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>

            <label className={`${label} mt-4`}>
              {t.importLabel}
              <textarea
                className={`${field} h-20 font-mono`}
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
          {t.trust[q.trust]} · {q.stress ? t.stress : t.scenarios[q.scenario]}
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
            value={
              q.totals.revenueMonth
                ? `${cur(q.totals.revenueMonth)} / ${cur(q.totals.revenueYear)}`
                : t.unavailable
            }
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
                · {h.rooms} pok.{h.siteCode ? ` · ${h.siteCode}` : ''} · {t.direct}:{' '}
                {czk(h.directMonthCzk)} · {t.atGroup}: {czk(h.atGroupPrice?.resultMonthCzk)}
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
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.labourTitle}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="offer-labour">
          <Figure
            name={t.res.hours}
            value={q.labour.hoursMonth?.replace('.', ',') ?? t.unavailable}
          />
          <Figure name={t.res.fte} value={q.labour.fte?.replace('.', ',') ?? t.unavailable} />
          <Figure
            name={t.res.utilisation}
            value={
              q.labour.utilisationPercent ? pctText(q.labour.utilisationPercent) : t.unavailable
            }
          />
          <Figure name={t.res.perBottle} value={czk(q.labour.costPerBottleCzk)} />
          <Figure name={t.res.production} value={czk(q.labour.productionEmployeeCzk)} />
          <Figure name={t.res.external} value={czk(q.labour.externalCzk)} />
          <Figure name={t.res.ownerEconomic} value={czk(q.labour.ownerEconomicCzk)} />
          <Figure name={t.res.ownerCash} value={czk(q.labour.ownerCashCzk)} />
          <Figure name={t.res.admin} value={czk(q.labour.adminCzk)} />
          <Figure name={t.res.management} value={czk(q.labour.managementCzk)} />
          <Figure name={t.res.totalEconomic} value={czk(q.labour.totalEconomicCzk)} />
          <Figure name={t.res.totalCash} value={czk(q.labour.totalCashCzk)} />
          <Figure
            name={t.res.operatingCash}
            value={czk(q.operatingCashMonthCzk)}
            testId="offer-operating-cash"
          />
          <Figure
            name={t.res.paidCosts}
            value={czk(q.paidCostsMonthCzk)}
            testId="offer-paid-costs"
          />
        </div>
        {q.labour.method === 'CAPACITY' && (
          <p className="mt-2 text-xs text-stone-500" data-testid="offer-labour-hint">
            {t.res.labourHint}
          </p>
        )}
      </Card>
      <Card>
        <h2 className="mb-2 text-sm font-semibold">{t.wcTitle}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="offer-wc">
          <Figure name={t.res.receivables} value={czk(q.workingCapital.receivablesCzk)} />
          <Figure name={t.res.payables} value={czk(q.workingCapital.payablesCzk)} />
          <Figure name={t.res.stock} value={czk(q.workingCapital.stockCzk)} />
          <Figure name={t.res.reserve} value={czk(q.workingCapital.operatingReserveCzk)} />
          <Figure name={t.res.costsInTerm} value={czk(q.workingCapital.costsInCustomerTermCzk)} />
          <Figure name={t.res.supplierCredit} value={czk(q.workingCapital.supplierCreditCzk)} />
          <Figure
            name={t.res.stockPaid}
            value={czk(q.workingCapital.stockPaidBeforeFirstPaymentCzk)}
          />
          <Figure
            name={t.res.cashBefore}
            value={czk(q.workingCapital.cashBeforeFirstPaymentCzk)}
            testId="offer-cash-before"
          />
        </div>
        <p className="mt-2 text-xs text-stone-500">{t.res.partial}</p>
        <ul
          className="mt-1 list-disc pl-5 text-xs text-stone-500"
          data-testid="offer-cash-assumptions"
        >
          {q.workingCapital.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </Card>
      {q.simulation.length > 0 && (
        <Card>
          <h2 className="mb-2 text-sm font-semibold">{t.simTitle}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs" data-testid="offer-simulation">
              <thead>
                <tr className="text-left text-stone-500">
                  {Object.values(t.sim).map((h) => (
                    <th key={h} className="py-1 pr-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.simulation.map((m) => (
                  <tr key={m.month} className="border-t border-stone-100">
                    <td className="py-1 pr-2">{m.month}</td>
                    <td className="py-1 pr-2">{m.deliveredBottles}</td>
                    <td className="py-1 pr-2">{m.consumedBottles.replace('.', ',')}</td>
                    <td className="py-1 pr-2">{m.stockEndBottles.replace('.', ',')}</td>
                    <td className="py-1 pr-2">{m.returnedBottles.replace('.', ',')}</td>
                    <td className="py-1 pr-2">{m.washedBottles.replace('.', ',')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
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
        {q.notes.length > 0 && (
          <>
            <h3 className="mt-3 text-xs font-semibold">{t.notes}</h3>
            <ul className="list-disc pl-5 text-xs" data-testid="offer-notes">
              {q.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </>
        )}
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
