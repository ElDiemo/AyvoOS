import type { FacilitySummary, HotelSummary } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import {
  cityOptions,
  countryOptions,
  facilityItem,
  filterCustomers,
  fold,
  hotelItem,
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
  hotelItem(
    {
      code,
      name,
      city,
      countryCode,
      fulfillmentSite: site(s, s === 'CZ-1' ? 'Přerov 1' : 'Lipsko'),
      createdAt: '2026-12-01T00:00:00.000Z',
    } as HotelSummary,
    'Hotel',
  );
const SCHOOL = '01990000-0000-7000-8000-00000000a001';
const SPA = '01990000-0000-7000-8000-00000000a002';
const fc = (code: string, name: string, type: { id: string; name: string; active: boolean }) =>
  facilityItem({
    code,
    name,
    city: 'Přerov',
    countryCode: 'CZ',
    fulfillmentSite: site('CZ-1', 'Přerov 1'),
    type,
    capacity: null,
    capacityUnit: null,
    createdAt: '2026-12-01T00:00:00.000Z',
  } as FacilitySummary);
const HOTEL_OPTION = { value: 'HOTEL', label: 'Hotel' };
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

  it('offers only what the data has: countries by name, sites by code', () => {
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
    const types = typeOptions(hotels, [HOTEL_OPTION]);
    expect(typeChoiceShown(types)).toBe(false);
    expect(readFilter({ type: 'HOTEL' }, hotels, types).type).toBe('');
    expect(isFiltered(readFilter({ type: 'HOTEL' }, hotels, types))).toBe(false);
  });

  it('two sources: a new empty active type is selectable; an inactive one stays in history', () => {
    const school = { id: SCHOOL, name: 'Škola', active: true };
    const items = [...hotels, fc('FC-000001', 'ZŠ Přerov', school)];
    // The server offers Hotel (hotels:read) and the active types, the spa with no facility yet.
    const types = typeOptions(items, [
      HOTEL_OPTION,
      { value: SCHOOL, label: 'Škola' },
      { value: SPA, label: 'Wellness' },
    ]);
    expect(types.map((t) => t.label)).toEqual(['Hotel', 'Škola', 'Wellness']);
    expect(typeChoiceShown(types)).toBe(true);
    const only = (type: string) =>
      filterCustomers(items, readFilter({ type }, items, types)).map((x) => x.code);
    expect(only(SCHOOL)).toEqual(['FC-000001']);
    expect(only(SPA)).toEqual([]);
    expect(only('HOTEL')).toHaveLength(4);
    // HT and FC of the same number: the code search tells them apart.
    const same = [h('HT-000001', 'Hotel', 'Přerov', 'CZ'), fc('FC-000001', 'Škola', school)];
    const q = (v: string) => filterCustomers(same, { ...none, q: v }).map((x) => x.code);
    expect(q('fc-000001')).toEqual(['FC-000001']);
    expect(q('HT-000001')).toEqual(['HT-000001']);
    // A type deactivated since: not offered by the server, still listed (marked) for its records.
    const closed = fc('FC-000002', 'Kolej', { id: SPA, name: 'Kolej', active: false });
    const withClosed = typeOptions([closed], [{ value: SCHOOL, label: 'Škola' }]);
    expect(withClosed).toEqual([
      { value: SCHOOL, label: 'Škola' },
      { value: SPA, label: 'Kolej', inactive: true },
    ]);
  });

  it('one source only: no option, count or stored value of the other leaks in', () => {
    const school = { id: SCHOOL, name: 'Škola', active: true };
    const onlyFacilities = [fc('FC-000003', 'Domov', school)];
    const types = typeOptions(onlyFacilities, [{ value: SCHOOL, label: 'Škola' }]);
    expect(types.some((t) => t.value === 'HOTEL')).toBe(false);
    // A stored or linked hotel filter of another account or permission is dropped.
    expect(
      readFilter({ type: 'HOTEL', city: 'DE|Frankfurt', site: 'DE-1' }, onlyFacilities, types),
    ).toEqual(none);
    expect(countryOptions(onlyFacilities).map((o) => o.value)).toEqual(['CZ']);
  });

  it('reads the URL safely: unknown type or stale values are dropped; query round trip', () => {
    expect(readFilter({ type: 'SCHOOL' }, hotels, [HOTEL_OPTION]).type).toBe('');
    expect(readFilter({ country: 'FR', city: 'CZ|Brno', site: 'X' }, hotels)).toEqual(none);
    expect(isFiltered(none)).toBe(false);
    const f = { ...none, q: 'kůň', country: 'CZ', city: 'CZ|Přerov' };
    expect(readFilter(Object.fromEntries(new URLSearchParams(toQuery(f))), hotels)).toEqual(f);
  });
});
