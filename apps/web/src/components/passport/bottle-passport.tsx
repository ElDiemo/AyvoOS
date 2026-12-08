'use client';

import type { PublicBottlePassport } from '@ayvo/types';
import { useState } from 'react';
import {
  METHOD_SOURCES,
  PASSPORT_LANGUAGES,
  type PassportLanguage,
  passportTexts,
} from './passport-texts';
import { productVisual, type ProductVisualKey } from './product-visuals';

/** The marketing site's system serif (apps/marketing/site/assets/site.css `--serif`): no font file. */
const SERIF =
  "[font-family:'Iowan_Old_Style','Palatino_Linotype',Palatino,'Book_Antiqua',Georgia,'Times_New_Roman',serif]";

/*
 * Colours: small gold text uses the darker #7d5f30 (5.91:1 on white, 5.47:1 on the #f6f6f6 card —
 * WCAG AA for normal text); the marketing gold #b08d57 (3.09:1 on white) is kept only for
 * non-text accents (the focus outline — the 3:1 of WCAG 1.4.11).
 *
 * One passport design: the illustrative demo (apps/marketing/site/demo/, static CSS) reproduces
 * this screen value for value — order, labels, sizes, colours, the "not available" look.
 */

/** One row of the bottle's facts; `null` is a value the public contract does not provide. */
function Fact({
  testId,
  label,
  value,
  unavailable,
  mono = false,
}: {
  testId: string;
  label: string;
  value: string | null;
  unavailable: string;
  mono?: boolean;
}) {
  return (
    <div className="border-t border-[#e4e4e4] py-3.5 last:pb-0" data-testid={testId}>
      <dt className="text-sm font-medium text-[#6a6a6a]">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base font-medium text-[#111]">
        {value === null ? (
          <span className="font-normal text-[#6a6a6a]">{unavailable}</span>
        ) : (
          <span
            className={mono ? 'font-mono font-normal' : undefined}
            data-testid={mono ? 'bottle-code' : undefined}
          >
            {value}
          </span>
        )}
      </dd>
    </div>
  );
}

/**
 * The public bottle passport: one compact screen in the marketing site's look (ink, gold, soft
 * grey; system fonts). Shows only the public DTO — code and completed reuse cycles; the last
 * status, hotel and CO2e are not part of the public contract and show "not available yet". The
 * language switch changes the text in place — no query string, cookie or navigation (the public
 * QR edge passes neither; ADR 0035).
 */
export function BottlePassport({
  passport,
  initialLanguage,
  wordmarkSrc,
  bottleSrc,
  photoSrcs,
}: {
  passport: PublicBottlePassport;
  initialLanguage: PassportLanguage;
  /** The owner's wordmark, served under /_next/static (the only static path of the QR edge). */
  wordmarkSrc: string;
  /** The generic bottle illustration (no product claimed), also under /_next/static. */
  bottleSrc: string;
  /** The approved product photos (product-visuals.ts), also under /_next/static. */
  photoSrcs: Readonly<Record<ProductVisualKey, string>>;
}) {
  const [language, setLanguage] = useState<PassportLanguage>(initialLanguage);
  const t = passportTexts[language];
  // A photo only for an approved product name; anything else keeps the illustration.
  const visual = productVisual(passport.productName);
  return (
    <main
      lang={language}
      className="min-h-screen bg-white text-[#2a2a2a]"
      data-testid="bottle-passport"
    >
      <div className="mx-auto w-full max-w-xl px-4 pt-6 pb-10 sm:px-6 sm:pt-10 sm:pb-14">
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

        <section className="mt-8 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 sm:mt-12 sm:gap-8">
          {/* The bottle in a thin gold frame on a warm light background (= /demo/). */}
          <figure
            className="rounded-[14px] border border-[#b08d57] bg-[#f7f2e8] px-3.5 pt-2.5 pb-2 text-center"
            data-testid="bottle-frame"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a static image */}
            <img
              src={visual ? photoSrcs[visual.key] : bottleSrc}
              alt={visual ? t.photoAlt(passport.productName!, visual.volume) : t.visualAlt}
              width={visual ? 220 : 120}
              height={visual ? 612 : 260}
              className="mx-auto block h-[150px] w-auto sm:h-[190px]"
              data-testid="bottle-visual"
            />
            {visual ? (
              <figcaption
                className="mt-1.5 text-xs leading-4 font-semibold tracking-[0.04em] text-[#111]"
                data-testid="bottle-volume"
              >
                {visual.volume}
              </figcaption>
            ) : (
              <figcaption className="mt-1.5 text-[11px] leading-4 tracking-[0.12em] text-[#6a6a6a] uppercase">
                {t.visualCaption}
              </figcaption>
            )}
          </figure>
          <div>
            <p
              className="text-xs font-semibold tracking-[0.18em] text-[#7d5f30] uppercase"
              data-testid="passport-kicker"
            >
              {t.eyebrow}
            </p>
            {/* The product's catalogue name, when the bottle has one (owner 2026-12-08). */}
            {passport.productName && (
              <p
                className="mt-1.5 text-[22px] leading-[1.2] font-semibold tracking-[0.01em] text-[#111] sm:text-[26px]"
                data-testid="product-name"
              >
                {passport.productName}
              </p>
            )}
            <h1
              className={`${SERIF} mt-2.5 text-[1.875rem] leading-[1.1] font-normal text-[#0f0f0f] sm:text-[2.75rem]`}
            >
              {t.headline(passport.reuseCycles)}
            </h1>
          </div>
        </section>

        {/* The invitation under the title line: plain text, no card or action (= /demo/). */}
        <section className="mt-6" data-testid="passport-invite">
          <p className="text-base leading-6 font-semibold text-[#111]">{t.inviteLead}</p>
          <p className="mt-1 text-[15px] leading-[1.55] text-[#6a6a6a]">{t.inviteText}</p>
        </section>

        <section
          className="mt-8 rounded-2xl bg-[#f6f6f6] px-5 py-6 sm:px-8 sm:py-8"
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
          <dl className="mt-6">
            <Fact
              testId="fact-status"
              label={t.statusLabel}
              value={null}
              unavailable={t.unavailable}
            />
            <Fact
              testId="fact-place"
              label={t.placeLabel}
              value={null}
              unavailable={t.unavailable}
            />
            <div className="border-t border-[#e4e4e4] py-3.5" data-testid="fact-co2e">
              <dt className="text-sm font-medium text-[#6a6a6a]">{t.co2Label}</dt>
              <dd className="mt-0.5 text-base font-normal text-[#6a6a6a]">{t.co2Pending}</dd>
              <dd className="mt-2">
                {/* Closed by default; the method only — never a figure (doc 011). */}
                <details
                  className="text-sm leading-[1.55] font-normal text-[#2a2a2a]"
                  data-testid="impact-method"
                >
                  <summary className="min-h-8 cursor-pointer font-semibold text-[#7d5f30]">
                    {t.methodTitle}
                  </summary>
                  <p className="mt-2">{t.methodText}</p>
                  <p className="mt-2">
                    {t.methodBasis}{' '}
                    <a
                      href={METHOD_SOURCES.wri}
                      rel="noopener noreferrer"
                      className="text-[#111] underline underline-offset-2"
                    >
                      {t.methodWri}
                    </a>
                  </p>
                  <p className="mt-2">
                    {t.methodContext}{' '}
                    <a
                      href={METHOD_SOURCES.study}
                      rel="noopener noreferrer"
                      className="text-[#111] underline underline-offset-2"
                    >
                      {t.methodStudy}
                    </a>{' '}
                    {t.methodStudyNote}
                  </p>
                  <p className="mt-2">{t.methodPilot}</p>
                </details>
              </dd>
            </div>
            <Fact
              testId="fact-code"
              label={t.codeLabel}
              value={passport.bottleCode}
              unavailable={t.unavailable}
              mono
            />
          </dl>
        </section>
      </div>
    </main>
  );
}
