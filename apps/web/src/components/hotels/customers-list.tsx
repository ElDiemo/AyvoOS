'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { RowActions, type RowAction } from '@/components/row-actions';
import { buttonClass, EmptyState, inputClass } from '@/components/ui';
import { hotelsCs as t } from '@/i18n/cs/hotels';
import { rowActionsCs } from '@/i18n/cs/row-actions';
import {
  CUSTOMER_FILTER_KEYS,
  type CustomerFilter,
  type CustomerItem,
  type TypeOption,
  cityOptions,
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
  'md:grid-cols-[minmax(0,1.5fr)_6rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)_9.5rem] md:items-center';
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
  const select = (
    key: Exclude<keyof CustomerFilter, 'q'>,
    label: string,
    all: string,
    options: { value: string; label: string; inactive?: boolean }[],
  ) => (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-stone-600">
      {label}
      <select
        className={inputClass}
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

  return (
    <>
      <div
        role="search"
        aria-label={c.filters}
        className={`mb-3 grid grid-cols-2 items-end gap-2 ${showType ? 'lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]' : 'lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]'}`}
      >
        <label className="col-span-2 flex min-w-0 flex-col gap-1 text-xs font-medium text-stone-600 lg:col-span-1">
          {c.search}
          <input
            type="search"
            className={inputClass}
            placeholder={c.searchPlaceholder}
            value={filter.q}
            onChange={(e) => set('q', e.target.value)}
            data-testid="customers-filter-q"
          />
        </label>
        {/* Only with more than one type to choose from (one type: no select at all). */}
        {showType && select('type', c.type, c.allTypes, types)}
        {select('country', c.country, c.allCountries, countryOptions(hotels))}
        {select('city', c.city, c.allCities, cities)}
        {select('site', c.site, c.allSites, siteOptions(hotels))}
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p aria-live="polite" data-testid="customers-count" className="text-stone-600">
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
        <>
          <div
            aria-hidden="true"
            className={`hidden gap-x-4 border-b border-stone-200 pb-2 text-xs font-medium uppercase tracking-wide text-stone-500 md:grid ${cols}`}
          >
            <span>{c.nameColumn}</span>
            <span>{t.columns.code}</span>
            <span>{t.columns.city}</span>
            <span>{t.columns.country}</span>
            <span>{t.columns.site}</span>
            <span className="text-right">{rowActionsCs.column}</span>
          </div>
          <ul data-testid="hotels">
            {shown.map(({ item: h, actions, note }) => (
              <li
                key={h.code}
                data-testid={`hotel-${h.code}`}
                className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-t border-stone-100 py-2.5 text-sm first:border-t-0 focus-within:bg-stone-50 ${cols}`}
              >
                <div className="min-w-0">
                  <Link
                    href={hrefOf(h)}
                    className="font-medium underline-offset-2 wrap-anywhere hover:underline"
                    data-testid="hotel-name"
                  >
                    {h.name}
                  </Link>
                  {/* The type, once there is more than one (an inactive one stays marked). */}
                  {showType && (
                    <p className="text-xs text-stone-500" data-testid="customer-type">
                      {h.typeActive ? h.typeName : `${h.typeName} ${c.inactiveType}`}
                    </p>
                  )}
                  <p className="text-xs text-stone-500 wrap-anywhere md:hidden">
                    <span className="font-mono">{h.code}</span> · {h.city}, {h.countryCode}
                  </p>
                </div>
                <span className="hidden font-mono md:block">{h.code}</span>
                <span className="hidden wrap-anywhere md:block">{h.city}</span>
                <span className="hidden md:block">{h.countryCode}</span>
                <div className="col-start-1 row-start-2 md:col-start-auto md:row-start-auto">
                  <div className="flex min-w-0 gap-2 wrap-anywhere md:block">
                    <span className="text-xs text-stone-500 md:sr-only">{t.columns.site}:</span>
                    <span>
                      {h.fulfillmentSite.name} ({h.fulfillmentSite.code})
                    </span>
                  </div>
                </div>
                <div className="col-start-2 row-span-2 row-start-1 justify-self-end md:col-start-auto md:row-span-1 md:row-start-auto">
                  <RowActions
                    record={h.name}
                    actions={actions}
                    note={note}
                    testId={`hotel-actions-${h.code}`}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
