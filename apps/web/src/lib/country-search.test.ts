import { describe, expect, it } from 'vitest';
import { countryByCode, countryLabel, fold, searchCountries } from './country-search';

const codes = (q: string) => searchCountries(q).map((o) => o.code);

describe('country search over the existing list', () => {
  it('finds by Czech name without diacritics and by ISO code', () => {
    expect(codes('cesko')).toContain('CZ');
    expect(codes('Německo')).toEqual(['DE']);
    expect(codes('nemecko')).toEqual(['DE']);
    expect(codes('de')[0]).toBe('DE'); // the exact code first
    expect(codes('švéd')).toEqual(['SE']);
  });

  it('keeps the list order (nearest markets first) for an empty query', () => {
    expect(codes('').slice(0, 6)).toEqual(['CZ', 'SK', 'DE', 'AT', 'PL', 'HU']);
    expect(codes('')).toHaveLength(searchCountries('').length);
  });

  it('no match is an empty list, never a guess', () => {
    expect(codes('xyzzy')).toEqual([]);
  });

  it('resolves only an exact ISO code typed by hand', () => {
    expect(countryByCode(' cz ')?.code).toBe('CZ');
    expect(countryByCode('Cesko')).toBeNull();
    expect(countryByCode('QQ')).toBeNull();
  });

  it('a legacy stored value outside the list is shown as it is, never replaced', () => {
    const note = (c: string) => `${c} (mimo seznam)`;
    expect(countryLabel('XK', note)).toBe('XK (mimo seznam)');
    expect(countryLabel('CZ', note)).toBe('Česko (CZ)');
    expect(countryLabel('', note)).toBe('');
  });

  it('fold lowers case and drops diacritics', () => {
    expect(fold(' Žluťoučký ')).toBe('zlutoucky');
  });
});
