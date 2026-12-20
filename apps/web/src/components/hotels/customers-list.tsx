'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { RowActions, type RowAction } from '@/components/row-actions';
import { buttonClass, EmptyState, inputClass } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { rowActionsCs } from '@/i18n/cs/row-actions';
import { KindTile, SearchIcon } from './customer-icons';
import {
  CUSTOMER_FILTER_KEYS,
  type CustomerFilter,
  type CustomerItem,
  type TypeOption,
  cityOptions,
  countryName,
  countryOptions,
  filterCustomers,
  isFiltered,
  readFilter,
  siteOptions,
  toQuery,
  typeChoiceShown,
  typeOptions,
  withCountry,
} from '@/lib/customer-filter';

export interface CustomerRow {
  item: CustomerItem;
  actions: RowAction[];
  note?: string;
}

const cols =
  'md:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1fr)_6rem] md:items-center';
const hrefOf = (i: CustomerItem) =>
  i.kind === 'HOTEL' ? `/hotels/${i.code}` : `/hotels/facilities/${i.code}`;
/** Per signed-in user (their id only, never a token); other users' entries are removed. */
const STORAGE = 'ayvo.customers.filter.';
const c = t.customers;

/**
 * Zákazníci (owner 2026-12-19, revize-3; ADR 0053): one compact, filterable list of the customers
 * the user may see — hotels (hotels:read) and facilities (facilities:read), each loaded by the page
 * only with its own permission (no further API call here). Search by name or code (any case, any diacritics) and selects for type, country, city
 * (by country; the same city in two countries told apart) and the serving AYVO site (never the
 * customer's location). The choice lives in the URL and is kept for the return from a detail.
 */
export function CustomersList({
  rows,
  types: available,
  initial,
  userId,
}: {
  rows: CustomerRow[];
  /** Selectable types the server offers (Hotel with hotels:read, active facility types). */
  types: TypeOption[];
  initial: Partial<Record<keyof CustomerFilter, string>>;
  /** The signed-in user: the tab remembers the choice per user, never across accounts. */
  userId: string;
}) {
  const key = `${STORAGE}${userId}`;
  const hotels = useMemo(() => rows.map((r) => r.item), [rows]);
  const types = useMemo(() => typeOptions(hotels, available), [hotels, available]);
  const [filter, setFilter] = useState<CustomerFilter>(() => readFilter(initial, hotels, types));

  // Opened without a choice in the URL (the breadcrumb, the menu): the last choice of this tab.
  useEffect(() => {
    if (isFiltered(readFilter(initial))) return;
    try {
      // Another account in this tab never gets the previous one's search or choice.
      for (const k of Object.keys(sessionStorage))
        if (k.startsWith(STORAGE) && k !== key) sessionStorage.removeItem(k);
      const saved = sessionStorage.getItem(key);
      if (saved) setFilter(readFilter(JSON.parse(saved) as Record<string, string>, hotels, types));
    } catch {
      // No storage (private window …): start with everything.
    }
    // Only once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The URL and this tab remember the choice (no navigation, no server round trip).
  useEffect(() => {
    const query = toQuery(filter);
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
    try {
      sessionStorage.setItem(key, JSON.stringify(filter));
    } catch {
      // Not remembered; the URL still carries it.
    }
  }, [filter, key]);

  const shownCodes = new Set(filterCustomers(hotels, filter).map((h) => h.code));
  const shown = rows.filter((r) => shownCodes.has(r.item.code));
  const cities = cityOptions(hotels, filter.country);
  const showType = typeChoiceShown(types);
  const set = (key: keyof CustomerFilter, value: string) =>
    setFilter((f) => (key === 'country' ? withCountry(f, value, hotels) : { ...f, [key]: value }));
  const labelClass = 'flex min-w-0 flex-col gap-1.5 text-sm font-medium text-stone-600';
  const select = (
    key: Exclude<keyof CustomerFilter, 'q'>,
    label: string,
    all: string,
    options: { value: string; label: string; inactive?: boolean }[],
  ) => (
    <label className="flex max-w-full min-w-[calc(50%-0.375rem)] shrink-0 grow basis-auto flex-col gap-1.5 text-sm font-medium text-stone-600 sm:min-w-40">
      {label}
      <select
        // Sized by the chosen option (never clipped: the row wraps instead), at least the
        // label's width; the label grows to fill its row.
        className={`${inputClass.replace('w-full', 'w-auto')} min-w-full max-w-full pr-9 [field-sizing:content]`}
        value={filter[key]}
        onChange={(e) => set(key, e.target.value)}
        data-testid={`customers-filter-${key}`}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.inactive ? `${o.label} ${c.inactiveType}` : o.label}
          </option>
        ))}
      </select>
    </label>
  );

  const typeLabel = (h: CustomerItem) =>
    h.typeActive ? h.typeName : `${h.typeName} ${c.inactiveType}`;
  const capacityLabel = (h: CustomerItem) =>
    h.capacity ? t.facilities.count(h.capacity.value, h.capacity.unit) : null;

  return (
    <>
      {/* One row of filters on a computer: search, type, country, city, site. */}
      <div
        role="search"
        aria-label={c.filters}
        // One row when everything fits at its full text, otherwise wrapped by content width
        // (never a clipped choice); two columns on a phone.
        className="mb-4 flex flex-wrap items-end gap-3"
      >
        <label className={`basis-full grow-[3] sm:basis-64 ${labelClass}`}>
          {c.search}
          <span className="relative block">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              className={`${inputClass} pl-9`}
              placeholder={c.searchPlaceholder}
              value={filter.q}
              onChange={(e) => set('q', e.target.value)}
              data-testid="customers-filter-q"
            />
          </span>
        </label>
        {/* Only with more than one type to choose from (one type: no select at all). */}
        {showType && select('type', c.type, c.allTypes, types)}
        {select('country', c.country, c.allCountries, countryOptions(hotels))}
        {select('city', c.city, c.allCities, cities)}
        {select('site', c.site, c.allSites, siteOptions(hotels))}
      </div>
      <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-2 text-sm">
        <p aria-live="polite" data-testid="customers-count" className="font-medium text-stone-700">
          {c.shown(shown.length, rows.length)}
        </p>
        {isFiltered(filter) && (
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={() =>
              setFilter(readFilter(Object.fromEntries(CUSTOMER_FILTER_KEYS.map((k) => [k, '']))))
            }
          >
            {c.reset}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <EmptyState>{c.noMatch}</EmptyState>
      ) : (
        <div className="rounded-xl border border-stone-200 bg-white">
          <div
            aria-hidden="true"
            className={`hidden gap-x-4 rounded-t-xl border-b border-stone-200 bg-stone-100/70 px-4 py-3 text-xs font-medium text-stone-600 md:grid ${cols}`}
          >
            <span>{c.nameColumn}</span>
            <span>{c.typeColumn}</span>
            <span>{c.placeColumn}</span>
            <span>{c.siteColumn}</span>
            <span className="sr-only">{rowActionsCs.column}</span>
          </div>
          <ul data-testid="hotels">
            {shown.map(({ item: h, actions, note }) => (
              <li
                key={h.code}
                data-testid={`hotel-${h.code}`}
                className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 border-t border-stone-200 px-4 py-3.5 text-sm first:border-t-0 focus-within:bg-stone-50 ${cols}`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <KindTile kind={h.kind} />
                  <div className="min-w-0">
                    <Link
                      href={hrefOf(h)}
                      className="font-semibold text-stone-900 underline-offset-2 wrap-anywhere hover:underline"
                      data-testid="hotel-name"
                    >
                      {h.name}
                    </Link>
                    <p className="font-mono text-xs text-stone-500">{h.code}</p>
                  </div>
                </div>
                <div className="col-start-2 row-start-1 justify-self-end md:order-last md:col-start-auto md:row-start-auto">
                  <RowActions
                    record={h.name}
                    actions={actions}
                    note={note}
                    testId={`hotel-actions-${h.code}`}
                    compact
                  />
                </div>
                {/* Phones: type and place side by side, the serving site below (the design). */}
                <div className="col-span-2 grid grid-cols-2 gap-x-4 md:contents">
                  <div className="min-w-0">
                    <p className="text-stone-900 wrap-anywhere" data-testid="customer-type">
                      {typeLabel(h)}
                    </p>
                    {capacityLabel(h) && (
                      <p className="text-xs text-stone-500">{capacityLabel(h)}</p>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-stone-900 wrap-anywhere">{h.city}</p>
                    <p className="text-xs text-stone-500">{countryName(h.countryCode)}</p>
                  </div>
                </div>
                <div className="col-span-2 min-w-0 md:col-span-1">
                  <p className="text-stone-900 wrap-anywhere max-md:hidden">
                    {h.fulfillmentSite.name}
                  </p>
                  <p className="text-xs text-stone-500 max-md:hidden">{h.fulfillmentSite.code}</p>
                  <p className="text-xs text-stone-500 md:hidden">
                    {c.servedBy(h.fulfillmentSite.name, h.fulfillmentSite.code)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
