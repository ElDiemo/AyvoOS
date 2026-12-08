'use client';

import type { PublicBottlePassport } from '@ayvo/types';
import { useState } from 'react';
import { PASSPORT_LANGUAGES, type PassportLanguage, passportTexts } from './passport-texts';

/** The marketing site's system serif (apps/marketing/site/assets/site.css `--serif`): no font file. */
const SERIF =
  "[font-family:'Iowan_Old_Style','Palatino_Linotype',Palatino,'Book_Antiqua',Georgia,'Times_New_Roman',serif]";

/*
 * Colours: small gold text uses the darker #7d5f30 (5.91:1 on white, 5.47:1 on the #f6f6f6 card —
 * WCAG AA for normal text); the marketing gold #b08d57 (3.09:1 on white) is kept only for
 * non-text accents (step ring, focus outline — the 3:1 of WCAG 1.4.11).
 */

/**
 * The public bottle passport in the marketing site's look (ink, gold, soft grey; system fonts).
 * Shows only the public DTO. The language switch changes the text in place — no query string,
 * cookie or navigation (the public QR edge passes neither; ADR 0035).
 */
export function BottlePassport({
  passport,
  initialLanguage,
  wordmarkSrc,
}: {
  passport: PublicBottlePassport;
  initialLanguage: PassportLanguage;
  /** The owner's wordmark, served under /_next/static (the only static path of the QR edge). */
  wordmarkSrc: string;
}) {
  const [language, setLanguage] = useState<PassportLanguage>(initialLanguage);
  const t = passportTexts[language];
  return (
    <main
      lang={language}
      className="min-h-screen bg-white text-[#2a2a2a]"
      data-testid="bottle-passport"
    >
      <div className="mx-auto flex w-full max-w-xl flex-col px-4 pt-6 pb-14 sm:px-6 sm:pt-10">
        <header className="flex items-center justify-between gap-4">
          {/* The owner's wordmark, with its own ® (no font approximation, no added mark). */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG wordmark */}
          <img src={wordmarkSrc} alt="AYVO" width={103} height={30} className="h-7 w-auto" />
          <div
            role="group"
            aria-label={t.languageSwitch}
            className="flex rounded-full border border-[#ededed] p-0.5 text-xs font-medium"
            data-testid="language-switch"
          >
            {PASSPORT_LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={language === code}
                onClick={() => setLanguage(code)}
                className={`min-h-9 min-w-11 rounded-full px-3 tracking-[0.08em] uppercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57] ${
                  language === code ? 'bg-[#111] text-white' : 'text-[#6a6a6a] hover:text-[#111]'
                }`}
              >
                {code === 'cs' ? 'CZ' : 'EN'}
              </button>
            ))}
          </div>
        </header>

        <section className="mt-12 sm:mt-16">
          <p
            className="text-xs font-semibold tracking-[0.18em] text-[#7d5f30] uppercase"
            data-testid="passport-kicker"
          >
            {t.eyebrow}
          </p>
          <h1
            className={`${SERIF} mt-3 text-[2.25rem] leading-[1.1] font-normal text-[#0f0f0f] sm:text-5xl`}
          >
            {t.headline}
          </h1>
          <p className="mt-5 text-base leading-relaxed text-[#6a6a6a]">{t.intro}</p>
        </section>

        <section
          className="mt-10 rounded-2xl bg-[#f6f6f6] px-5 py-6 sm:px-8 sm:py-8"
          aria-labelledby="passport-cycles"
        >
          <p id="passport-cycles" className="text-sm font-medium text-[#6a6a6a]">
            {t.cyclesLabel}
          </p>
          <p
            className={`${SERIF} mt-1 text-6xl leading-none text-[#111] tabular-nums`}
            data-testid="reuse-cycles"
          >
            {passport.reuseCycles}
          </p>
          <div className="mt-6 border-t border-[#e4e4e4] pt-4">
            <p className="text-xs font-medium tracking-[0.12em] text-[#6a6a6a] uppercase">
              {t.codeLabel}
            </p>
            <p className="mt-1 font-mono text-base text-[#111]" data-testid="bottle-code">
              {passport.bottleCode}
            </p>
          </div>
        </section>

        <section className="mt-12" aria-labelledby="passport-circulation">
          <h2
            id="passport-circulation"
            className="text-xs font-semibold tracking-[0.18em] text-[#111] uppercase"
          >
            {t.circulationTitle}
          </h2>
          <ol className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-4" data-testid="circulation">
            {t.steps.map((step, index) => (
              <li
                key={index}
                className="flex items-center gap-3 rounded-xl border border-[#ededed] px-4 py-3 sm:flex-col sm:items-start sm:gap-2 sm:py-4"
              >
                <span
                  aria-hidden="true"
                  className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[#b08d57] text-xs font-semibold text-[#7d5f30] tabular-nums"
                >
                  {index + 1}
                </span>
                <span className="text-sm leading-snug text-[#111]">{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-12 border-t border-[#eee] pt-6" aria-labelledby="passport-counting">
          <h2 id="passport-counting" className="text-sm font-semibold text-[#111]">
            {t.countingTitle}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#6a6a6a]" data-testid="counting">
            {t.counting}
          </p>
        </section>
      </div>
    </main>
  );
}
