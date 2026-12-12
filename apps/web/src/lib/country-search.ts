import { COUNTRY_OPTIONS } from './country-options';

/** One country of the existing list: the stored ISO 3166-1 alpha-2 code and its Czech label. */
export interface CountryOption {
  code: string;
  label: string;
}

/** Lower case without diacritics, for searching Czech names ("cesko" finds "Česko"). */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/**
 * The options matching a query, in the list's own order (nearest markets first): an exact ISO code
 * first, then codes starting with the query, then names containing it. An empty query: all.
 */
export function searchCountries(
  query: string,
  options: readonly CountryOption[] = COUNTRY_OPTIONS,
): CountryOption[] {
  const q = fold(query);
  if (!q) return [...options];
  const exact: CountryOption[] = [];
  const codes: CountryOption[] = [];
  const names: CountryOption[] = [];
  for (const o of options) {
    const code = o.code.toLowerCase();
    if (code === q) exact.push(o);
    else if (code.startsWith(q)) codes.push(o);
    else if (fold(o.label).includes(q)) names.push(o);
  }
  return [...exact, ...codes, ...names];
}

/** The option whose ISO code is exactly this text ("cz", " CZ "), or null. */
export function countryByCode(
  text: string,
  options: readonly CountryOption[] = COUNTRY_OPTIONS,
): CountryOption | null {
  const code = text.trim().toUpperCase();
  return options.find((o) => o.code === code) ?? null;
}

/**
 * What the field shows for a stored value: its label from the list, or — a legacy value not in
 * the list — the stored code itself, kept unchanged (never cleared or replaced silently).
 */
export function countryLabel(
  value: string,
  legacyNote: (code: string) => string,
  options: readonly CountryOption[] = COUNTRY_OPTIONS,
): string {
  if (!value) return '';
  return options.find((o) => o.code === value)?.label ?? legacyNote(value);
}
