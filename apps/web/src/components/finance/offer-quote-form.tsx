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
import { useEffect, useState } from 'react';
import { financeAmount } from '@/components/finance/finance-format';
import {
  DEMO_EDITED_SOURCE,
  DEMO_HOLDERS,
  DEMO_SOURCE,
  demoHoldersEstimate,
  stockholmDemo,
  type DemoHolders,
} from '@/components/finance/offer-quote-demo';
import { buttonClass, Card } from '@/components/ui';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { apiSend, ClientApiError } from '@/lib/client-api';

const ECONOMICS = '/finance/settings/economics';
const field = 'w-full min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
/** A plain black-and-white tab-like choice (radio) — the same look everywhere on the page. */
const choice =
  'flex cursor-pointer items-center gap-1 rounded-md border border-stone-300 px-2 py-1 text-sm has-[:checked]:border-stone-900 has-[:checked]:font-medium';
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
/** The contract's range of deliveries / returns per month (1–31): a choice, never typed. */
const PER_MONTH = Array.from({ length: 31 }, (_, i) => String(i + 1));
/** The hotel fields shown in a place's detail (the basics stay in its short row). */
const DETAIL_COLS = [
  'city',
  'postalCode',
  'count',
  'occupancyPercent',
  'guestsPerOccupiedRoom',
  'operatingDays',
  'historicalUnitsPerYear',
] as const;
type HotelCol =
  (typeof DETAIL_COLS)[number] | 'name' | 'rooms' | 'deliveriesPerMonth' | 'returnsPerMonth';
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
  /** Returns follow the deliveries unless set apart in the detail (both are billed as before). */
  returnsDiffer: boolean;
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
  deliveriesPerMonth: '',
  returnsPerMonth: '',
  returnsDiffer: false,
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
 * A changed value: a demo source no longer describes it, so it becomes "upraveno"; any other
 * source (typed by hand, imported) stays as given.
 */
const changed = <T extends { source: string }>(x: T, patch: Partial<T>): T => ({
  ...x,
  ...patch,
  source: x.source.startsWith(DEMO_SOURCE) ? DEMO_EDITED_SOURCE : x.source,
});
/** "a, b a c" — a Czech list for one sentence. */
const czList = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} a ${xs.at(-1)}`;
/** The simulation estimates in small groups of Pokročilé (a missing one opens only its group). */
export const ESTIMATE_GROUPS: Record<string, string[]> = {
  bottles: [
    'bottleMl',
    'residualPercent',
    'fillLossPercent',
    'crateCapacity',
    'crateRoundsInCirculation',
    'setsInCirculation',
  ],
  ops: [
    'labourPerExchangeCzk',
    'washingTechPerExchangeCzk',
    'damagePerExchangeCzk',
    'otherOpsPerRoomMonthCzk',
    'inboundFreightPerRoomMonthCzk',
    'hotelFixedMonthCzk',
  ],
  equipment: [
    'bottleCzk',
    'pumpCzk',
    'labelCzk',
    'crateCzk',
    'holderCzk',
    'holdersPerRoom',
    'brandingPerHotelCzk',
    'installationPerRoomCzk',
    'paybackMonths',
  ],
  commercial: [
    'centralOverheadMonthCzk',
    'commercialReservePercent',
    'commissionPercent',
    'priceStep',
    'fxCzkPerEur',
    'fxCzkPerSek',
  ],
};
/** The input (and its group in Pokročilé) a result parameter is entered in, by its key. */
export function inputOfParam(key: string): { id: string; group: string } {
  if (key === 'program') return { id: 'offer-program-code', group: 'program' };
  if (key === 'labour.minutes') return { id: 'offer-labour-method', group: 'labour' };
  if (key.startsWith('labour.')) {
    const k = Object.keys(t.labourInputs).find((x) => x.startsWith(key.slice(7)));
    return { id: k ? `offer-labour-${k}` : 'offer-labour-method', group: 'labour' };
  }
  const group = Object.keys(ESTIMATE_GROUPS).find((g) => ESTIMATE_GROUPS[g]!.includes(key));
  return group ? { id: `offer-est-${key}`, group } : { id: 'offer-advanced-summary', group: '' };
}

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
 * Finance → Kalkulace nabídky (doc 072). "Začít znovu" starts a fresh form (nothing is stored, so
 * there is nothing else to clear); an answer of the old form never reaches the new one.
 */
/** What Nastavení ekonomiky holds today: programmes in force and the values set (hints only). */
export type OfferSettings = {
  programs: { code: string; label: string; positions: number }[];
  values: Record<string, { value: string; unit: string }>;
};
const NO_SETTINGS: OfferSettings = { programs: [], values: {} };

export function OfferQuoteForm({
  sites,
  settings = NO_SETTINGS,
}: {
  sites: string[];
  settings?: OfferSettings;
}) {
  const [run, setRun] = useState(0);
  return (
    <OfferQuoteFormInner
      key={run}
      sites={sites}
      settings={settings}
      onReset={() => setRun((r) => r + 1)}
    />
  );
}

/**
 * The simple start (owner 2026-12-21): one place with only country, rooms and deliveries per
 * month, the currency, the programme and a target margin or own price; everything else in a
 * place's detail or in "Pokročilé" (programme, estimates with their source and state, labour,
 * working capital, transport, JSON import). Missing inputs are never filled in by the page: it names
 * the next one and opens it. The Stockholm demo loads synthetic, labelled estimates through the same
 * contract as an import and computes with the same submit. A change clears the result.
 */
function OfferQuoteFormInner({
  sites,
  settings,
  onReset,
}: {
  sites: string[];
  settings: OfferSettings;
  onReset: () => void;
}) {
  /**
   * The programme of Nastavení ekonomiky the offer uses (a programme typed here — the demo, an
   * import, Pokročilé — wins for this preview). Only one in force: it is the offer's programme.
   */
  const [settingsProgram, setSettingsProgram] = useState(
    settings.programs.length === 1 ? settings.programs[0]!.code : '',
  );
  /** "z nastavení: 1 ks/pokoj" — what an empty field of Pokročilé means. */
  const fromSettings = (key: string) => {
    const v = settings.values[key];
    return v ? t.fromSettings(`${v.value.replace('.', ',')} ${v.unit}`) : undefined;
  };
  const [hotels, setHotels] = useState<HotelRow[]>([emptyHotel()]);
  const [openHotels, setOpenHotels] = useState<number[]>([]);
  const [currency, setCurrency] = useState<Currency>('EUR');
  const [scenario, setScenario] = useState<Scenario>('PLAN');
  const [stress, setStress] = useState(false);
  const [stressValue, setStressValue] = useState('');
  const [mode, setMode] = useState<'TARGET' | 'MANUAL'>('TARGET');
  const [method, setMethod] = useState<'ECONOMIC' | 'CONTRIBUTION'>('ECONOMIC');
  const [manual, setManual] = useState('');
  const [margin, setMargin] = useState<Estimate>(emptyEstimate());
  const [compare, setCompare] = useState('');
  /**
   * The own price and compared prices typed for another currency: never carried over as a number
   * of the new currency (no conversion here), but kept for the way back.
   */
  const [priceDrafts, setPriceDrafts] = useState<
    Partial<Record<Currency, { manual: string; compare: string }>>
  >({});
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
  /** "Před výpočtem doplňte": shown from the current fields, so it ends once they are filled. */
  const [missingShown, setMissingShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /** The open groups of Pokročilé: a missing input opens exactly its own group. */
  const [groups, setGroups] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /** The form holds the demo (its SIMULACE banner); its holders are the field's own value. */
  const [demo, setDemo] = useState(false);
  /** Something typed or imported by hand: the demo never replaces it without a confirmation. */
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState<'demo' | 'reset' | null>(null);
  // Every request, edit, scenario switch and import takes a new generation; an answer (or error)
  // of an older generation is dropped, so it never overwrites newer inputs, result or loading.
  const [generation] = useState(requestGeneration);
  // A new result comes only from an explicit action (Spočítat, the demo, its holders, a scenario):
  // its summary is brought into view at once; typing clears the result, so it never jumps.
  useEffect(() => {
    if (result) document.getElementById('offer-result')?.scrollIntoView({ block: 'start' });
  }, [result]);
  function invalidate() {
    generation.next();
    setResult(null);
    setBusy(false);
  }

  function edit<T>(set: (v: T) => void, v: T) {
    set(v);
    setDirty(true);
    setConfirm(null);
    invalidate();
  }
  const setHotel = (i: number, patch: Partial<HotelRow>) =>
    edit(
      setHotels,
      hotels.map((x, j) => (j === i ? { ...x, ...patch } : x)),
    );
  const toggleHotel = (i: number, open?: boolean) =>
    setOpenHotels((o) =>
      (open ?? !o.includes(i)) ? [...o.filter((x) => x !== i), i] : o.filter((x) => x !== i),
    );

  /** Opens what holds the input (a place's detail, Pokročilé, the options) and focuses it. */
  function goTo(id: string, where: { hotel?: number; group?: string; options?: boolean } = {}) {
    if (where.hotel !== undefined) toggleHotel(where.hotel, true);
    if (where.group) {
      setAdvancedOpen(true);
      setGroups((g) => (g.includes(where.group!) ? g : [...g, where.group!]));
    }
    if (where.options) setOptionsOpen(true);
    setTimeout(() => {
      const el = document.getElementById(id) ?? document.getElementById('offer-labour-method');
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
    }, 0);
  }

  /** What the contract needs before anything is computed, in the order of the screen. */
  const required: { key: string; text: string; go: () => void }[] = [];
  hotels.forEach((h, i) => {
    const of = hotels.length > 1 ? ` ${t.ofHotel(i + 1)}` : '';
    const need = (key: string, empty: boolean, where: { hotel?: number } = {}) => {
      if (empty)
        required.push({
          key: `${key}-${i}`,
          text: `${t.missingLabels[key]}${of}`,
          go: () => goTo(`offer-${key}-${i}`, where),
        });
    };
    need('countryCode', !h.countryCode);
    need('rooms', !h.rooms.trim());
    need('deliveriesPerMonth', !h.deliveriesPerMonth);
    need('occupancyPercent', !h.occupancyPercent.trim(), { hotel: i });
    need('guestsPerOccupiedRoom', !h.guestsPerOccupiedRoom.trim(), { hotel: i });
    need('operatingDays', !h.operatingDays.trim(), { hotel: i });
    need('returnsPerMonth', h.returnsDiffer && !h.returnsPerMonth, { hotel: i });
  });
  if (mode === 'MANUAL' && !manual.trim())
    required.push({ key: 'manual', text: t.missingLabels.manual!, go: () => goTo('offer-manual') });
  if (mode === 'TARGET' && !margin.value.trim() && !settings.values.targetMarginPercent)
    required.push({ key: 'margin', text: t.missingLabels.margin!, go: () => goTo('offer-margin') });
  /**
   * The typed programme is the one sent when it has a code — or, without one, when no saved
   * programme is chosen (then the request is refused as incomplete, never sent half-made). Without
   * a code and with a saved programme chosen explicitly, the typed rows stay in the fields, shown
   * as unused, and only the chosen programme is computed (the screen shows the select then).
   */
  const usedPositions = positions.filter((p) => p.key.trim());
  const typedActive = !!programCode.trim() || (usedPositions.length > 0 && !settingsProgram);
  // Without a programme the API still answers, but only "neúplná" — named after the contract's needs.
  const steps = [
    ...required,
    ...(programCode.trim() || settingsProgram
      ? []
      : [
          {
            key: 'program',
            text: t.missingLabels.program!,
            go: () => goTo('offer-program-code', { group: 'program' }),
          },
        ]),
  ];

  /** The request from the current fields, with the scenario and stress the caller intends. */
  function body({ scenario: s, stress }: { scenario: Scenario; stress: boolean }): OfferQuoteInput {
    const est: Record<string, unknown> = {};
    for (const k of ESTIMATE_KEYS) est[k] = toEstimate(estimates[k]!);
    est.targetMarginPercent = mode === 'TARGET' ? toEstimate(margin) : null;
    est.stressExchangesPerRoomMonth = stress
      ? toEstimate({ value: stressValue, source: t.stress, status: 'ESTIMATED' })
      : null;
    est.program = typedActive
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
      // A programme typed here (estimates.program) wins; else the chosen one of the settings —
      // sent only when chosen, so a Finance unit without the settings still accepts the request.
      ...(!est.program && settingsProgram ? { programCode: settingsProgram } : {}),
      hotels: hotels.map((h, i) => ({
        // The name is optional on the screen; the contract names every place.
        name: h.name.trim() || `${t.placeDefault} ${i + 1}`,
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
        returnsPerMonth: Number(h.returnsDiffer ? h.returnsPerMonth : h.deliveriesPerMonth),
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

  /**
   * The one submit: checks the request by the API contract, then asks the API. `given` is the
   * request of fields just set in this event (the demo, its holders), which this render's state
   * does not show yet.
   */
  async function compute(
    intended: { scenario: Scenario; stress: boolean } = { scenario, stress },
    given?: OfferQuoteInput,
    /** Only the freshly loaded demo: its own fields, complete by construction. */
    { demoLoad = false } = {},
  ) {
    const gen = generation.next();
    setError(null);
    setConfirm(null);
    setMissingShown(false);
    if (!demoLoad && required.length) {
      setResult(null);
      setBusy(false);
      setMissingShown(true);
      required[0]!.go();
      return;
    }
    const b = given ?? body(intended);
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

  /** Every field from a checked request (an import or the demo); nothing kept from before. */
  function apply(x: OfferQuoteInput) {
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
        returnsDiffer: h.returnsPerMonth !== h.deliveriesPerMonth,
        historicalUnitsPerYear:
          h.historicalUnitsPerYear == null ? '' : String(h.historicalUnitsPerYear),
        out: e(h.transportOutboundEstimate),
        ret: e(h.transportReturnEstimate),
        joint: e(h.transportJointEstimate),
      })),
    );
    setOpenHotels([]);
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
    // The settings' programme comes only from the request itself: never kept from the previous
    // offer (a typed programme still wins; none = the step asks for one, never a silent A).
    setSettingsProgram(x.programCode ?? '');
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
    setPriceDrafts({});
    invalidate();
    setError(null);
    setMissingShown(false);
    setConfirm(null);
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
    // A programme of the settings that is not in force today: the import is refused as a whole —
    // unless the import types its own programme, which wins (the contract); the ignored code is
    // then not kept in the choice either.
    const known = !x.programCode || settings.programs.some((p) => p.code === x.programCode);
    if (!known && !x.estimates?.program) {
      setError(t.importProgramUnknown(x.programCode!));
      return;
    }
    apply(known ? x : { ...x, programCode: null });
    setDemo(false);
    setDirty(true);
  }

  /** The Stockholm demo: the same contract and the same submit, never over unsaved typing. */
  function loadDemo(holders: DemoHolders) {
    const x = offerQuoteRequestSchema.parse(stockholmDemo(holders));
    apply(x);
    setDemo(true);
    setDirty(false);
    void compute({ scenario: x.scenario, stress: x.stress }, x, { demoLoad: true });
  }

  /**
   * The demo's holders: the current fields with only the holders changed, computed again — with
   * the same checks as the button (an edited demo may lack a price after a currency change).
   */
  function setDemoHolders(holders: DemoHolders) {
    const value = demoHoldersEstimate(holders);
    setEstimates({ ...estimates, holdersPerRoom: value });
    invalidate();
    const b = body({ scenario, stress });
    (b.estimates as Record<string, unknown>).holdersPerRoom = value;
    void compute({ scenario, stress }, b);
  }
  /** The holders the calculation uses now: the field itself, never a copy of the last choice. */
  const holdersNow = estimates.holdersPerRoom!.value.trim();
  const ownHolders = !(DEMO_HOLDERS as readonly string[]).includes(holdersNow);
  /** Prices kept for other currencies (for the way back), named under the price. */
  const keptFor = (Object.keys(priceDrafts) as Currency[]).filter(
    (c) => c !== currency && (priceDrafts[c]!.manual.trim() || priceDrafts[c]!.compare.trim()),
  );

  /** One group of Pokročilé, closed until opened (by hand or by a missing input). */
  const group = (key: string, children: React.ReactNode) => (
    <details
      key={key}
      className="mt-2 rounded-md border border-stone-200 px-2 py-1"
      open={groups.includes(key)}
      onToggle={(e) => {
        const open = e.currentTarget.open;
        setGroups((g) => (open ? (g.includes(key) ? g : [...g, key]) : g.filter((x) => x !== key)));
      }}
      data-testid={`offer-group-${key}`}
    >
      <summary className="cursor-pointer text-xs font-semibold">{t.groups[key]}</summary>
      <div className="mt-2">{children}</div>
    </details>
  );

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

  const hotelInput = (i: number, c: HotelCol, extra = '') => (
    <label key={c} className={label}>
      {HOTEL_LABEL[c]}
      <input
        id={`offer-${c}-${i}`}
        className={`${field} ${extra}`}
        inputMode={c === 'name' || c === 'city' || c === 'postalCode' ? undefined : 'decimal'}
        aria-label={`${HOTEL_LABEL[c]} ${i + 1}`}
        value={hotels[i]![c]}
        onChange={(e) => setHotel(i, { [c]: e.target.value })}
      />
    </label>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex scroll-mt-20 flex-wrap items-center gap-2" id="offer-inputs">
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => (dirty ? setConfirm('demo') : loadDemo('1'))}
        >
          {t.demo}
        </button>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => (dirty ? setConfirm('reset') : onReset())}
        >
          {t.reset}
        </button>
      </div>
      {confirm && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-md border border-stone-900 bg-white p-3 text-sm"
          role="alertdialog"
          aria-label={confirm === 'demo' ? t.confirmDemo : t.confirmReset}
          data-testid="offer-confirm"
        >
          <span className="font-medium">{confirm === 'demo' ? t.confirmDemo : t.confirmReset}</span>
          <button
            type="button"
            className={buttonClass.primary}
            onClick={() => (confirm === 'demo' ? loadDemo('1') : onReset())}
          >
            {confirm === 'demo' ? t.confirmYes : t.confirmResetYes}
          </button>
          <button type="button" className={buttonClass.secondary} onClick={() => setConfirm(null)}>
            {t.confirmNo}
          </button>
        </div>
      )}
      {demo && (
        <div
          className="flex flex-col gap-2 rounded-md border-2 border-stone-900 bg-white p-3 text-sm"
          data-testid="offer-demo"
        >
          <p>
            <span className="mr-2 rounded bg-stone-900 px-1.5 py-0.5 text-xs font-bold tracking-wide text-white">
              {t.demoBadge}
            </span>
            {dirty ? t.demoTextEdited : t.demoText}
          </p>
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="mb-1 text-xs font-medium">{t.demoHolders}</legend>
            {DEMO_HOLDERS.map((h) => (
              <label key={h} className={choice}>
                <input
                  type="radio"
                  name="demo-holders"
                  checked={holdersNow === h}
                  onChange={() => setDemoHolders(h)}
                />
                {t.demoHoldersOption(h)}
              </label>
            ))}
            {ownHolders && (
              <label className={choice}>
                <input type="radio" name="demo-holders" checked readOnly />
                {t.demoHoldersOwn(holdersNow)}
              </label>
            )}
          </fieldset>
        </div>
      )}
      <Card>
        <form
          className="flex min-w-0 flex-col gap-3"
          data-testid="offer-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void compute();
          }}
        >
          <h2 className="text-sm font-semibold">{t.basics}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className={label}>
              {t.currency}
              <select
                className={field}
                aria-label={t.currency}
                value={currency}
                onChange={(e) => {
                  // An amount is never re-read in another currency: the new one asks for its own
                  // price; the old one's typing is kept for the way back.
                  const next = e.target.value as Currency;
                  setPriceDrafts({ ...priceDrafts, [currency]: { manual, compare } });
                  setManual(priceDrafts[next]?.manual ?? '');
                  setCompare(priceDrafts[next]?.compare ?? '');
                  edit(setCurrency, next);
                }}
              >
                {OFFER_QUOTE_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <fieldset className="col-span-2 flex min-w-0 flex-col gap-1">
              <legend className="mb-1 text-xs font-medium">{t.mode}</legend>
              <div className="flex flex-wrap items-center gap-2">
                {(['TARGET', 'MANUAL'] as const).map((m) => (
                  <label key={m} className={choice}>
                    <input
                      type="radio"
                      name="price-mode"
                      checked={mode === m}
                      onChange={() => edit(setMode, m)}
                    />
                    {m === 'TARGET' ? t.modeTarget : t.modeManual}
                  </label>
                ))}
                <span className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:flex-1">
                  {mode === 'MANUAL' ? (
                    <input
                      id="offer-manual"
                      className={`${field} flex-1`}
                      inputMode="decimal"
                      aria-label={t.manualPrice}
                      value={manual}
                      onChange={(e) => edit(setManual, e.target.value)}
                    />
                  ) : (
                    <input
                      id="offer-margin"
                      className={`${field} flex-1`}
                      inputMode="decimal"
                      aria-label={t.targetMargin}
                      placeholder={fromSettings('targetMarginPercent')}
                      value={margin.value}
                      onChange={(e) => edit(setMargin, { ...margin, value: e.target.value })}
                    />
                  )}
                  <span className="text-sm whitespace-nowrap" data-testid="offer-price-unit">
                    {mode === 'MANUAL' ? t.perRoomMonth(currency) : '%'}
                  </span>
                </span>
              </div>
            </fieldset>
          </div>
          {keptFor.length > 0 && (
            <p className="text-xs text-stone-600" data-testid="offer-price-kept">
              {t.priceKept(keptFor.join(', '), currency)}
            </p>
          )}
          <div className="flex flex-col gap-1 text-sm" data-testid="offer-program">
            <span className="text-xs font-medium">{t.program}</span>
            {programCode.trim() ? (
              <p className="flex flex-wrap items-center gap-2">
                <span>
                  {t.programReady(
                    programLabel || programCode,
                    positions.filter((p) => p.key.trim()).length,
                  )}
                </span>
                <button
                  type="button"
                  className="text-xs underline"
                  onClick={() => goTo('offer-program-code', { group: 'program' })}
                >
                  {t.programEdit}
                </button>
              </p>
            ) : settings.programs.length > 0 ? (
              <span className="flex flex-wrap items-center gap-2">
                <select
                  id="offer-program-select"
                  className={`${field} w-auto max-w-full`}
                  aria-label={t.program}
                  value={settingsProgram}
                  onChange={(e) => edit(setSettingsProgram, e.target.value)}
                >
                  {!settingsProgram && <option value="">{t.programChoose}</option>}
                  {settings.programs.map((p) => (
                    <option key={p.code} value={p.code}>
                      {t.programReady(p.label, p.positions)}
                    </option>
                  ))}
                </select>
                <Link className="text-xs underline" href={ECONOMICS}>
                  {t.programInSettings}
                </Link>
                {usedPositions.length > 0 && (
                  <span
                    className="basis-full text-xs text-amber-800"
                    data-testid="offer-program-typed-left"
                  >
                    {t.programTypedLeft(
                      usedPositions.length,
                      settings.programs.find((p) => p.code === settingsProgram)?.label ?? null,
                    )}
                  </span>
                )}
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span>{t.programMissing}</span>
                <Link className={buttonClass.secondary} href={ECONOMICS}>
                  {t.programSetUp}
                </Link>
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => goTo('offer-program-code', { group: 'program' })}
                >
                  {t.programFill}
                </button>
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => goTo('offer-import', { group: 'import' })}
                >
                  {t.programLoad}
                </button>
              </div>
            )}
          </div>

          <h2 className="text-sm font-semibold">{t.hotels}</h2>
          <div className="flex flex-col gap-2" data-testid="offer-hotels">
            {hotels.map((h, i) => {
              const open = openHotels.includes(i);
              return (
                <div
                  key={i}
                  className="flex min-w-0 flex-col gap-2 rounded-md border border-stone-200 p-2"
                  data-testid={`offer-hotel-${i + 1}`}
                >
                  <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[2rem_2fr_1fr_1fr_1fr_auto]">
                    <span
                      className="hidden pb-1 text-sm text-stone-500 sm:block"
                      aria-hidden="true"
                      data-testid={`offer-hotel-row-${i + 1}`}
                    >
                      {i + 1}.
                    </span>
                    <div className="col-span-2 sm:col-span-1">{hotelInput(i, 'name')}</div>
                    <label className={label}>
                      {t.col.country}
                      <select
                        id={`offer-countryCode-${i}`}
                        className={field}
                        aria-label={`${t.col.country} ${i + 1}`}
                        value={h.countryCode}
                        onChange={(e) => setHotel(i, { countryCode: e.target.value })}
                      >
                        <option value="">–</option>
                        {COUNTRIES.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    {hotelInput(i, 'rooms')}
                    <label className={label}>
                      {HOTEL_LABEL.deliveriesPerMonth}
                      <select
                        id={`offer-deliveriesPerMonth-${i}`}
                        className={field}
                        aria-label={`${HOTEL_LABEL.deliveriesPerMonth} ${i + 1}`}
                        value={h.deliveriesPerMonth}
                        onChange={(e) => setHotel(i, { deliveriesPerMonth: e.target.value })}
                      >
                        <option value="">–</option>
                        {PER_MONTH.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                    <div className="col-span-2 flex flex-wrap gap-2 sm:col-span-1">
                      <button
                        type="button"
                        className="text-xs underline"
                        aria-expanded={open}
                        aria-label={`${open ? t.detailHide : t.detail} ${i + 1}`}
                        aria-controls={`offer-hotel-detail-${i}`}
                        onClick={() => toggleHotel(i)}
                      >
                        {open ? t.detailHide : t.detail}
                      </button>
                      {hotels.length > 1 && (
                        <button
                          type="button"
                          className="text-xs underline"
                          onClick={() => {
                            setOpenHotels([]);
                            edit(
                              setHotels,
                              hotels.filter((_, j) => j !== i),
                            );
                          }}
                        >
                          {t.removeHotel}
                        </button>
                      )}
                    </div>
                  </div>
                  {open && (
                    <div
                      id={`offer-hotel-detail-${i}`}
                      className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-2 sm:grid-cols-4"
                      data-testid={`offer-hotel-detail-${i + 1}`}
                    >
                      {DETAIL_COLS.map((c) => hotelInput(i, c))}
                      <label className={label}>
                        {t.site}
                        <select
                          className={field}
                          aria-label={`${t.site} ${i + 1}`}
                          value={h.siteCode}
                          onChange={(e) => setHotel(i, { siteCode: e.target.value })}
                        >
                          <option value="">{t.siteAuto}</option>
                          {sites.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      <label className="col-span-2 flex items-center gap-2 text-xs font-medium sm:col-span-1">
                        <input
                          type="checkbox"
                          checked={h.returnsDiffer}
                          aria-label={`${t.returnsDiffer} ${i + 1}`}
                          onChange={(e) =>
                            setHotel(i, {
                              returnsDiffer: e.target.checked,
                              returnsPerMonth: e.target.checked ? h.returnsPerMonth : '',
                            })
                          }
                        />
                        {t.returnsDiffer}
                      </label>
                      {h.returnsDiffer ? (
                        <label className={label}>
                          {HOTEL_LABEL.returnsPerMonth}
                          <select
                            id={`offer-returnsPerMonth-${i}`}
                            className={field}
                            aria-label={`${HOTEL_LABEL.returnsPerMonth} ${i + 1}`}
                            value={h.returnsPerMonth}
                            onChange={(e) => setHotel(i, { returnsPerMonth: e.target.value })}
                          >
                            <option value="">–</option>
                            {PER_MONTH.map((n) => (
                              <option key={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <p className="self-center text-xs text-stone-500">{t.returnsFollow}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => {
                edit(setHotels, [...hotels, emptyHotel()]);
                goTo(`offer-name-${hotels.length}`);
              }}
            >
              {t.addHotel}
            </button>
          </div>

          <details
            className="text-sm"
            open={optionsOpen}
            onToggle={(e) => setOptionsOpen(e.currentTarget.open)}
            data-testid="offer-options"
          >
            <summary className="cursor-pointer font-medium">{t.options}</summary>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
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
            </div>
            <fieldset
              className="mt-3 flex flex-wrap items-center gap-3 text-sm"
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
          </details>

          <details
            className="text-sm"
            data-testid="offer-advanced"
            open={advancedOpen}
            onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
          >
            <summary id="offer-advanced-summary" className="cursor-pointer font-medium">
              {t.advanced}
            </summary>
            <p className="my-2 text-xs text-stone-500">{t.advancedHint}</p>

            {group(
              'program',
              <>
                <div className="grid grid-cols-2 gap-2 sm:w-1/2">
                  <label className={label}>
                    {t.programCode}
                    <input
                      id="offer-program-code"
                      className={field}
                      aria-label={t.programCode}
                      value={programCode}
                      onChange={(e) => {
                        // Clearing the code shows the select again: never with a saved programme
                        // chosen before the typed one silently back in use — it is chosen anew.
                        if (programCode.trim() && !e.target.value.trim()) setSettingsProgram('');
                        edit(setProgramCode, e.target.value);
                      }}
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
                <div className="flex flex-col gap-2" data-testid="offer-recipes">
                  {recipes.map((r, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-2 gap-1 border-t border-stone-100 pt-1 sm:grid-cols-4"
                    >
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
                        <input
                          key={k}
                          className={field}
                          aria-label={`${t.r[k === 'catalogProductCode' ? 'catalog' : k]} (receptura ${i + 1})`}
                          placeholder={t.r[k === 'catalogProductCode' ? 'catalog' : k]}
                          value={r[k]}
                          onChange={(e) =>
                            edit(
                              setRecipes,
                              recipes.map((x, j) =>
                                j !== i
                                  ? x
                                  : k === 'amount' || k === 'perLitres'
                                    ? changed(x, { [k]: e.target.value })
                                    : { ...x, [k]: e.target.value },
                              ),
                            )
                          }
                        />
                      ))}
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
                      {statusSelect(
                        r.status,
                        (s) =>
                          edit(
                            setRecipes,
                            recipes.map((x, j) => (j === i ? { ...x, status: s } : x)),
                          ),
                        `${t.r.status} (receptura ${i + 1})`,
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className={`${buttonClass.secondary} mt-1`}
                  onClick={() => edit(setRecipes, [...recipes, emptyRecipe()])}
                >
                  {t.addRecipe}
                </button>
                <h4 className="mt-2 text-xs font-medium">{t.positions}</h4>
                <div className="flex flex-col gap-2" data-testid="offer-positions">
                  {positions.map((p, i) => (
                    <div
                      key={i}
                      className="grid grid-cols-2 gap-1 border-t border-stone-100 pt-1 sm:grid-cols-5"
                    >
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
                          <input
                            key={k}
                            className={field}
                            aria-label={`${name} (pozice ${i + 1})`}
                            placeholder={name}
                            value={p[k]}
                            onChange={(e) =>
                              edit(
                                setPositions,
                                positions.map((x, j) =>
                                  j !== i
                                    ? x
                                    : ['LOW', 'MID', 'PLAN', 'HIGH'].includes(k)
                                      ? changed(x, { [k]: e.target.value })
                                      : { ...x, [k]: e.target.value },
                                ),
                              )
                            }
                          />
                        );
                      })}
                      {statusSelect(
                        p.status,
                        (s) =>
                          edit(
                            setPositions,
                            positions.map((x, j) => (j === i ? { ...x, status: s } : x)),
                          ),
                        `${t.r.status} (pozice ${i + 1})`,
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className={`${buttonClass.secondary} mt-1`}
                  onClick={() => edit(setPositions, [...positions, emptyPosition()])}
                >
                  {t.addPosition}
                </button>
              </>,
            )}
            {Object.keys(ESTIMATE_GROUPS).map((g) =>
              group(
                g,
                <div className="flex flex-col" data-testid={`offer-estimates-${g}`}>
                  {ESTIMATE_GROUPS[g]!.map((k) => (
                    <div
                      key={k}
                      className="grid grid-cols-2 items-center gap-1 border-t border-stone-100 py-1 sm:grid-cols-[2fr_1fr_1fr_2fr]"
                    >
                      <span className="col-span-2 text-xs sm:col-span-1">
                        {t.estimateLabels[k]}
                      </span>
                      <input
                        id={`offer-est-${k}`}
                        placeholder={fromSettings(k)}
                        className={field}
                        aria-label={t.estimateLabels[k]}
                        value={estimates[k]!.value}
                        onChange={(e) =>
                          edit(setEstimates, {
                            ...estimates,
                            [k]: changed(estimates[k]!, { value: e.target.value }),
                          })
                        }
                      />
                      {statusSelect(
                        estimates[k]!.status,
                        (s) =>
                          edit(setEstimates, {
                            ...estimates,
                            [k]: { ...estimates[k]!, status: s },
                          }),
                        `${t.r.status} ${t.estimateLabels[k]}`,
                      )}
                      <input
                        className={`${field} col-span-2 sm:col-span-1`}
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
                    </div>
                  ))}
                </div>,
              ),
            )}
            {group(
              'labour',
              <>
                <label className={`${label} sm:w-1/2`}>
                  {t.labourMethod}
                  <select
                    id="offer-labour-method"
                    className={field}
                    aria-label={t.labourMethod}
                    value={labourMethod}
                    onChange={(e) => edit(setLabourMethod, e.target.value as typeof labourMethod)}
                  >
                    <option value="NORMATIVE">{t.labourNormative}</option>
                    <option value="CAPACITY">{t.labourCapacity}</option>
                  </select>
                </label>
                <div className="flex flex-col" data-testid="offer-labour-inputs">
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
                    <div
                      key={k}
                      className="grid grid-cols-2 items-center gap-1 border-t border-stone-100 py-1 sm:grid-cols-[2fr_1fr_3fr]"
                    >
                      <span className="col-span-2 text-xs sm:col-span-1">{name}</span>
                      <input
                        id={`offer-labour-${k}`}
                        className={field}
                        aria-label={name}
                        value={labourInputs[k!]!.value}
                        onChange={(e) =>
                          edit(setLabourInputs, {
                            ...labourInputs,
                            [k!]: changed(labourInputs[k!]!, { value: e.target.value }),
                          })
                        }
                      />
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
                    </div>
                  ))}
                </div>
              </>,
            )}
            {group(
              'wc',
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  {Object.entries(t.wcInputs).map(([k, name]) => (
                    <label key={k} className={label}>
                      {name}
                      <input
                        className={field}
                        aria-label={name}
                        value={wc[k]!.value}
                        onChange={(e) =>
                          edit(setWc, { ...wc, [k]: changed(wc[k]!, { value: e.target.value }) })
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
              </>,
            )}
            {group(
              'transport',
              <>
                <div className="flex flex-col" data-testid="offer-transport">
                  {hotels.map((h, i) =>
                    (['out', 'ret', 'joint'] as const).map((d) => {
                      const name = d === 'out' ? t.tOut : d === 'ret' ? t.tRet : t.tJoint;
                      return (
                        <div
                          key={`${i}-${d}`}
                          className="grid grid-cols-2 items-center gap-1 border-t border-stone-100 py-1 sm:grid-cols-[2fr_1fr_3fr]"
                        >
                          <span className="col-span-2 text-xs sm:col-span-1">
                            {h.name || `${t.placeDefault} ${i + 1}`} – {name}
                          </span>
                          <input
                            className={field}
                            aria-label={`${name} ${i + 1}`}
                            value={h[d].value}
                            onChange={(e) =>
                              setHotel(i, { [d]: changed(h[d], { value: e.target.value }) })
                            }
                          />
                          <input
                            className={field}
                            aria-label={`${t.r.source} ${name} ${i + 1}`}
                            placeholder={t.r.source}
                            value={h[d].source}
                            onChange={(e) =>
                              setHotel(i, { [d]: { ...h[d], source: e.target.value } })
                            }
                          />
                        </div>
                      );
                    }),
                  )}
                </div>
              </>,
            )}
            {group(
              'import',
              <>
                <label className={label}>
                  {t.importLabel}
                  <textarea
                    id="offer-import"
                    className={`${field} h-20 font-mono`}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                  />
                </label>
                <button type="button" className={`${buttonClass.secondary} mt-2`} onClick={load}>
                  {t.importButton}
                </button>
              </>,
            )}
          </details>

          {steps.length > 0 && (
            <div
              className="flex flex-col gap-1 rounded-md border border-stone-300 p-2 text-sm"
              data-testid="offer-next"
            >
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t.next}:</span>
                <span>{steps[0]!.text}</span>
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={steps[0]!.go}
                  data-testid="offer-next-go"
                >
                  {t.fill}
                </button>
              </p>
              {steps.length > 1 && (
                <details className="text-xs" data-testid="offer-next-more">
                  <summary className="cursor-pointer">{t.alsoMissing(steps.length - 1)}</summary>
                  <ul className="mt-1 flex flex-col gap-1">
                    {steps.slice(1).map((s) => (
                      <li key={s.key}>
                        <button type="button" className="underline" onClick={s.go}>
                          {s.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {missingShown && required.length > 0 && (
            <p className="text-sm text-red-700" role="alert">
              {t.missingRequired} {required.map((r) => r.text).join(', ')}.
            </p>
          )}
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
      {result && (
        <QuoteResult
          q={result}
          simulation={demo}
          onBack={() => document.getElementById('offer-inputs')?.scrollIntoView({ block: 'start' })}
          onFill={(key) => {
            const x = inputOfParam(key);
            goTo(x.id, { group: x.group || undefined });
          }}
        />
      )}
    </div>
  );
}

function Figure({
  name,
  value,
  testId,
  big,
  sub,
}: {
  name: string;
  value: string;
  testId?: string;
  big?: boolean;
  sub?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col" data-testid={testId}>
      <span className="text-xs text-stone-500">{name}</span>
      <span className={big ? 'text-xl font-semibold' : 'text-sm font-medium break-words'}>
        {value}
      </span>
      {sub && <span className="text-xs text-stone-500">{sub}</span>}
    </div>
  );
}

/** A collapsible block of the result (closed by default): the summary stays above it. */
function Section({
  title,
  testId,
  children,
}: {
  title: string;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <details data-testid={testId ? `${testId}-section` : undefined}>
        <summary className="cursor-pointer text-sm font-semibold">{title}</summary>
        <div className="mt-2">{children}</div>
      </details>
    </Card>
  );
}

function QuoteResult({
  q,
  simulation,
  onFill,
  onBack,
}: {
  q: OfferQuote;
  simulation: boolean;
  onFill: (key: string) => void;
  onBack: () => void;
}) {
  const cur = (v: string | null | undefined) => (v ? financeAmount(v, q.currency) : t.unavailable);
  const e = q.economics;
  const tone =
    q.trust === 'INCOMPLETE'
      ? 'text-red-700'
      : q.trust === 'INDICATIVE'
        ? 'text-amber-700'
        : 'text-emerald-700';
  const scenarios = OFFER_SCENARIOS.filter((s) => q.comparison.some((c) => c.scenario === s));
  // Missing inputs by their group of Pokročilé: one line and one "Doplnit" per group.
  const missing: { group: string; params: OfferQuote['params'] }[] = [];
  for (const p of q.params.filter((x) => x.origin === 'MISSING')) {
    const g = inputOfParam(p.key).group;
    const row = missing.find((m) => m.group === g);
    if (row) row.params.push(p);
    else missing.push({ group: g, params: [p] });
  }
  const wcValues = [
    q.workingCapital.receivablesCzk,
    q.workingCapital.payablesCzk,
    q.workingCapital.stockCzk,
    q.workingCapital.operatingReserveCzk,
    q.workingCapital.costsInCustomerTermCzk,
    q.workingCapital.supplierCreditCzk,
    q.workingCapital.stockPaidBeforeFirstPaymentCzk,
    q.workingCapital.cashBeforeFirstPaymentCzk,
  ];
  const labourShown = q.labour.hoursMonth !== null || q.labour.totalEconomicCzk !== null;
  const wcShown = wcValues.some((v) => v !== null);
  const simShown = q.simulation.length > 0;
  type Fig = { name: string; value: string | null; sub?: string; testId?: string };
  /** Only figures that exist: an unavailable one is left out, never shown as "nedostupné". */
  const shown = (xs: Fig[]) => xs.filter((x) => x.value !== null);
  const main = shown([
    {
      name: t.fig.price,
      value: e ? cur(e.pricePerRoomMonth) : null,
      sub: simulation ? t.demoPrice : e ? `${cur(e.pricePerRoomDay)} ${t.fig.perDay}` : undefined,
      testId: 'offer-price',
    },
    {
      name: t.fig.margin,
      value: e ? pctText(e.economicMarginPercent) : null,
      testId: 'offer-margin',
    },
    {
      name: t.fig.resultMonth,
      value: e ? czk(e.resultAfterOverheadMonthCzk) : null,
      sub: e ? `${czk(e.resultYearCzk)} ${t.yearly}` : undefined,
      testId: 'offer-result-month',
    },
    {
      name: t.fig.investment,
      value: q.totals.investmentCzk ? czk(q.totals.investmentCzk) : null,
      testId: 'offer-investment',
    },
  ]);
  const more = shown([
    {
      name: t.fig.recommended,
      value: q.recommendedPricePerRoomMonth ? cur(q.recommendedPricePerRoomMonth) : null,
    },
    {
      name: t.fig.breakEven,
      value: q.breakEvenPricePerRoomMonth ? cur(q.breakEvenPricePerRoomMonth) : null,
    },
    {
      name: t.fig.payback,
      value: q.paybackMonths ? `${q.paybackMonths.replace('.', ',')} ${t.fig.months}` : null,
      testId: 'offer-payback',
    },
    {
      name: t.fig.costPerRoom,
      value: q.totals.costPerRoomMonthCzk ? czk(q.totals.costPerRoomMonthCzk) : null,
    },
    {
      name: t.fig.revenue,
      value: q.totals.revenueMonth
        ? `${cur(q.totals.revenueMonth)} / ${cur(q.totals.revenueYear)}`
        : null,
      testId: 'offer-revenue',
    },
    {
      name: t.fig.contribution,
      value: e ? `${czk(e.contributionMonthCzk)} (${pctText(e.contributionPercent)})` : null,
    },
    { name: t.fig.rooms, value: String(q.roomsTotal) },
  ]);
  const unavailable = [
    ...(labourShown ? [] : [t.blockNames.labour]),
    ...(wcShown ? [] : [t.blockNames.wc]),
    ...(simShown ? [] : [t.blockNames.sim]),
  ];
  return (
    <div
      className="flex min-w-0 scroll-mt-20 flex-col gap-4"
      id="offer-result"
      data-testid="offer-result"
    >
      <Card>
        <p className={`mb-3 text-sm font-medium ${tone}`} data-testid="offer-trust">
          {simulation && (
            <span className="mr-2 rounded bg-stone-900 px-1.5 py-0.5 text-xs font-bold tracking-wide text-white">
              {t.demoBadge}
            </span>
          )}
          {t.trust[q.trust]} · {q.stress ? t.stress : t.scenarios[q.scenario]}
        </p>
        <button
          type="button"
          className="mb-3 text-xs underline"
          onClick={onBack}
          data-testid="offer-back"
        >
          {t.backToInputs}
        </button>
        {main.length > 0 && (
          <div
            className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-4"
            data-testid="offer-summary"
          >
            {main.map((f) => (
              <Figure key={f.testId ?? f.name} big {...f} value={f.value!} />
            ))}
          </div>
        )}
        {more.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-stone-100 pt-3 sm:grid-cols-4">
            {more.map((f) => (
              <Figure key={f.testId ?? f.name} {...f} value={f.value!} />
            ))}
          </div>
        )}
        {q.trust === 'INCOMPLETE' && (
          <div className="mt-3 border-t border-stone-100 pt-3 text-sm" data-testid="offer-missing">
            <p className="font-medium">{t.incomplete}</p>
            {missing[0] && (
              <p className="mt-1 flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t.next}:</span>
                <span>
                  {t.groups[missing[0].group] ?? t.advanced}:{' '}
                  {t.missingCount(missing[0].params.length)}
                </span>
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => onFill(missing[0]!.params[0]!.key)}
                  data-testid="offer-missing-go"
                >
                  {t.fill}
                </button>
              </p>
            )}
            {missing.length > 1 && (
              <details className="mt-1 text-xs" data-testid="offer-missing-more">
                <summary className="cursor-pointer">{t.otherReasons(missing.length - 1)}</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {missing.slice(1).map(({ group, params }) => (
                    <li key={group} className="flex flex-wrap items-center gap-2">
                      <span>
                        {t.groups[group] ?? t.advanced}: {t.missingCount(params.length)}
                      </span>
                      <button
                        type="button"
                        className="underline"
                        onClick={() => onFill(params[0]!.key)}
                      >
                        {t.fill}
                      </button>
                      {params.find((p) => p.settingsHref) && (
                        <Link
                          className="underline"
                          href={params.find((p) => p.settingsHref)!.settingsHref!}
                        >
                          {t.toSettings}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-stone-500">{t.missingParamsNote}</p>
              </details>
            )}
          </div>
        )}
        {q.trust !== 'INCOMPLETE' && unavailable.length > 0 && (
          <p className="mt-3 text-xs text-stone-600" data-testid="offer-unavailable">
            {t.unavailableBlocks(czList(unavailable))}
          </p>
        )}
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
      <Section title={t.details.hotels} testId="offer-hotel-results">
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
      </Section>
      {labourShown && (
        <Section title={t.details.labour} testId="offer-labour">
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
        </Section>
      )}
      {wcShown && (
        <Section title={t.details.wc} testId="offer-wc">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="offer-wc">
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
        </Section>
      )}
      {simShown && (
        <Section title={t.details.sim} testId="offer-simulation">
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
        </Section>
      )}
      {q.comparison.length > 0 && (
        <Section title={t.details.comparison} testId="offer-comparison">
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
        </Section>
      )}
      <Section title={t.details.params} testId="offer-params">
        <p className="mb-2 text-xs text-stone-500" data-testid="offer-methodology">
          {t.methodology}: {q.methodology}
        </p>
        <div className="flex flex-col" data-testid="offer-params">
          {q.params.map((p) => (
            <div
              key={p.key}
              className="grid grid-cols-1 gap-x-2 border-t border-stone-100 py-1 text-xs sm:grid-cols-[2fr_1fr_1fr_3fr]"
            >
              <span className="font-medium">{p.label}</span>
              <span>{p.value === null ? t.unavailable : `${p.value} ${p.unit}`}</span>
              <span>
                {t.origin[p.origin]} · {t.status[p.status]}
              </span>
              <span className="text-stone-600">
                {p.source}{' '}
                {p.settingsHref && (
                  <Link className="underline" href={p.settingsHref}>
                    {t.toSettings}
                  </Link>
                )}
              </span>
            </div>
          ))}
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
      </Section>
    </div>
  );
}

function CostTable({ lines }: { lines: OfferQuote['central'] }) {
  return (
    <div className="mt-1 flex flex-col">
      {lines.map((l) => (
        <div
          key={l.key}
          className="grid grid-cols-[1fr_auto] gap-x-2 border-t border-stone-100 py-1 text-xs sm:grid-cols-[2fr_3fr_auto]"
        >
          <span>
            {l.label}
            {l.estimated && <span className="ml-1 text-amber-700">({t.estimated})</span>}
          </span>
          <span className="order-3 col-span-2 text-stone-600 sm:order-none sm:col-span-1">
            {l.source}
          </span>
          <span className="text-right whitespace-nowrap">
            {l.amount === null ? t.unavailable : financeAmount(l.amount, 'CZK')}
          </span>
        </div>
      ))}
    </div>
  );
}
