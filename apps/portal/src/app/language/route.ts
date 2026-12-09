import { LANG_COOKIE, LANG_COOKIE_SECONDS, PORTAL_LANGUAGES } from '@/i18n/index';
import { sameOrigin } from '@/lib/request';
import { setCookie } from '@/lib/session';

export const dynamic = 'force-dynamic';

/**
 * The language switch: stores the choice in a preference cookie (no identity) and answers 204;
 * the page then reloads itself. Same-origin only (ADR 0045 §3), like every state change.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const lang = String(form?.get('lang') ?? '');
  if (!(PORTAL_LANGUAGES as readonly string[]).includes(lang)) {
    return new Response(null, { status: 400 });
  }
  await setCookie(LANG_COOKIE, lang, LANG_COOKIE_SECONDS);
  return new Response(null, { status: 204 });
}
