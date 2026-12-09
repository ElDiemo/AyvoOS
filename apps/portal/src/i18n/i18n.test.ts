import { describe, expect, it } from 'vitest';
import { DICTS, languageFrom, LANGUAGE_LABELS, PORTAL_LANGUAGES } from './index';

describe('languageFrom', () => {
  it('keeps an explicit supported choice', () => {
    expect(languageFrom('en', 'cs-CZ')).toBe('en');
    expect(languageFrom('cs', 'en-GB')).toBe('cs');
  });

  it('ignores an unknown cookie value', () => {
    expect(languageFrom('xx', 'en-US')).toBe('en');
    expect(languageFrom('<script>', null)).toBe('cs');
  });

  it("follows the browser's most preferred supported language", () => {
    expect(languageFrom(null, 'en-US,en;q=0.9')).toBe('en');
    expect(languageFrom(null, 'cs-CZ,cs;q=0.9,en;q=0.8')).toBe('cs');
    expect(languageFrom(null, 'en;q=0.5,cs;q=0.9')).toBe('cs');
    expect(languageFrom(null, 'hu-HU,cs;q=0.7,en;q=0.6')).toBe('cs');
  });

  it('gives English when only unsupported languages are stated', () => {
    expect(languageFrom(null, 'hu-HU,ja;q=0.8')).toBe('en');
    expect(languageFrom(null, 'sk-SK')).toBe('en');
  });

  it('knows all 13 languages and the Norwegian aliases', () => {
    expect(languageFrom(null, 'de-AT')).toBe('de');
    expect(languageFrom(null, 'fr-CH,en;q=0.5')).toBe('fr');
    expect(languageFrom(null, 'pt-BR')).toBe('pt');
    expect(languageFrom(null, 'no')).toBe('nb');
    expect(languageFrom(null, 'nn-NO')).toBe('nb');
    expect(languageFrom('fi', 'de')).toBe('fi');
    expect(PORTAL_LANGUAGES).toHaveLength(13);
  });

  it('never resolves an inherited property name', () => {
    expect(languageFrom('constructor', 'constructor,__proto__')).toBe('en');
    expect(languageFrom('__proto__', 'constructor,pl;q=0.5')).toBe('pl');
  });

  it('gives Czech when no language is stated', () => {
    expect(languageFrom(undefined, undefined)).toBe('cs');
    expect(languageFrom(null, '')).toBe('cs');
    expect(languageFrom(null, '*')).toBe('cs');
  });

  it('skips q=0 and malformed weights', () => {
    expect(languageFrom(null, 'en;q=0,cs;q=0.1')).toBe('cs');
    expect(languageFrom(null, 'en;q=abc,cs')).toBe('cs');
  });
});

/** Every key path of a dictionary, with the kind of value it holds. */
function shape(value: unknown, path = ''): string[] {
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => shape(v, path ? `${path}.${k}` : k));
  }
  return [`${path}:${typeof value}`];
}

describe('dictionaries', () => {
  const czech = shape(DICTS.cs).sort();

  it.each(PORTAL_LANGUAGES)('%s has the same keys and kinds as Czech', (lang) => {
    expect(shape(DICTS[lang]).sort()).toEqual(czech);
  });

  it.each(PORTAL_LANGUAGES)('%s has no empty text', (lang) => {
    const empty = shape(DICTS[lang]).filter((entry) => {
      const path = entry.slice(0, entry.lastIndexOf(':')).split('.');
      const v = path.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], DICTS[lang]);
      return typeof v === 'string' && v.trim() === '';
    });
    expect(empty).toEqual([]);
  });

  it('labels every language', () => {
    for (const lang of PORTAL_LANGUAGES) expect(LANGUAGE_LABELS[lang].name).not.toBe('');
  });
});
