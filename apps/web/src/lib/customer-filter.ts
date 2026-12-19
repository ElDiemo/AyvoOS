import type { HotelSummary } from '@ayvo/types';

/**
 * The filter of Zákazníci (owner 2026-12-19, revize-3), pure: options only from the loaded data,
 * search regardless of case and diacritics, the city tied to its country (`CZ|Praha`), the serving
 * AYVO site by its code. Only type Hotel exists in this step (no invented types).
 */
export interface CustomerFilter {
  q: string;
  type: string;
  country: string;
  city: string;
  site: string;
}
export const CUSTOMER_FILTER_KEYS = ['q', 'type', 'country', 'city', 'site'] as const;
export const CUSTOMER_TYPE_HOTEL = 'HOTEL';

const collator = new Intl.Collator('cs');
const regions = new Intl.DisplayNames(['cs'], { type: 'region' });
const countryName = (code: string) => {
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
};

/** Lower case without diacritics ("Žluťoučký" → "zlutoucky"). */
export const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs').trim();

const cityKey = (h: HotelSummary) => `${h.countryCode}|${h.city}`;

export function typeOptions(hotels: readonly HotelSummary[], hotelLabel: string) {
  return hotels.length ? [{ value: CUSTOMER_TYPE_HOTEL, label: hotelLabel }] : [];
}

/** The type select is shown only with more than one available type (today only Hotel). */
export const typeChoiceShown = (hotels: readonly HotelSummary[]) =>
  typeOptions(hotels, '').length > 1;

export function countryOptions(hotels: readonly HotelSummary[]) {
  return [...new Set(hotels.map((h) => h.countryCode))]
    .map((code) => ({ value: code, label: `${countryName(code)} (${code})` }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** Cities of the chosen country (or all); a name found in two countries carries its country. */
export function cityOptions(hotels: readonly HotelSummary[], country: string) {
  const all = new Map(hotels.map((h) => [cityKey(h), h]));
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

export function siteOptions(hotels: readonly HotelSummary[]) {
  return [...new Map(hotels.map((h) => [h.fulfillmentSite.code, h.fulfillmentSite])).values()]
    .map((s) => ({ value: s.code, label: `${s.name} (${s.code})` }))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/** A new country drops a city of another country. */
export function withCountry(
  f: CustomerFilter,
  country: string,
  hotels: readonly HotelSummary[],
): CustomerFilter {
  const cityStays =
    !f.city || !country || hotels.some((h) => cityKey(h) === f.city && h.countryCode === country);
  return { ...f, country, city: cityStays ? f.city : '' };
}

/**
 * A filter from the URL or the tab's memory; with `hotels`, a value no longer among the options
 * (a hotel removed, no access any more) is dropped instead of hiding everything, a city of
 * another country than the chosen one is dropped exactly as by a manual country change, and the
 * type is kept only while there is a type choice to show (never a hidden active filter).
 */
export function readFilter(
  raw: Partial<Record<string, unknown>>,
  hotels?: readonly HotelSummary[],
): CustomerFilter {
  const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).slice(0, 200) : '');
  const f: CustomerFilter = {
    q: str('q'),
    type: str('type') === CUSTOMER_TYPE_HOTEL ? CUSTOMER_TYPE_HOTEL : '',
    country: str('country'),
    city: str('city'),
    site: str('site'),
  };
  if (!hotels) return f;
  const known: CustomerFilter = {
    ...f,
    type: typeChoiceShown(hotels) ? f.type : '',
    country: hotels.some((h) => h.countryCode === f.country) ? f.country : '',
    city: hotels.some((h) => cityKey(h) === f.city) ? f.city : '',
    site: hotels.some((h) => h.fulfillmentSite.code === f.site) ? f.site : '',
  };
  return withCountry(known, known.country, hotels);
}

export const isFiltered = (f: CustomerFilter) => CUSTOMER_FILTER_KEYS.some((k) => f[k] !== '');

export const toQuery = (f: CustomerFilter) =>
  new URLSearchParams(CUSTOMER_FILTER_KEYS.filter((k) => f[k]).map((k) => [k, f[k]])).toString();

/** All filters together (AND); every hotel is type Hotel. */
export function filterCustomers(hotels: readonly HotelSummary[], f: CustomerFilter) {
  const q = fold(f.q);
  return hotels.filter(
    (h) =>
      (!q || fold(h.name).includes(q) || fold(h.code).includes(q)) &&
      (!f.type || f.type === CUSTOMER_TYPE_HOTEL) &&
      (!f.country || h.countryCode === f.country) &&
      (!f.city || cityKey(h) === f.city) &&
      (!f.site || h.fulfillmentSite.code === f.site),
  );
}
