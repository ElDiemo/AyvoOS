import type { PortalEsg, PortalEsgFigures, PortalEsgHotel } from '@ayvo/types';
import type { Metadata } from 'next';
import { Shell } from '@/components/shell';
import { LOCALES } from '@/i18n';
import { getFormat, getT, portalLanguage } from '@/i18n/server';
import type { PortalTexts } from '@/i18n/texts';
import { PortalRefusal, PortalUnavailable } from '@/lib/backend';
import { portalEnv } from '@/lib/env';
import type { Formatters } from '@/lib/format';
import { myEsg, myHotels, portalSession } from '@/lib/portal';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).esg.title };
}

type T = PortalTexts['esg'];
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** An instant as "YYYY-MM-DD HH:mm" in Europe/Prague (sortable). */
const pragueStamp = (iso: string) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
/** Whether this account's access to the hotel began after the period started (a shorter view). */
const startsLater = (windowFrom: string, periodFrom: string) =>
  pragueStamp(windowFrom) > `${periodFrom}-01 00:00`;
/** This month in Europe/Prague (YYYY-MM). */
const pragueMonth = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .slice(0, 7);

/**
 * "ESG" — one tab of the hotel portal: ONE explicitly chosen grant of the session × one period,
 * from the same read model (DTO). A short head, the grant and period, ONE summary (the key result
 * first: deliveries in reused bottles), a quick comparison of the grant's hotels (a table on wide
 * screens, compact expandable rows on phones) and one methodology. Anything without a documented
 * basis says "not available" — never 0; no CO2e, consumption, trend or export.
 */
export default async function EsgPage({
  searchParams,
}: {
  searchParams: Promise<{ grant?: string; from?: string; to?: string }>;
}) {
  const { token, view } = await portalSession();
  const params = await searchParams;
  const L = await getT();
  const F = await getFormat();
  const locale = LOCALES[await portalLanguage()];
  const t = L.esg;
  const thisMonth = pragueMonth();
  const from = params.from && MONTH.test(params.from) ? params.from : thisMonth;
  const to = params.to && MONTH.test(params.to) ? params.to : from;
  const grants = view.grants;
  const grantId =
    grants.find((g) => g.id === params.grant)?.id ??
    (grants.length === 1 ? grants[0]!.id : undefined);
  const env = portalEnv().APP_ENV;

  // Only hotels with operations today exist for ESG; an invoice-only account is refused here
  // (and has no ESG in its menu).
  const hotels = await myHotels(token);
  const operational = hotels.length > 0;
  const names = new Map(hotels.map((h) => [h.id, h.name]));
  const hotelsOf = (g: (typeof grants)[number]) =>
    g.hotelIds
      .map((id) => names.get(id))
      .filter(Boolean)
      .join(', ') || '—';
  const chosen = grants.find((g) => g.id === grantId);

  let report: PortalEsg | null = null;
  let problem: string | null = null;
  if (grantId && operational) {
    try {
      report = await myEsg(token, grantId, from, to);
    } catch (error) {
      if (error instanceof PortalRefusal)
        problem = error.code === 'ESG_PERIOD_INVALID' ? t.invalidPeriod : t.notFound;
      else if (error instanceof PortalUnavailable) problem = t.unavailableReport;
      else throw error;
    }
  }
  const monthName = (m: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${m}-15T12:00:00Z`),
    );
  const period = (a: string, b: string) =>
    a === b ? monthName(a) : `${monthName(a)} – ${monthName(b)}`;

  return (
    <Shell user={view.user} active="esg" testInvoices={env !== 'production'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold text-stone-900 sm:text-3xl">{t.title}</h1>
          <p className="text-sm text-stone-600">{t.ui.intro}</p>
        </div>
        {/* The isolated demo runs with APP_ENV=test; DEV keeps its existing test banner. */}
        {env === 'test' && (
          <span
            className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900"
            data-testid="esg-synthetic"
          >
            {t.ui.demo}
          </span>
        )}
      </div>

      {grants.length === 0 || !operational ? (
        <p className="text-sm text-stone-600" data-testid="esg-no-operations">
          {t.noGrants}
        </p>
      ) : (
        <form
          method="get"
          className="flex flex-col gap-4 rounded-xl border border-stone-200 bg-white p-4 md:flex-row md:items-end md:justify-between"
          data-testid="esg-filter"
        >
          {grants.length > 1 ? (
            <label className="flex min-w-0 flex-col gap-1 text-sm md:flex-1">
              <span className="text-stone-600">{t.grant}</span>
              <select
                name="grant"
                defaultValue={grantId ?? ''}
                required
                className="max-w-full rounded-md border border-stone-300 bg-white px-2 py-2"
              >
                {!grantId && (
                  <option value="" disabled>
                    {t.chooseGrant}
                  </option>
                )}
                {grants.map((g, i) => (
                  <option key={g.id} value={g.id}>
                    {t.grantOption(i + 1, hotelsOf(g))}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="flex min-w-0 flex-col gap-0.5 md:flex-1" data-testid="esg-grant">
              <input type="hidden" name="grant" value={grantId ?? ''} />
              {/* One hotel: its name. Several: only their count — the names are in the rows below. */}
              {chosen && chosen.hotelIds.length === 1 ? (
                <p className="line-clamp-2 font-semibold text-stone-900">{hotelsOf(chosen)}</p>
              ) : (
                <p className="font-semibold text-stone-900">
                  {t.ui.hotelsInView(chosen?.hotelIds.length ?? 0)}
                </p>
              )}
            </div>
          )}
          <div className="grid shrink-0 grid-cols-2 items-end gap-2 sm:flex">
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-stone-600">{t.from}</span>
              <input
                type="month"
                name="from"
                defaultValue={from}
                className="w-full min-w-0 rounded-md border border-stone-300 bg-white px-2 py-2 sm:w-44"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-stone-600">{t.to}</span>
              <input
                type="month"
                name="to"
                defaultValue={to}
                className="w-full min-w-0 rounded-md border border-stone-300 bg-white px-2 py-2 sm:w-44"
              />
            </label>
            <button
              type="submit"
              className="col-span-2 rounded-md bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"
            >
              {t.show}
            </button>
          </div>
        </form>
      )}

      {grants.length > 1 && !grantId && <p className="text-sm text-stone-700">{t.pickGrant}</p>}
      {problem && (
        <p role="alert" className="text-sm text-amber-900" data-testid="esg-problem">
          {problem}
        </p>
      )}

      {report && (
        <>
          <section className="flex flex-col gap-3" data-testid="esg-total">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-lg font-semibold text-stone-900">
                {t.ui.summary} ·{' '}
                <span className="font-normal">{period(report.from, report.to)}</span>
              </h2>
              <p className="text-sm text-stone-500">
                {t.asOf} {F.dateTime(report.asOf)}
              </p>
            </div>
            {report.total.figures ? (
              <Summary locale={locale} f={report.total.figures} t={t} F={F} />
            ) : (
              <p className="text-sm text-stone-600">{t.na}</p>
            )}
          </section>

          <section className="flex flex-col gap-3" data-testid="esg-hotels">
            <h2 className="text-lg font-semibold text-stone-900">{t.ui.overview}</h2>
            <HotelTable report={report} t={t} F={F} />
            <HotelRows report={report} t={t} F={F} />
          </section>

          <Methodology report={report} t={t} F={F} />
        </>
      )}
    </Shell>
  );
}

const reusedValue = (f: PortalEsgFigures, t: T) =>
  f.reuse.occurrences === null ? t.na : String(f.reuse.occurrences);
const litresValue = (litres: string | null, t: T, F: Formatters) =>
  litres === null ? t.na : `${F.decimal(litres)} l`;

/** The one summary: the key result (reused bottles) first, then the four supporting figures. */
function Summary({
  f,
  t,
  F,
  locale,
}: {
  f: PortalEsgFigures;
  t: T;
  F: Formatters;
  locale: string;
}) {
  // This is the existing grant's observed cohort to date, not the next-month KPI.
  const { returned, delivered } = f.cohortReturnedSoFar;
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const ratio = (count: number | null, total: number) =>
    count !== null && total > 0 && count >= 0 && count <= total ? count / total : null;
  const returns = ratio(returned, delivered);
  const reuse = ratio(f.reuse.occurrences, f.delivered.occurrences);
  const reuseNA = f.reuse.occurrences === null;
  return (
    <div className="grid grid-cols-2 gap-3 [overflow-wrap:anywhere] lg:grid-cols-4">
      <div
        className="col-span-2 flex flex-col gap-3 rounded-2xl border border-stone-200 bg-[#faf8f3] p-5 sm:flex-row sm:items-end sm:justify-between lg:col-span-4"
        data-testid="esg-reused"
      >
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold text-emerald-950">{t.ui.reused}</p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span
              className={
                reuseNA
                  ? 'text-base text-stone-600'
                  : 'font-serif text-4xl font-medium text-emerald-900 tabular-nums'
              }
            >
              {reusedValue(f, t)}
            </span>
            {!reuseNA && (
              <span className="text-sm text-stone-600">
                {t.ui.reusedOf(f.delivered.occurrences)}
              </span>
            )}
          </p>
          {reuseNA && <p className="text-xs text-stone-600">{t.ui.reusedNA}</p>}
        </div>
        <div className="flex flex-col gap-1 sm:text-right" data-testid="esg-reused-litres">
          <p className="text-xs font-medium text-stone-600">{t.ui.reusedLitres}</p>
          <p className="font-serif text-3xl font-medium text-stone-900 tabular-nums">
            {reuseNA ? t.na : litresValue(f.reuse.litres, t, F)}
          </p>
        </div>
      </div>
      <Tile
        label={t.ui.bottles}
        value={String(f.delivered.occurrences)}
        hint={t.ui.crates(f.delivered.crates)}
        testId="esg-delivered"
      />
      <Tile
        label={t.ui.litres}
        value={litresValue(f.deliveredLiquid.litres, t, F)}
        hint={t.ui.litresHint(f.deliveredLiquid.occurrences, f.delivered.occurrences)}
        testId="esg-litres"
        muted={f.deliveredLiquid.litres === null}
      />
      <Tile
        label={t.ui.completed}
        value={String(f.completedCyclesInPeriod)}
        hint={t.metrics.completedNote}
        testId="esg-completed"
      />
      <Tile
        label={t.ui.returned}
        value={t.metrics.returnedValue(
          f.cohortReturnedSoFar.returned,
          f.cohortReturnedSoFar.delivered,
        )}
        hint={t.ui.returnedHint}
        testId="esg-returned"
      />
      <div
        className="col-span-2 grid gap-5 border-t border-stone-200 py-4 sm:grid-cols-2 lg:col-span-4"
        data-testid="esg-cohort-ratios"
      >
        {(
          [
            [t.ui.reused, reuse, '#065f46'],
            [t.ui.returned, returns, '#946a30'],
          ] as const
        ).map(([name, value, color]) => (
          <div key={color} className="flex min-w-0 flex-col justify-end gap-2">
            <div className="flex items-end justify-between gap-2 text-sm text-stone-700">
              <span>{name}</span>
              <strong className="shrink-0 tabular-nums">
                {value === null ? t.na : percent.format(value)}
              </strong>
            </div>
            {value !== null ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 100 1"
                preserveAspectRatio="none"
                className="h-2 w-full rounded-full bg-stone-100"
              >
                <rect width={value * 100} height="1" fill={color} />
              </svg>
            ) : (
              <div className="h-2" aria-hidden="true" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
  testId,
  muted = false,
}: {
  label: string;
  value: string;
  hint: string;
  testId: string;
  muted?: boolean;
}) {
  return (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-xl border border-stone-200 bg-white p-3 sm:p-4"
      data-testid={testId}
    >
      <p className="text-xs font-medium tracking-wide text-stone-600 uppercase">{label}</p>
      <p
        className={
          muted
            ? 'text-base text-stone-600'
            : 'font-serif text-3xl font-medium text-stone-900 tabular-nums'
        }
      >
        {value}
      </p>
      <p className="text-xs text-stone-500">{hint}</p>
    </div>
  );
}

/** The values of one hotel in the comparison (strings; "not available" never as 0). */
function cells(h: PortalEsgHotel, t: T, F: Formatters) {
  const f = h.figures;
  if (!f) return null;
  return {
    bottles: `${f.delivered.occurrences} / ${f.delivered.crates}`,
    reused: reusedValue(f, t),
    litres: litresValue(f.deliveredLiquid.litres, t, F),
    completed: String(f.completedCyclesInPeriod),
    returned: t.metrics.returnedValue(
      f.cohortReturnedSoFar.returned,
      f.cohortReturnedSoFar.delivered,
    ),
  };
}

function WindowNote({ h, from, t, F }: { h: PortalEsgHotel; from: string; t: T; F: Formatters }) {
  if (!h.window || !startsLater(h.window.from, from)) return null;
  return (
    <p className="text-xs font-normal text-stone-500" data-testid="esg-window-from">
      {t.windowFrom(F.dateTime(h.window.from))}
    </p>
  );
}

/** Wide screens: one table row per hotel. */
function HotelTable({ report, t, F }: { report: PortalEsg; t: T; F: Formatters }) {
  const u = t.ui;
  const heads = [u.colHotel, u.colBottles, u.colReused, u.colLitres, u.colCompleted, u.colReturned];
  return (
    <div className="hidden overflow-hidden rounded-xl border border-stone-200 bg-white md:block">
      <table className="w-full text-left text-sm" data-testid="esg-hotel-table">
        <thead className="bg-stone-100/70 text-xs text-stone-600">
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col" className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200">
          {report.hotels.map((h) => {
            const c = cells(h, t, F);
            return (
              <tr key={h.hotelId} data-testid="esg-hotel">
                <th scope="row" className="px-4 py-3 align-top font-semibold text-stone-900">
                  {h.name}
                  <WindowNote h={h} from={report.from} t={t} F={F} />
                </th>
                {c ? (
                  <>
                    <td className="px-4 py-3 align-top tabular-nums">{c.bottles}</td>
                    <td className="px-4 py-3 align-top font-semibold text-emerald-900 tabular-nums">
                      {c.reused}
                    </td>
                    <td className="px-4 py-3 align-top tabular-nums">{c.litres}</td>
                    <td className="px-4 py-3 align-top tabular-nums">{c.completed}</td>
                    <td className="px-4 py-3 align-top tabular-nums">{c.returned}</td>
                  </>
                ) : (
                  <td colSpan={5} className="px-4 py-3 align-top text-stone-600">
                    {t.notOperational}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Phones: one compact row per hotel with its main values; the details expand (keyboard too). */
function HotelRows({ report, t, F }: { report: PortalEsg; t: T; F: Formatters }) {
  const u = t.ui;
  return (
    <ul
      className="divide-y divide-stone-200 overflow-hidden rounded-xl border border-stone-200 bg-white md:hidden"
      data-testid="esg-hotel-rows"
    >
      {report.hotels.map((h) => {
        const c = cells(h, t, F);
        return (
          <li key={h.hotelId}>
            <details className="group" data-testid="esg-hotel-row">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-900 [&::-webkit-details-marker]:hidden">
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold text-stone-900">{h.name}</span>
                  <span className="text-xs font-medium text-stone-600">
                    {c && h.figures
                      ? u.rowSummary(h.figures.delivered.occurrences, c.reused)
                      : t.notOperational}
                  </span>
                </span>
                <span
                  aria-hidden
                  className="shrink-0 text-stone-500 transition-transform group-open:rotate-90"
                >
                  ›
                </span>
              </summary>
              <div className="flex flex-col gap-2 px-4 pb-4">
                <WindowNote h={h} from={report.from} t={t} F={F} />
                {c && (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    {(
                      [
                        [u.colBottles, c.bottles],
                        [u.colReused, c.reused],
                        [u.colLitres, c.litres],
                        [u.colCompleted, c.completed],
                        [u.colReturned, c.returned],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k} className="flex flex-col">
                        <dt className="text-xs text-stone-500">{k}</dt>
                        <dd className="font-medium text-stone-900 tabular-nums">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

/** One methodology: what each figure means and where it comes from, coverage, what is not shown. */
function Methodology({ report, t, F }: { report: PortalEsg; t: T; F: Formatters }) {
  const u = t.ui;
  const m = t.metrics;
  const f = report.total.figures;
  return (
    <details
      className="group rounded-xl border border-stone-200 bg-white"
      data-testid="esg-methodology"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-stone-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-900 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="transition-transform group-open:rotate-90">
          ▸
        </span>
        {u.methodology}
      </summary>
      <div className="flex flex-col gap-4 border-t border-stone-200 px-4 py-4 text-sm text-stone-700">
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold text-stone-900">{u.terms}</h3>
          <dl className="flex flex-col gap-2">
            {(
              [
                [u.reused, u.reusedNote],
                [u.bottles, m.deliveredNote],
                [u.litres, m.litresNote],
                [u.completed, m.completedNote],
                [u.returned, m.returnedNote],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="font-medium text-stone-900">{k}</dt>
                <dd className="text-stone-600">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        {f && (
          <div className="flex flex-col gap-1" data-testid="esg-coverage">
            <h3 className="font-semibold text-stone-900">{u.coverage}</h3>
            <ul className="list-disc space-y-1 pl-5 text-stone-600">
              <li>
                {u.firstFill}: {f.reuse.firstFill}
              </li>
              <li>
                {u.undocumented}: {f.reuse.undocumented}
              </li>
              <li>{u.litresHint(f.deliveredLiquid.occurrences, f.delivered.occurrences)}</li>
              {f.excluded.map((e) => (
                <li key={e.reason} data-testid="esg-excluded">
                  {t.excluded}: {e.occurrences} × {t.reasons[e.reason] ?? e.reason}
                </li>
              ))}
              {f.deliveredLiquid.unconverted.map((x) => (
                <li key={x.unit}>
                  {t.unconverted}: {F.decimal(x.quantity)} {x.unit}
                </li>
              ))}
              {report.total.hotels.notOperational > 0 && (
                <li>
                  {t.totalHotels(report.total.hotels.included, report.total.hotels.notOperational)}
                </li>
              )}
            </ul>
          </div>
        )}
        <div className="flex flex-col gap-1" data-testid="esg-not-shown">
          <h3 className="font-semibold text-stone-900">{u.unavailableTitle}</h3>
          <ul className="list-disc space-y-1 pl-5 text-stone-600">
            {report.unavailable.map((x) => (
              <li key={x.metric}>{t.notShownReasons[x.metric] ?? x.metric}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-stone-500" data-testid="esg-draft">
          {t.draft}
        </p>
      </div>
    </details>
  );
}
