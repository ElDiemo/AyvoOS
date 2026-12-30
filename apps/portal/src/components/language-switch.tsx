'use client';

import { useState } from 'react';
import { useLang, useT } from '@/i18n/client';
import {
  LANG_COOKIE,
  LANG_COOKIE_SECONDS,
  LANGUAGE_LABELS,
  PORTAL_LANGUAGES,
  type PortalLanguage,
} from '@/i18n/index';

/** Stores the choice in the browser; false when the browser does not keep it. */
function rememberLanguage(code: PortalLanguage): boolean {
  document.cookie = `${LANG_COOKIE}=${code}; Path=/; Max-Age=${LANG_COOKIE_SECONDS}; Secure; SameSite=Lax`;
  return document.cookie.split('; ').includes(`${LANG_COOKIE}=${code}`);
}

/**
 * The portal's language switch: a disclosure menu, one button per language. The choice is only a
 * preference (no identity, no server state), so the browser keeps it itself in a host-only Secure
 * cookie and reloads; the server reads it and accepts only a known language. No POST route: the
 * portal edge passes POST only to sign-in and the profile save (docs/052), and none is needed.
 */
export function LanguageSwitch() {
  const L = useT();
  const lang = useLang();
  const [failed, setFailed] = useState(false);
  const choose = (code: PortalLanguage) => {
    setFailed(false);
    // Cookies blocked: say so instead of reloading into the same language.
    if (!rememberLanguage(code)) {
      setFailed(true);
      return;
    }
    window.location.reload();
  };
  return (
    <details className="group relative" data-testid="language-switch">
      <summary
        className="flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-full px-2.5 text-xs font-semibold tracking-wider text-stone-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 [&::-webkit-details-marker]:hidden"
        aria-label={`${L.language}: ${LANGUAGE_LABELS[lang].name}`}
      >
        {LANGUAGE_LABELS[lang].code}
        <svg
          aria-hidden="true"
          viewBox="0 0 10 6"
          className="h-1.5 w-2.5 fill-current group-open:rotate-180"
        >
          <path d="M0 0h10L5 6z" />
        </svg>
      </summary>
      <div
        role="group"
        aria-label={L.language}
        className="absolute right-0 z-20 mt-1 flex w-max flex-col rounded-lg border border-stone-200 bg-white p-1 shadow-lg"
      >
        {PORTAL_LANGUAGES.map((code) => (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={code === lang}
            onClick={() => choose(code)}
            className={`min-h-9 rounded-md px-3 text-left text-sm ${
              code === lang
                ? 'bg-stone-900 text-white'
                : 'text-stone-700 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            {LANGUAGE_LABELS[code].code} · {LANGUAGE_LABELS[code].name}
          </button>
        ))}
        {failed && (
          <span role="alert" className="max-w-48 px-3 py-1 text-xs text-red-700">
            {L.languageFailed}
          </span>
        )}
      </div>
    </details>
  );
}
