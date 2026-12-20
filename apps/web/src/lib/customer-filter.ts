import type { FacilitySummary, HotelSummary } from '@ayvo/types';

/**
 * The filter of Zákazníci (owner 2026-12-19, revize-3; ADR 0053), pure. It runs over one list of
 * two sources: hotels and facilities, each loaded only with its own permission. Options come only
 * from what was loaded, plus the active types the server offers, so nothing of a source the user
 * may not read is shown. Search ignores case and diacritics and matches the name or the code.
 * The city is tied to its country (`CZ|Praha`), and the serving AYVO site is chosen by its code.
 * A place is always kind + code, never a bare number.
 */
export interface CustomerFilter {
  q: string;
  type: string;
  country: string;
  city: string;
  site: string;
}
export const CUSTOMER_FILTER_KEYS = ['q', 'type', 'country', 'city', 'site'] as const;
/** The type value of hotels; a facility type is named by its id (never "HOTEL"). */
export const CUSTOMER_TYPE_HOTEL = 'HOTEL';

/** One row of the list, whichever its source. */
export interface CustomerItem {
  kind: 'HOTEL' | 'FACILITY';
  code: string;
  name: string;
  city: string;
  countryCode: string;
  fulfillmentSite: { code: string; name: string };
  /** `HOTEL`, or the facility type's id. */
  typeKey: string;
  typeName: string;
  /** False for a facility of a type deactivated since (kept in history, marked inactive). */
  typeActive: boolean;
  /** A facility's operational capacity, when recorded (hotels keep their rooms in Finance). */
  capacity: { value: number; unit: string } | null;
}

export interface TypeOption {
  value: string;
  label: string;
  inactive?: boolean;
}

export const hotelItem = (h: HotelSummary, hotelLabel: string): CustomerItem => ({
  kind: 'HOTEL',
  code: h.code,
  name: h.name,
  city: h.city,
  countryCode: h.countryCode,
  fulfillmentSite: h.fulfillmentSite,
  typeKey: CUSTOMER_TYPE_HOTEL,
  typeName: hotelLabel,
  typeActive: true,
  capacity: null,
});

export const facilityItem = (f: FacilitySummary): CustomerItem => ({
  kind: 'FACILITY',
  code: f.code,
  name: f.name,
  city: f.city,
  countryCode: f.countryCode,
  fulfillmentSite: f.fulfillmentSite,
  typeKey: f.type.id,
  typeName: f.type.name,
  typeActive: f.type.active,
  capacity:
    f.capacity !== null && f.capacityUnit ? { value: f.capacity, unit: f.capacityUnit } : null,
});

const collator = new Intl.Collator('cs');
const regions = new Intl.DisplayNames(['cs'], { type: 'region' });
export const countryName = (code: string) => {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
};

/** Lower case without diacritics ("Žluťoučký" → "zlutoucky"). */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs').trim();

const cityKey = (h: CustomerItem) => `${h.countryCode}|${h.city}`;

/**
 * The type choice: the types the server offers as selectable (Hotel only with hotels:read, the
 * active facility types with facilities:read, also those with no facility yet), plus the inactive
 * types still present among the loaded facilities (marked, never lost from history).
 */
export function typeOptions(
  items: readonly CustomerItem[],
  available: readonly TypeOption[],
): TypeOption[] {
  const options = new Map(available.map((o) => [o.value, o]));
  for (const i of items)
    if (!options.has(i.typeKey))
      options.set(i.typeKey, { value: i.typeKey, label: i.typeName, inactive: !i.typeActive });
  return [...options.values()].sort(
    (a, b) =>
      Number(a.value !== CUSTOMER_TYPE_HOTEL) - Number(b.value !== CUSTOMER_TYPE_HOTEL) ||
      Number(!!a.inactive) - Number(!!b.inactive) ||
      collator.compare(a.label, b.label),
  );
}

/** The type select is shown only with more than one type to choose from. */
export const typeChoiceShown = (types: readonly TypeOption[]) => types.length > 1;

export function countryOptions(items: readonly CustomerItem[]) {
  return [...new Set(items.map((h) => h.countryCode))]
    .map((code) => ({ value: code, label: `${countryName(code)} (${code})` }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** Cities of the chosen country (or all); a name found in two countries carries its country. */
export function cityOptions(items: readonly CustomerItem[], country: string) {
  const all = new Map(items.map((h) => [cityKey(h), h]));
  const countriesOf = new Map<string, Set<string>>();
  for (const h of all.values())
    countriesOf.set(fold(h.city), (countriesOf.get(fold(h.city)) ?? new Set()).add(h.countryCode));
  return [...all.entries()]
    .filter(([, h]) => !country || h.countryCode === country)
    .map(([value, h]) => ({
      value,
      label:
        !country && (countriesOf.get(fold(h.city))?.size ?? 0) > 1
          ? `${h.city} (${countryName(h.countryCode)})`
          : h.city,
    }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

export function siteOptions(items: readonly CustomerItem[]) {
  return [...new Map(items.map((h) => [h.fulfillmentSite.code, h.fulfillmentSite])).values()]
    .map((s) => ({ value: s.code, label: `${s.name} (${s.code})` }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** A new country drops a city of another country. */
export function withCountry(
  f: CustomerFilter,
  country: string,
  items: readonly CustomerItem[],
): CustomerFilter {
  const cityStays =
    !f.city || !country || items.some((h) => cityKey(h) === f.city && h.countryCode === country);
  return { ...f, country, city: cityStays ? f.city : '' };
}

/**
 * A filter from the URL or the tab's memory. Given `items` and the type options, a value no
 * longer among the options is dropped instead of hiding everything. That covers a removed record,
 * access no longer held, or a type of a source the user may not read. A city of another country
 * than the chosen one is dropped, exactly as by a manual country change. The type is kept only
 * while there is a type choice to show, so there is never a hidden active filter.
 */
export function readFilter(
  raw: Partial<Record<string, unknown>>,
  items?: readonly CustomerItem[],
  types: readonly TypeOption[] = [],
): CustomerFilter {
  const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).slice(0, 200) : '');
  const f: CustomerFilter = {
    q: str('q'),
    type: str('type'),
    country: str('country'),
    city: str('city'),
    site: str('site'),
  };
  if (!items) return f;
  const known: CustomerFilter = {
    ...f,
    type: typeChoiceShown(types) && types.some((t) => t.value === f.type) ? f.type : '',
    country: items.some((h) => h.countryCode === f.country) ? f.country : '',
    city: items.some((h) => cityKey(h) === f.city) ? f.city : '',
    site: items.some((h) => h.fulfillmentSite.code === f.site) ? f.site : '',
  };
  return withCountry(known, known.country, items);
}

export const isFiltered = (f: CustomerFilter) => CUSTOMER_FILTER_KEYS.some((k) => f[k] !== '');

export const toQuery = (f: CustomerFilter) =>
  new URLSearchParams(CUSTOMER_FILTER_KEYS.filter((k) => f[k]).map((k) => [k, f[k]])).toString();

/** All filters together (AND). */
export function filterCustomers(items: readonly CustomerItem[], f: CustomerFilter) {
  const q = fold(f.q);
  return items.filter(
    (h) =>
      (!q || fold(h.name).includes(q) || fold(h.code).includes(q)) &&
      (!f.type || h.typeKey === f.type) &&
      (!f.country || h.countryCode === f.country) &&
      (!f.city || cityKey(h) === f.city) &&
      (!f.site || h.fulfillmentSite.code === f.site),
  );
}
