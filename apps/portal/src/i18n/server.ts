import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { formatters } from '@/lib/format';
import { DICTS, LANG_COOKIE, LOCALES, languageFrom, type PortalLanguage } from './index';

/** The language of this request (cached per request). */
export const portalLanguage = cache(async (): Promise<PortalLanguage> =>
  languageFrom((await cookies()).get(LANG_COOKIE)?.value, (await headers()).get('accept-language')),
);

/** The texts of this request's language. */
export const getT = cache(async () => DICTS[await portalLanguage()]);

/** Dates, times and amounts in this request's language. */
export const getFormat = cache(async () => formatters(LOCALES[await portalLanguage()]));
