import { cs } from './cs';
import { en } from './en';
import type { PortalTexts } from './texts';

/**
 * The portal's languages (owner 2026-12-08: European languages; English first). Czech stays the
 * default when the browser states no language at all, so existing sessions see no change.
 */
export const PORTAL_LANGUAGES = ['cs', 'en'] as const;
export type PortalLanguage = (typeof PORTAL_LANGUAGES)[number];

export const DICTS: Record<PortalLanguage, PortalTexts> = { cs, en };

export const LANGUAGE_LABELS: Record<PortalLanguage, { code: string; name: string }> = {
  cs: { code: 'CZ', name: 'Čeština' },
  en: { code: 'EN', name: 'English' },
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
  for (const { primary } of ranked) if (isLanguage(primary)) return primary;
  return 'en';
}
