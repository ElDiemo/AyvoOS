'use client';

import {
  economicProgramSchema,
  economicSettingValueError,
  economicSettingVersionSchema,
  OFFER_QUOTE_CURRENCIES,
  OFFER_VALUE_STATES,
  offerProgramVersionSchema,
  type EconomicSettingRow,
  type OfferProgramRow,
} from '@ayvo/types';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition } from 'react';
import { buttonClass } from '@/components/ui';
import { economicSettingsCs as t } from '@/i18n/cs/finance-economic-settings';
import { apiSend, ClientApiError } from '@/lib/client-api';

const field = 'w-full min-w-0 rounded-md border border-stone-300 bg-white px-2 py-1 text-sm';
const label = 'flex min-w-0 flex-col gap-1 text-xs font-medium';
type State = (typeof OFFER_VALUE_STATES)[number];
const num = (v: string) => v.trim().replace(',', '.');

/** The newest revision for that day, as this page shows it (sent as expected: concurrency). */
const expectedOf = (history: { effectiveFrom: string; revision: number }[], day: string) =>
  history
    .filter((v) => v.effectiveFrom === day)
    .reduce<number | null>((m, v) => (m === null || v.revision > m ? v.revision : m), null);

function errorText(err: unknown) {
  return err instanceof ClientApiError && err.code && t.errors[err.code]
    ? t.errors[err.code]!
    : err instanceof Error
      ? err.message
      : String(err);
}

function StatusSelect({
  value,
  onChange,
  aria,
}: {
  value: State;
  onChange: (s: State) => void;
  aria: string;
}) {
  return (
    <select
      className={field}
      aria-label={aria}
      value={value}
      onChange={(e) => onChange(e.target.value as State)}
    >
      {OFFER_VALUE_STATES.map((s) => (
        <option key={s} value={s}>
          {t.statuses[s]}
        </option>
      ))}
    </select>
  );
}

/**
 * A new version of one setting (finance:cost_rates_manage): a value of its own, or — for a bottle,
 * pump or label — the link to a catalogue component's rate (never both). The revision the user saw
 * for that day is sent as expected; one saved meanwhile is refused, never overwritten.
 */
export function SettingForm({
  row,
  components,
  today,
}: {
  row: EconomicSettingRow;
  components: { code: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState(!!row.current?.costRateSubject);
  const [value, setValue] = useState(row.current?.value?.replace('.', ',') ?? '');
  const [subject, setSubject] = useState(row.current?.costRateSubject ?? '');
  const [status, setStatus] = useState<State>(row.current?.status ?? 'ESTIMATED');
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /**
   * The versions as they were when the form was opened: the edit is of THAT state, so its expected
   * revision never follows a later refresh (another person's change is refused, not overwritten).
   */
  const [snapshot, setSnapshot] = useState<{ effectiveFrom: string; revision: number }[]>(
    row.history,
  );
  /** Refused as changed meanwhile: no second send before closing and opening again. */
  const [stale, setStale] = useState(false);
  /** Versions this form saved itself (known before the page's refresh brings them). */
  const [own, setOwn] = useState<{ effectiveFrom: string; revision: number }[]>([]);
  /** The page reloads after a save: opening waits for it (never from the old state). */
  const [refreshing, startRefresh] = useTransition();
  const requestId = useRef(crypto.randomUUID());
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      requestId.current = crypto.randomUUID();
      setSaved(false);
      setError(null);
    };
  /** Opening loads the values in force now (also after a saved later change). */
  function openForm() {
    setLinked(!!row.current?.costRateSubject);
    setValue(row.current?.value?.replace('.', ',') ?? '');
    setSubject(row.current?.costRateSubject ?? '');
    setStatus(row.current?.status ?? 'ESTIMATED');
    setEffectiveFrom(today);
    setSource('');
    setNote('');
    setError(null);
    setStale(false);
    setSnapshot([...row.history, ...own]);
    requestId.current = crypto.randomUUID();
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = num(value);
    if (!linked) {
      const bad = economicSettingValueError(row.key, v);
      if (bad) return setError(bad);
    } else if (!subject) return setError(`${t.invalid} ${t.component}`);
    if (!source.trim()) return setError(`${t.invalid} ${t.source}`);
    setBusy(true);
    setError(null);
    try {
      const stored = await apiSend(
        'POST',
        'admin/finance/economic-settings/versions',
        economicSettingVersionSchema,
        {
          requestId: requestId.current,
          key: row.key,
          value: linked ? null : v,
          costRateSubject: linked ? subject : null,
          status,
          effectiveFrom,
          source: source.trim(),
          note: note.trim() || null,
          expectedRevision: expectedOf(snapshot, effectiveFrom),
        },
      );
      requestId.current = crypto.randomUUID();
      setOwn([...own, { effectiveFrom: stored.effectiveFrom, revision: stored.revision }]);
      setSaved(true);
      setOpen(false);
      setSource('');
      setNote('');
      startRefresh(() => router.refresh());
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ClientApiError && err.code === 'CONCURRENT_CHANGE') {
        setStale(true);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="text-xs underline disabled:opacity-50"
          disabled={refreshing}
          onClick={openForm}
          aria-label={`${t.change}: ${row.label}`}
        >
          {t.change}
        </button>
        {saved && <span className="text-xs text-stone-600">{t.saved}</span>}
      </div>
    );
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-2 rounded-md border border-stone-200 p-2"
      noValidate
      data-testid={`setting-form-${row.key}`}
    >
      {row.linkable && (
        <fieldset className="flex flex-wrap gap-3 text-xs">
          <legend className="mb-1 font-medium">{t.valueMode}</legend>
          <label className="flex items-center gap-1">
            <input type="radio" checked={!linked} onChange={() => edit(setLinked)(false)} />
            {t.own}
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" checked={linked} onChange={() => edit(setLinked)(true)} />
            {t.link}
          </label>
        </fieldset>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
        {linked ? (
          <label className={label}>
            {t.component}
            <select
              className={field}
              value={subject}
              onChange={(e) => edit(setSubject)(e.target.value)}
            >
              <option value="">–</option>
              {components.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className={label}>
            {`${t.value} (${row.unit})`}
            <span className="flex items-center gap-1">
              <input
                className={field}
                inputMode="decimal"
                aria-label={`${t.value}: ${row.label}`}
                value={value}
                onChange={(e) => edit(setValue)(e.target.value)}
              />
              <span className="text-sm whitespace-nowrap">{row.unit}</span>
            </span>
          </label>
        )}
        <label className={label}>
          {t.status}
          <StatusSelect
            value={status}
            onChange={edit(setStatus)}
            aria={`${t.status}: ${row.label}`}
          />
        </label>
        <label className={label}>
          {t.effectiveFrom}
          <input
            className={field}
            type="date"
            aria-label={`${t.effectiveFrom}: ${row.label}`}
            value={effectiveFrom}
            onChange={(e) => edit(setEffectiveFrom)(e.target.value)}
          />
        </label>
        <label className={label}>
          {t.source}
          <input
            className={field}
            aria-label={`${t.source}: ${row.label}`}
            maxLength={200}
            value={source}
            onChange={(e) => edit(setSource)(e.target.value)}
          />
        </label>
      </div>
      <label className={label}>
        {t.note}
        <input
          className={field}
          maxLength={500}
          value={note}
          onChange={(e) => edit(setNote)(e.target.value)}
        />
      </label>
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy || stale}>
          {busy ? t.saving : t.save}
        </button>
        <button type="button" className={buttonClass.secondary} onClick={() => setOpen(false)}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}

type Recipe = {
  ref: string;
  label: string;
  linked: boolean;
  product: string;
  amount: string;
  currency: (typeof OFFER_QUOTE_CURRENCIES)[number];
  perLitres: string;
  status: State;
  /** The stored item's own source; cleared when its price or status changes (→ the new source). */
  source: string;
  /** The status was chosen in this edit (else a changed price never keeps an old confirmation). */
  statusChosen: boolean;
};
type Position = {
  key: string;
  label: string;
  recipeRef: string;
  LOW: string;
  MID: string;
  PLAN: string;
  HIGH: string;
  status: State;
  source: string;
  statusChosen: boolean;
};
const SCEN = ['LOW', 'MID', 'PLAN', 'HIGH'] as const;
type Version = NonNullable<OfferProgramRow['current']>;
type Program = Version['program'];
const recipesOf = (p: Program): Recipe[] =>
  p.recipes.map((r) => ({
    ref: r.ref,
    label: r.label,
    linked: !r.price && !!r.catalogProductCode,
    product: r.catalogProductCode ?? '',
    amount: r.price?.amount.replace('.', ',') ?? '',
    currency: r.price?.currency ?? 'EUR',
    perLitres: r.price?.perLitres ?? '',
    status: r.price?.status ?? 'ESTIMATED',
    source: r.price?.source ?? '',
    statusChosen: false,
  }));
const positionsOf = (p: Program): Position[] =>
  p.products.map((x) => ({
    key: x.key,
    label: x.label,
    recipeRef: x.recipeRef,
    ...x.normsMl,
    status: x.normsStatus,
    source: x.normsSource,
    statusChosen: false,
  }));

/**
 * A changed value or status gets the new version's source; an old confirmation is never carried
 * over to a changed value unless the status is chosen again in this edit. Untouched items keep both.
 */
function changed<T extends { status: State; source: string; statusChosen: boolean }>(
  item: T,
  patch: Partial<T>,
  valueKeys: readonly (keyof T)[],
): T {
  if ('status' in patch) return { ...item, ...patch, source: '', statusChosen: true };
  if (valueKeys.some((k) => k in patch))
    return {
      ...item,
      ...patch,
      source: '',
      status: item.statusChosen ? item.status : 'ESTIMATED',
    };
  return { ...item, ...patch };
}
const RECIPE_VALUES = ['linked', 'product', 'amount', 'currency', 'perLitres'] as const;

/**
 * The version an edit for `day` starts from: the one in force that day (its newest revision), or —
 * before the first day — the earliest one. A correction of a planned day thus starts from THAT
 * day's newest revision, never from today's content.
 */
function templateFor(history: readonly Version[], day: string): Version | null {
  const newer = (a: Version, b: Version) =>
    a.effectiveFrom !== b.effectiveFrom
      ? a.effectiveFrom > b.effectiveFrom
      : a.revision > b.revision;
  const inForce = history
    .filter((v) => v.effectiveFrom <= day)
    .reduce<Version | null>((m, v) => (!m || newer(v, m) ? v : m), null);
  if (inForce) return inForce;
  const first = history.reduce<string | null>(
    (m, v) => (m === null || v.effectiveFrom < m ? v.effectiveFrom : m),
    null,
  );
  return history
    .filter((v) => v.effectiveFrom === first)
    .reduce<Version | null>((m, v) => (!m || v.revision > m.revision ? v : m), null);
}
const sameVersion = (a: Version | null, b: Version | null) =>
  (a?.effectiveFrom ?? null) === (b?.effectiveFrom ?? null) &&
  (a?.revision ?? null) === (b?.revision ?? null);

/**
 * A new programme or a new version of one (finance:cost_rates_manage): recipes with ONE fill price
 * each — their own or the link to the catalogue product's FILL_LITRE rate — and the positions with
 * norms in ml per guest night per scenario. Checked by the same contract as the API before sending.
 */
export function ProgramEditor({
  row,
  products,
  today,
  label: title,
}: {
  row: OfferProgramRow | null;
  products: { code: string; name: string }[];
  today: string;
  label: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<{ effectiveFrom: string; revision: number }[]>(
    row?.history ?? [],
  );
  /** The stored versions (with content) as they were when the form was opened. */
  const [versions, setVersions] = useState<Version[]>(row?.history ?? []);
  /** The version the fields were loaded from; an edit for another day never sends its content. */
  const [template, setTemplate] = useState<Version | null>(null);
  /** Nothing typed into the content since it was loaded (a day change may then load another). */
  const [pristine, setPristine] = useState(true);
  const [stale, setStale] = useState(false);
  const [own, setOwn] = useState<{ effectiveFrom: string; revision: number }[]>([]);
  const [refreshing, startRefresh] = useTransition();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState(today);
  const [source, setSource] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const touch = () => {
    requestId.current = crypto.randomUUID();
    setError(null);
  };
  /** A content edit: from now on a day change never replaces the fields by itself. */
  const edited = () => {
    touch();
    setPristine(false);
  };
  const setRecipe = (i: number, patch: Partial<Recipe>) => {
    setRecipes(recipes.map((r, j) => (j === i ? changed(r, patch, RECIPE_VALUES) : r)));
    edited();
  };
  const setPosition = (i: number, patch: Partial<Position>) => {
    setPositions(positions.map((p, j) => (j === i ? changed(p, patch, SCEN) : p)));
    edited();
  };
  function load(v: Version | null) {
    setTemplate(v);
    setCode(v?.program.code ?? '');
    setName(v?.program.label ?? '');
    setRecipes(v ? recipesOf(v.program) : []);
    setPositions(v ? positionsOf(v.program) : []);
    setPristine(true);
  }
  /** The version an edit for the chosen day must start from (an existing programme only). */
  const wanted = row ? templateFor(versions, effectiveFrom) : null;
  const mismatch = !!row && !sameVersion(wanted, template);
  function changeDay(day: string) {
    setEffectiveFrom(day);
    touch();
    const next = row ? templateFor(versions, day) : null;
    if (row && pristine && !sameVersion(next, template)) load(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mismatch) return setError(t.templateChanged(effectiveFrom));
    const expectedRevision = row ? expectedOf(snapshot, effectiveFrom) : null;
    // The revision expected for that day must be the very version the fields came from; a
    // revision known only by number (content not loaded) is never edited blindly.
    if (
      expectedRevision !== null &&
      !(template?.effectiveFrom === effectiveFrom && template.revision === expectedRevision)
    ) {
      setStale(true);
      return setError(t.errors.CONCURRENT_CHANGE!);
    }
    const program = {
      code: code.trim().toUpperCase(),
      label: name.trim(),
      recipes: recipes.map((r) => ({
        ref: r.ref.trim(),
        label: r.label.trim() || r.ref.trim(),
        catalogProductCode: r.linked ? r.product || null : null,
        price: r.linked
          ? null
          : {
              amount: num(r.amount),
              currency: r.currency,
              perLitres: num(r.perLitres),
              source: r.source.trim() || source.trim(),
              status: r.status,
            },
      })),
      products: positions.map((p) => ({
        key: p.key.trim().toUpperCase(),
        label: p.label.trim() || p.key.trim(),
        recipeRef: p.recipeRef,
        normsMl: { LOW: num(p.LOW), MID: num(p.MID), PLAN: num(p.PLAN), HIGH: num(p.HIGH) },
        normsSource: p.source.trim() || source.trim(),
        normsStatus: p.status,
      })),
    };
    const check = economicProgramSchema.safeParse(program);
    if (!check.success || !source.trim())
      return setError(
        `${t.invalid} ${[...new Set((check.error?.issues ?? []).map((i) => i.message))].slice(0, 3).join(' ') || t.source}`,
      );
    setBusy(true);
    setError(null);
    try {
      const v = await apiSend(
        'POST',
        'admin/finance/economic-settings/programs',
        offerProgramVersionSchema,
        {
          requestId: requestId.current,
          program: check.data,
          effectiveFrom,
          source: source.trim(),
          note: note.trim() || null,
          expectedRevision,
        },
      );
      requestId.current = crypto.randomUUID();
      setOwn([...own, { effectiveFrom: v.effectiveFrom, revision: v.revision }]);
      setOpen(false);
      startRefresh(() => router.refresh());
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ClientApiError && err.code === 'CONCURRENT_CHANGE') {
        setStale(true);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  /**
   * Opening loads the stored versions and, for today, the version in force (its newest revision);
   * choosing another day before typing loads that day's version instead.
   */
  function openForm() {
    const history = row?.history ?? [];
    setVersions(history);
    load(row ? templateFor(history, today) : null);
    setEffectiveFrom(today);
    setSource('');
    setNote('');
    setError(null);
    setStale(false);
    setSnapshot([...(row?.history ?? []), ...own]);
    requestId.current = crypto.randomUUID();
    setOpen(true);
  }

  if (!open)
    return (
      <div>
        <button
          type="button"
          className={row ? 'text-xs underline disabled:opacity-50' : buttonClass.secondary}
          disabled={refreshing}
          onClick={openForm}
        >
          {title}
        </button>
      </div>
    );
  return (
    <form
      onSubmit={submit}
      className="mt-2 flex flex-col gap-2 rounded-md border border-stone-200 p-2"
      noValidate
      data-testid="program-editor"
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className={label}>
          {t.code}
          <input
            className={field}
            value={code}
            readOnly={!!row}
            onChange={(e) => {
              setCode(e.target.value);
              touch();
            }}
          />
        </label>
        <label className={label}>
          {t.label}
          <input
            className={field}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              edited();
            }}
          />
        </label>
      </div>
      <h4 className="text-xs font-semibold">{t.recipes}</h4>
      {recipes.map((r, i) => (
        <div
          key={i}
          className="grid grid-cols-2 gap-1 border-t border-stone-100 pt-1 sm:grid-cols-4"
        >
          <input
            className={field}
            aria-label={`${t.recipe} ${i + 1}`}
            placeholder={t.recipe}
            value={r.ref}
            onChange={(e) => setRecipe(i, { ref: e.target.value })}
          />
          <input
            className={field}
            aria-label={`${t.recipeLabel} ${i + 1}`}
            placeholder={t.recipeLabel}
            value={r.label}
            onChange={(e) => setRecipe(i, { label: e.target.value })}
          />
          <select
            className={field}
            aria-label={`${t.valueMode} ${i + 1}`}
            value={r.linked ? 'LINK' : 'OWN'}
            onChange={(e) => setRecipe(i, { linked: e.target.value === 'LINK' })}
          >
            <option value="OWN">{t.priceOwn}</option>
            <option value="LINK">{t.priceLink}</option>
          </select>
          {r.linked ? (
            <select
              className={field}
              aria-label={`${t.product} ${i + 1}`}
              value={r.product}
              onChange={(e) => setRecipe(i, { product: e.target.value })}
            >
              <option value="">–</option>
              {products.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          ) : (
            <>
              <input
                className={field}
                inputMode="decimal"
                aria-label={`${t.amount} ${i + 1}`}
                placeholder={t.amount}
                value={r.amount}
                onChange={(e) => setRecipe(i, { amount: e.target.value })}
              />
              <select
                className={field}
                aria-label={`${t.currency} ${i + 1}`}
                value={r.currency}
                onChange={(e) => setRecipe(i, { currency: e.target.value as Recipe['currency'] })}
              >
                {OFFER_QUOTE_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input
                className={field}
                inputMode="decimal"
                aria-label={`${t.perLitres} ${i + 1}`}
                placeholder={t.perLitres}
                value={r.perLitres}
                onChange={(e) => setRecipe(i, { perLitres: e.target.value })}
              />
              <StatusSelect
                value={r.status}
                onChange={(s) => setRecipe(i, { status: s })}
                aria={`${t.status} ${t.recipe} ${i + 1}`}
              />
            </>
          )}
          <button
            type="button"
            className="text-xs underline"
            onClick={() => {
              setRecipes(recipes.filter((_, j) => j !== i));
              edited();
            }}
          >
            {t.remove}
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => {
            setRecipes([
              ...recipes,
              {
                ref: '',
                label: '',
                linked: false,
                product: '',
                amount: '',
                currency: 'EUR',
                perLitres: '',
                status: 'ESTIMATED',
                source: '',
                statusChosen: false,
              },
            ]);
            edited();
          }}
        >
          {t.addRecipe}
        </button>
      </div>
      <h4 className="text-xs font-semibold">{t.positions}</h4>
      {positions.map((p, i) => (
        <div
          key={i}
          className="grid grid-cols-2 gap-1 border-t border-stone-100 pt-1 sm:grid-cols-5"
        >
          <input
            className={field}
            aria-label={`${t.position} ${i + 1}`}
            placeholder={t.position}
            value={p.key}
            onChange={(e) => setPosition(i, { key: e.target.value })}
          />
          <input
            className={field}
            aria-label={`${t.positionLabel} ${i + 1}`}
            placeholder={t.positionLabel}
            value={p.label}
            onChange={(e) => setPosition(i, { label: e.target.value })}
          />
          <select
            className={field}
            aria-label={`${t.recipe} pozice ${i + 1}`}
            value={p.recipeRef}
            onChange={(e) => setPosition(i, { recipeRef: e.target.value })}
          >
            <option value="">–</option>
            {recipes
              .filter((r) => r.ref.trim())
              .map((r) => (
                <option key={r.ref} value={r.ref.trim()}>
                  {r.ref}
                </option>
              ))}
          </select>
          {SCEN.map((s) => (
            <input
              key={s}
              className={field}
              inputMode="decimal"
              aria-label={`${t.scenarios[s]} (ml) pozice ${i + 1}`}
              placeholder={`${t.scenarios[s]} ml`}
              value={p[s]}
              onChange={(e) => setPosition(i, { [s]: e.target.value })}
            />
          ))}
          <StatusSelect
            value={p.status}
            onChange={(s) => setPosition(i, { status: s })}
            aria={`${t.status} pozice ${i + 1}`}
          />
          <button
            type="button"
            className="text-xs underline"
            onClick={() => {
              setPositions(positions.filter((_, j) => j !== i));
              edited();
            }}
          >
            {t.remove}
          </button>
        </div>
      ))}
      <div>
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={() => {
            setPositions([
              ...positions,
              {
                key: '',
                label: '',
                recipeRef: '',
                LOW: '',
                MID: '',
                PLAN: '',
                HIGH: '',
                status: 'ESTIMATED',
                source: '',
                statusChosen: false,
              },
            ]);
            edited();
          }}
        >
          {t.addPosition}
        </button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <label className={label}>
          {t.effectiveFrom}
          <input
            className={field}
            type="date"
            value={effectiveFrom}
            onChange={(e) => changeDay(e.target.value)}
          />
        </label>
        <label className={label}>
          {t.source}
          <input
            className={field}
            aria-label={`${t.source} programu`}
            maxLength={200}
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              touch();
            }}
          />
        </label>
        <label className={label}>
          {t.note}
          <input
            className={field}
            maxLength={500}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              touch();
            }}
          />
        </label>
      </div>
      {row && template && !mismatch && (
        <p className="text-xs text-stone-600" data-testid="program-template">
          {t.templateOf(template.effectiveFrom, template.revision)}
        </p>
      )}
      {mismatch && (
        <div
          className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm"
          role="status"
          data-testid="program-template-changed"
        >
          <p>{t.templateChanged(effectiveFrom)}</p>
          <div>
            <button
              type="button"
              className={buttonClass.secondary}
              onClick={() => {
                load(wanted);
                touch();
              }}
            >
              {t.templateLoad(effectiveFrom)}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass.primary} disabled={busy || stale || mismatch}>
          {busy ? t.saving : t.save}
        </button>
        <button type="button" className={buttonClass.secondary} onClick={() => setOpen(false)}>
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
