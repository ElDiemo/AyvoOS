import type { HotelSummary } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import {
  cityOptions,
  countryOptions,
  filterCustomers,
  fold,
  isFiltered,
  readFilter,
  siteOptions,
  toQuery,
  typeChoiceShown,
  typeOptions,
  withCountry,
} from './customer-filter';

const site = (code: string, name: string) => ({ id: code, code, name });
const h = (code: string, name: string, city: string, countryCode: string, s = 'CZ-1') =>
  ({
    code,
    name,
    city,
    countryCode,
    fulfillmentSite: site(s, s === 'CZ-1' ? 'Přerov 1' : 'Lipsko'),
    createdAt: '2026-12-01T00:00:00.000Z',
  }) as HotelSummary;
const hotels = [
  h('HT-000001', 'Hotel Žluťoučký kůň', 'Přerov', 'CZ'),
  h('HT-000002', 'Bečva Resort', 'Olomouc', 'CZ'),
  h('HT-000003', 'Grand Frankfurt', 'Frankfurt', 'DE', 'DE-1'),
  h('HT-000004', 'Oder Hotel', 'Frankfurt', 'PL', 'DE-1'),
];
const none = readFilter({});

describe('Zákazníci filter (revize-3, web only)', () => {
  it('searches name or code regardless of case and diacritics', () => {
    expect(fold('Žluťoučký KŮŇ')).toBe('zlutoucky kun');
    const q = (v: string) => filterCustomers(hotels, { ...none, q: v }).map((x) => x.code);
    expect(q('zlutoucky')).toEqual(['HT-000001']);
    expect(q('BEČVA')).toEqual(['HT-000002']);
    expect(q('ht-000003')).toEqual(['HT-000003']);
    expect(q('nic')).toEqual([]);
  });

  it('offers only what the data has: type Hotel, countries by name, sites by code', () => {
    expect(typeOptions(hotels, 'Hotel')).toEqual([{ value: 'HOTEL', label: 'Hotel' }]);
    expect(typeOptions([], 'Hotel')).toEqual([]);
    expect(countryOptions(hotels).map((o) => o.value)).toEqual(['CZ', 'DE', 'PL']);
    expect(countryOptions(hotels)[0]!.label).toBe('Česko (CZ)');
    expect(siteOptions(hotels)).toEqual([
      { value: 'DE-1', label: 'Lipsko (DE-1)' },
      { value: 'CZ-1', label: 'Přerov 1 (CZ-1)' },
    ]);
  });

  it('cities follow the country; the same name in two countries is told apart', () => {
    expect(cityOptions(hotels, '').map((o) => o.label)).toEqual([
      'Frankfurt (Německo)',
      'Frankfurt (Polsko)',
      'Olomouc',
      'Přerov',
    ]);
    expect(cityOptions(hotels, 'PL')).toEqual([{ value: 'PL|Frankfurt', label: 'Frankfurt' }]);
    const f = { ...none, city: 'DE|Frankfurt' };
    expect(filterCustomers(hotels, f).map((x) => x.code)).toEqual(['HT-000003']);
    // A new country drops a city of another country, keeps its own.
    expect(withCountry(f, 'PL', hotels).city).toBe('');
    expect(withCountry(f, 'DE', hotels).city).toBe('DE|Frankfurt');
    expect(withCountry(f, '', hotels).city).toBe('DE|Frankfurt');
  });

  it('combines all filters; the serving site is not the customer location', () => {
    const f = { ...none, type: 'HOTEL', site: 'DE-1', country: 'PL' };
    expect(filterCustomers(hotels, f).map((x) => x.code)).toEqual(['HT-000004']);
    expect(filterCustomers(hotels, { ...f, q: 'grand' })).toEqual([]);
    expect(filterCustomers(hotels, { ...none, site: 'CZ-1' })).toHaveLength(2);
  });

  it('a link or the memory with a city of another country drops it, as a manual change does', () => {
    const two = [
      h('HT-000010', 'Pražský', 'Praha', 'CZ'),
      h('HT-000011', 'Nordic', 'Stockholm', 'SE'),
    ];
    const fromLink = readFilter(
      Object.fromEntries(new URLSearchParams('country=SE&city=CZ%7CPraha')),
      two,
    );
    expect(fromLink).toEqual({ ...none, country: 'SE' });
    expect(filterCustomers(two, fromLink).map((x) => x.code)).toEqual(['HT-000011']);
    const fromMemory = readFilter(JSON.parse('{"country":"SE","city":"CZ|Praha","q":""}'), two);
    expect(fromMemory.city).toBe('');
    expect(readFilter({ country: 'SE', city: 'SE|Stockholm' }, two).city).toBe('SE|Stockholm');
  });

  it('one available type: no type choice and never a hidden active type filter', () => {
    expect(typeChoiceShown(hotels)).toBe(false);
    expect(readFilter({ type: 'HOTEL' }, hotels).type).toBe('');
    expect(isFiltered(readFilter({ type: 'HOTEL' }, hotels))).toBe(false);
  });

  it('reads the URL safely: unknown type or stale values are dropped; query round trip', () => {
    expect(readFilter({ type: 'SCHOOL' }).type).toBe('');
    expect(readFilter({ country: 'FR', city: 'CZ|Brno', site: 'X' }, hotels)).toEqual(none);
    expect(isFiltered(none)).toBe(false);
    const f = { ...none, q: 'kůň', country: 'CZ', city: 'CZ|Přerov' };
    expect(readFilter(Object.fromEntries(new URLSearchParams(toQuery(f))), hotels)).toEqual(f);
  });
});
