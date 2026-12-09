import type { PortalEsg, PortalEsgFigures } from '@ayvo/types';
import type { Metadata } from 'next';
import { Shell } from '@/components/shell';
import { getFormat, getT } from '@/i18n/server';
import type { PortalTexts } from '@/i18n/texts';
import { PortalRefusal, PortalUnavailable } from '@/lib/backend';
import { portalEnv } from '@/lib/env';
import type { Formatters } from '@/lib/format';
import { myEsg, myHotels, portalSession } from '@/lib/portal';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).esg.title };
}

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
 * "ESG" (DRAFT for review, DEV): ONE explicitly chosen grant of the session × one period. Per
 * operations hotel of that grant and the grant's sum: cycles completed in the period, delivered
 * bottles and crates, documented litres with coverage, the period cohort's returns so far.
 * Anything without a documented basis says "not available" — never 0; CO2e is not shown.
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
  const t = L.esg;
  const thisMonth = pragueMonth();
  const from = params.from && MONTH.test(params.from) ? params.from : thisMonth;
  const to = params.to && MONTH.test(params.to) ? params.to : from;
  const grants = view.grants;
  const grantId =
    grants.find((g) => g.id === params.grant)?.id ??
    (grants.length === 1 ? grants[0]!.id : undefined);

  // Only hotels with operations today exist for ESG; an invoice-only account is refused here
  // (and has no ESG in its menu).
  const hotels = await myHotels(token);
  const operational = hotels.length > 0;
  const names = new Map(hotels.map((h) => [h.id, h.name]));
  const label = (g: (typeof grants)[number], i: number) =>
    t.grantOption(
      i + 1,
      g.hotelIds
        .map((id) => names.get(id))
        .filter(Boolean)
        .join(', ') || '—',
    );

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

  return (
    <Shell user={view.user} active="esg" testInvoices={portalEnv().APP_ENV !== 'production'}>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-stone-900">{t.title}</h1>
        <p className="text-sm text-stone-600">{t.intro}</p>
        <p className="text-xs text-amber-900" data-testid="esg-draft">
          {t.draft}
        </p>
      </div>

      {grants.length === 0 || !operational ? (
        <p className="text-sm text-stone-600" data-testid="esg-no-operations">
          {t.noGrants}
        </p>
      ) : (
        <form
          method="get"
          className="flex flex-wrap items-end gap-3 rounded-xl border border-stone-200 bg-white p-4"
          data-testid="esg-filter"
        >
          <label className="flex min-w-0 flex-col gap-1 text-sm">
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
                  {label(g, i)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-stone-600">{t.from}</span>
            <input
              type="month"
              name="from"
              defaultValue={from}
              className="rounded-md border border-stone-300 px-2 py-2"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-stone-600">{t.to}</span>
            <input
              type="month"
              name="to"
              defaultValue={to}
              className="rounded-md border border-stone-300 px-2 py-2"
            />
          </label>
          <button
            type="submit"
            className="rounded-md bg-emerald-900 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            {t.show}
          </button>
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
          <section
            className="flex flex-col gap-4 rounded-xl border border-stone-200 bg-white p-5"
            data-testid="esg-total"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-stone-900">
                {t.total} · {t.period(report.from, report.to)}
              </h2>
              <p className="text-xs text-stone-500">
                {t.asOf} {F.dateTime(report.asOf)}
              </p>
            </div>
            <p className="text-sm text-stone-600">
              {t.totalHotels(report.total.hotels.included, report.total.hotels.notOperational)}
            </p>
            <Figures f={report.total.figures} t={t} F={F} />
          </section>

          <section className="flex flex-col gap-3" data-testid="esg-hotels">
            <h2 className="text-lg font-semibold text-stone-900">{t.hotels}</h2>
            {report.hotels.map((h) => (
              <article
                key={h.hotelId}
                className="flex flex-col gap-3 rounded-xl border border-stone-200 bg-white p-4"
                data-testid="esg-hotel"
              >
                <h3 className="font-medium text-stone-900">{h.name}</h3>
                {h.window && startsLater(h.window.from, report.from) && (
                  <p className="text-xs text-stone-600" data-testid="esg-window-from">
                    {t.windowFrom(F.dateTime(h.window.from))}
                  </p>
                )}
                {h.status === 'NOT_OPERATIONAL' ? (
                  <p className="text-sm text-stone-600">{t.notOperational}</p>
                ) : (
                  <Figures f={h.figures} t={t} F={F} />
                )}
              </article>
            ))}
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl border border-dashed border-stone-300 bg-white p-4 text-sm"
            data-testid="esg-not-shown"
          >
            <h2 className="font-medium text-stone-900">{t.notShown}</h2>
            <ul className="list-disc space-y-1 pl-5 text-stone-600">
              {report.unavailable.map((u) => (
                <li key={u.metric}>{t.notShownReasons[u.metric] ?? u.metric}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Shell>
  );
}

/** The four figures with their coverage; `null` = not available (never shown as 0). */
function Figures({
  f,
  t,
  F,
}: {
  f: PortalEsgFigures | null;
  t: PortalTexts['esg'];
  F: Formatters;
}) {
  const m = t.metrics;
  if (!f) return <p className="text-sm text-stone-600">{t.na}</p>;
  const liquid = f.deliveredLiquid;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label={m.completed}
          value={String(f.completedCyclesInPeriod)}
          note={m.completedNote}
          testId="esg-completed"
        />
        <Metric
          label={m.delivered}
          value={`${f.delivered.occurrences} / ${f.delivered.crates}`}
          note={m.deliveredNote}
          testId="esg-delivered"
        />
        <Metric
          label={m.litres}
          value={liquid.litres === null ? t.na : `${F.decimal(liquid.litres)} l`}
          note={`${m.litresCoverage(liquid.occurrences, f.delivered.occurrences)}. ${m.litresNote}`}
          testId="esg-litres"
          unavailable={liquid.litres === null}
        />
        <Metric
          label={m.returned}
          value={m.returnedValue(f.cohortReturnedSoFar.returned, f.cohortReturnedSoFar.delivered)}
          note={m.returnedNote}
          testId="esg-returned"
        />
      </dl>
      {(f.excluded.length > 0 || liquid.unconverted.length > 0) && (
        <p className="text-xs text-stone-600" data-testid="esg-excluded">
          {f.excluded.length > 0 &&
            `${t.excluded}: ${f.excluded
              .map((e) => `${e.occurrences} × ${t.reasons[e.reason] ?? e.reason}`)
              .join(', ')}. `}
          {liquid.unconverted.length > 0 &&
            `${t.unconverted}: ${liquid.unconverted
              .map((u) => `${F.decimal(u.quantity)} ${u.unit}`)
              .join(', ')}.`}
        </p>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  note,
  testId,
  unavailable = false,
}: {
  label: string;
  value: string;
  note: string;
  testId: string;
  unavailable?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-stone-50 p-3" data-testid={testId}>
      <dt className="text-xs font-medium text-stone-600">{label}</dt>
      <dd
        className={`text-2xl font-semibold tabular-nums ${unavailable ? 'text-base font-normal text-stone-500' : 'text-stone-900'}`}
      >
        {value}
      </dd>
      <dd className="text-xs text-stone-500">{note}</dd>
    </div>
  );
}
