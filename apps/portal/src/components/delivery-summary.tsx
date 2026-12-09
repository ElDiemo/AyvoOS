import type { PortalDeliveries, PortalDelivery } from '@ayvo/types';
import { getFormat, getT } from '@/i18n/server';
import type { PortalTexts } from '@/i18n/texts';
import type { Formatters } from '@/lib/format';

/**
 * A hotel's deliveries at a glance (owner 2026-11-11, hotel-first): the nearest REAL order — one
 * the carrier has or is about to take first, else the soonest planned one — how many other current
 * orders there are, and apart from them the nearest day of the switched-on supply plan that has no
 * order yet. Built only from the contract's answer: states are the core's (from real events), the
 * plan days only from an active plan; nothing is estimated.
 */
export function summarize(d: PortalDeliveries) {
  const current = d.inProgress[0] ?? d.planned[0] ?? null;
  return {
    current,
    otherOrders: d.inProgress.length + d.planned.length - (current ? 1 : 0),
    nextPlanDay: d.upcoming[0] ?? null,
    lastDelivered: d.delivered[0] ?? null,
  };
}

const tone: Record<PortalDelivery['state'], { pill: string; dot: string }> = {
  PLANNED: { pill: 'bg-stone-50 text-stone-700 ring-stone-200', dot: 'bg-stone-400' },
  PREPARED: { pill: 'bg-amber-50 text-amber-900 ring-amber-200/80', dot: 'bg-amber-500' },
  READY_FOR_PICKUP: { pill: 'bg-amber-50 text-amber-900 ring-amber-200/80', dot: 'bg-amber-500' },
  IN_TRANSIT: { pill: 'bg-sky-50 text-sky-900 ring-sky-200/80', dot: 'bg-sky-500' },
  DELIVERED: { pill: 'bg-emerald-50 text-emerald-900 ring-emerald-200/80', dot: 'bg-emerald-600' },
};

/** The order's state as the hotel sees it (the core's, from real events). */
export async function StatePill({ state }: { state: PortalDelivery['state'] }) {
  const L = await getT();
  const t = L.deliveries;
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${tone[state].pill}`}
      data-testid="state"
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${tone[state].dot}`} />
      {t.states[state]}
    </span>
  );
}

/** The same words as `orderWhen`, its date set apart in weight (no other change of text). */
export async function OrderWhen({ d, today }: { d: PortalDelivery; today: string }) {
  const [before, date, after] = orderWhenParts(
    (await getT()).deliveries,
    await getFormat(),
    d,
    today,
  );
  if (date === undefined) return <span className="font-medium text-stone-900">{before}</span>;
  return (
    <span className="text-stone-600">
      {before}
      <span className="font-semibold text-stone-900 tabular-nums">{date}</span>
      {after}
    </span>
  );
}

/** The marker of a supply-plan day: indicative, never an order. */
export async function PlanBadge() {
  const L = await getT();
  const t = L.deliveries;
  return (
    <span className="inline-flex h-5 items-center rounded-md border border-dashed border-stone-400/80 px-1.5 text-[11px] font-medium text-stone-600">
      {t.planBadge}
    </span>
  );
}

/** The portal's two button weights (one look for every card and line). */
export const primaryButton =
  'inline-flex h-10 items-center justify-center rounded-lg bg-emerald-900 px-4 text-sm font-semibold whitespace-nowrap text-white shadow-sm transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800';
/** A white surface: soft border and shadow, rounded. */
export const surface =
  'rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04),0_1px_3px_rgba(28,25,23,0.05)]';
/** A small section label. */
export const label = 'text-[11px] font-medium tracking-wider text-stone-500 uppercase';

/**
 * When, for an order — always the PLANNED SHIP day, never an arrival: handed to the carrier (its
 * reported moment), else the planned ship day; a ship day that has passed before the order left
 * says "Odešleme co nejdřív" (never "Na cestě" without the carrier's event).
 */
export function orderWhen(
  t: PortalTexts['deliveries'],
  F: Formatters,
  d: PortalDelivery,
  today: string,
): string {
  return orderWhenParts(t, F, d, today).join('');
}

/** `orderWhen` as [text before the date, the date, text after] — in any language's word order. */
function orderWhenParts(
  t: PortalTexts['deliveries'],
  F: Formatters,
  d: PortalDelivery,
  today: string,
): [string, string?, string?] {
  const around = (sentence: (date: string) => string, date: string): [string, string, string] => {
    const MARK = '\u0000';
    const [before = '', after = ''] = sentence(MARK).split(MARK);
    return [before, date, after];
  };
  if (d.state === 'DELIVERED' && d.deliveredAt) {
    return around(t.deliveredOn, F.dateTime(d.deliveredAt));
  }
  if (d.handedOverAt) return around(t.handedOverOn, F.dateTime(d.handedOverAt));
  if (d.state !== 'IN_TRANSIT' && d.shipDate < today) return [t.asap];
  return around(t.shipOn, F.date(d.shipDate));
}

/** Products in whole crates, in one short line ("Tekuté mýdlo 330 ml · 1 bedna"). */
export function itemsLine(
  t: PortalTexts['deliveries'],
  lines: { product: string; crates: number }[],
): string {
  if (lines.length === 0) return '';
  const first = `${lines[0]!.product} · ${t.crates(lines[0]!.crates)}`;
  return lines.length === 1 ? first : `${first} ${t.moreProducts(lines.length - 1)}`;
}

/** Today in Europe/Prague as YYYY-MM-DD (ship days are calendar days of that zone). */
export function pragueToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(now);
}
