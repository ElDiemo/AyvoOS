import { cs } from './cs';
import { da } from './da';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fi } from './fi';
import { fr } from './fr';
import { it } from './it';
import { nb } from './nb';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { sv } from './sv';
import type { PortalTexts } from './texts';

/**
 * The portal's languages (owner 2026-12-08: 13 European languages, as the web and the passport). Czech stays the
 * default when the browser states no language at all, so existing sessions see no change.
 */
export const PORTAL_LANGUAGES = [
  'en',
  'cs',
  'de',
  'fr',
  'es',
  'it',
  'pl',
  'nl',
  'sv',
  'da',
  'nb',
  'pt',
  'fi',
] as const;
export type PortalLanguage = (typeof PORTAL_LANGUAGES)[number];

export const DICTS: Record<PortalLanguage, PortalTexts> = {
  en,
  cs,
  de,
  fr,
  es,
  it,
  pl,
  nl,
  sv,
  da,
  nb,
  pt,
  fi,
};

export const LANGUAGE_LABELS: Record<PortalLanguage, { code: string; name: string }> = {
  en: { code: 'EN', name: 'English' },
  cs: { code: 'CZ', name: 'Čeština' },
  de: { code: 'DE', name: 'Deutsch' },
  fr: { code: 'FR', name: 'Français' },
  es: { code: 'ES', name: 'Español' },
  it: { code: 'IT', name: 'Italiano' },
  pl: { code: 'PL', name: 'Polski' },
  nl: { code: 'NL', name: 'Nederlands' },
  sv: { code: 'SV', name: 'Svenska' },
  da: { code: 'DA', name: 'Dansk' },
  nb: { code: 'NO', name: 'Norsk' },
  pt: { code: 'PT', name: 'Português' },
  fi: { code: 'FI', name: 'Suomi' },
};

/** Browser subtags that mean one of ours (Norwegian: no / nn → nb). A Map: never an inherited key. */
const ALIASES: ReadonlyMap<string, PortalLanguage> = new Map([
  ['no', 'nb'],
  ['nn', 'nb'],
]);

/** The locale of dates and amounts for each language. */
export const LOCALES: Record<PortalLanguage, string> = {
  en: 'en-GB',
  cs: 'cs-CZ',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  pl: 'pl-PL',
  nl: 'nl-NL',
  sv: 'sv-SE',
  da: 'da-DK',
  nb: 'nb-NO',
  pt: 'pt-PT',
  fi: 'fi-FI',
};

/** The visitor's explicit choice (a preference only, no identity), one year. */
export const LANG_COOKIE = '__Host-ayvo_portal_lang';
export const LANG_COOKIE_SECONDS = 365 * 24 * 60 * 60;

const isLanguage = (v: string | null | undefined): v is PortalLanguage =>
  !!v && (PORTAL_LANGUAGES as readonly string[]).includes(v);

/**
 * The language of a request: the explicit choice (cookie); else the browser's most preferred
 * supported language; else English when it states only other languages; Czech when it states
 * none (or only "*").
 */
export function languageFrom(
  cookie: string | null | undefined,
  acceptLanguage: string | null | undefined,
): PortalLanguage {
  if (isLanguage(cookie)) return cookie;
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .slice(0, 32)
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const qParam = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
      const q = qParam === undefined ? 1 : Number(qParam.slice(2));
      return {
        primary: tag.trim().toLowerCase().split('-')[0] ?? '',
        q: Number.isFinite(q) ? q : 0,
        index,
      };
    })
    .filter((e) => e.primary && e.primary !== '*' && e.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  if (ranked.length === 0) return 'cs';
  for (const { primary } of ranked) {
    if (isLanguage(primary)) return primary;
    const alias = ALIASES.get(primary);
    if (alias) return alias;
  }
  return 'en';
}
