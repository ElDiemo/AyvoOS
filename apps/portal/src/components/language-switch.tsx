'use client';

import { useState } from 'react';
import { useLang, useT } from '@/i18n/client';
import { LANGUAGE_LABELS, PORTAL_LANGUAGES } from '@/i18n/index';

/**
 * The portal's language switch: a disclosure menu, one button per language. The choice goes to
 * /language by a same-origin fetch, like the sign-out: a plain form would carry `Origin: null`
 * under the portal's no-referrer policy, and the CSRF rule (ADR 0045 §3) refuses that. A full
 * reload then renders the same page in the chosen language.
 */
export function LanguageSwitch() {
  const L = useT();
  const lang = useLang();
  const [failed, setFailed] = useState(false);
  const choose = async (code: string) => {
    setFailed(false);
    const res = await fetch('/language', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ lang: code }),
    }).catch(() => null);
    if (res?.status !== 204) {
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
            onClick={() => void choose(code)}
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
