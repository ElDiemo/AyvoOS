'use client';

import type { PublicBottlePassport } from '@ayvo/types';
import { useState } from 'react';
import {
  LANGUAGE_LABELS,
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
 * The approved passport design (AYVO-PAS-APPROVED, owner 2026-12-08), value for value the same as
 * the live example https://ayvo.co/demo/ (apps/marketing/site/demo/demo.css, breakpoint 560 px):
 * the whole passport in a thin gold line on warm cream, a gold top band (plain here — the word
 * "Example" belongs to the demo only), a clean AYVO header, a large product panel, the product
 * block and title, the guest invitation, the large count beside its label and compact fact rows.
 *
 * Colours: small gold text #7d5f30 (5.5:1 on the cream); muted text #5f5a53 (6.4:1 on the card);
 * the line and band colours are accents only, never text on white.
 */

/** One fact row: the label left, the value right (bold, as on the demo). */
function Fact({
  testId,
  label,
  children,
}: {
  testId: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-baseline gap-3 border-b border-[#e6dccd] py-[11px]"
      data-testid={testId}
    >
      <dt className="text-sm leading-[1.35] text-[#5f5a53] min-[560px]:text-base">{label}</dt>
      <dd className="text-[15px] leading-[1.35] font-bold text-[#111] min-[560px]:text-[17px]">
        {children}
      </dd>
    </div>
  );
}

/**
 * The public bottle passport: one card in the approved design. Shows only the public DTO — code,
 * completed reuse cycles and the product's catalogue name; a product photo only for an approved
 * product (product-visuals.ts), else the generic illustration. The last status, hotel and CO2e are
 * not part of the public contract: "not available yet" / "to be measured in the pilot". The
 * language select (13 European languages) changes the text in place — no query string, cookie or
 * navigation (ADR 0035).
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
      className="min-h-screen bg-[#f3eee6] p-3 text-[#2a2a2a] min-[560px]:px-6 min-[560px]:py-8"
    >
      <article
        lang={language}
        className="mx-auto max-w-[640px] overflow-hidden rounded-[18px] border border-[#dccbb0] bg-[#fcf9f4]"
        data-testid="bottle-passport"
      >
        {/* The gold top band; plain on a real passport. */}
        <div aria-hidden="true" className="h-2.5 bg-[#cdb68e]" data-testid="passport-band" />
        <header className="flex items-center justify-between gap-4 px-[18px] pt-[18px] pb-3.5 min-[560px]:px-7 min-[560px]:pt-[22px] min-[560px]:pb-[18px]">
          {/* The owner's wordmark, with its own ® (no font approximation, no added mark). */}
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG wordmark */}
          <img
            src={wordmarkSrc}
            alt="AYVO"
            width={103}
            height={30}
            className="h-8 w-auto min-[560px]:h-10"
          />
          {/* 13 European languages: a compact native select in the pill style of the design. */}
          <label className="relative inline-flex">
            <span className="sr-only">{t.languageSwitch}</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as PassportLanguage)}
              className="min-h-9 cursor-pointer appearance-none rounded-full border border-[#dccbb0] bg-white py-1.5 pr-8 pl-3.5 text-[13px] leading-4 font-semibold tracking-[0.06em] text-[#111] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57]"
              data-testid="language-switch"
            >
              {PASSPORT_LANGUAGES.map((code) => (
                <option key={code} value={code} lang={code}>
                  {LANGUAGE_LABELS[code].code} · {LANGUAGE_LABELS[code].name}
                </option>
              ))}
            </select>
            <svg
              aria-hidden="true"
              viewBox="0 0 10 6"
              className="pointer-events-none absolute top-1/2 right-3 h-1.5 w-2.5 -translate-y-1/2 fill-[#111]"
            >
              <path d="M0 0h10L5 6z" />
            </svg>
          </label>
        </header>

        <section className="grid grid-cols-[42%_minmax(0,1fr)] gap-x-4 gap-y-4 pr-[18px] [grid-template-areas:'photo_head''invite_invite'] min-[560px]:gap-x-[26px] min-[560px]:gap-y-3.5 min-[560px]:pr-7 min-[560px]:[grid-template-areas:'photo_head''photo_invite']">
          <figure
            className="m-0 flex min-h-[210px] items-center justify-center rounded-r-2xl bg-[#efebe5] px-2.5 py-3.5 [grid-area:photo] min-[560px]:min-h-[330px]"
            data-testid="bottle-frame"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a static image */}
            <img
              src={visual ? photoSrcs[visual.key] : bottleSrc}
              alt={visual ? t.photoAlt(passport.productName!, visual.volume) : t.visualAlt}
              width={visual ? 220 : 120}
              height={visual ? 612 : 260}
              className="block h-[190px] w-auto min-[560px]:h-[290px]"
              data-testid="bottle-visual"
            />
          </figure>
          <div className="self-center [grid-area:head] min-[560px]:self-end">
            <p
              className="text-xs leading-4 font-bold tracking-[0.12em] text-[#7d5f30] uppercase"
              data-testid={passport.productName ? 'product-name' : 'passport-kicker'}
            >
              {passport.productName ?? t.eyebrow}
            </p>
            {visual && (
              <p className="mt-0.5 text-[13px] leading-[18px]" data-testid="bottle-volume">
                {visual.volume}
              </p>
            )}
            <h1
              className={`${SERIF} mt-2.5 text-[30px] leading-[1.08] font-normal tracking-[-0.01em] text-[#111] min-[560px]:text-[44px]`}
            >
              {t.headline(passport.reuseCycles)}
            </h1>
          </div>
          {/* The invitation: under the photo on a phone, beside it when wide (= /demo/). */}
          <div
            className="pl-[18px] [grid-area:invite] min-[560px]:self-start min-[560px]:pl-0"
            data-testid="passport-invite"
          >
            <p className="text-base leading-[1.45] font-semibold text-[#111] min-[560px]:text-[17px] min-[560px]:leading-[1.5] min-[560px]:font-normal">
              {t.inviteLead}
            </p>
            <p className="mt-1.5 text-[15px] leading-[1.5] min-[560px]:text-[17px]">
              {t.inviteText}
            </p>
          </div>
        </section>

        <section
          className="mx-3.5 mt-5 mb-3.5 rounded-2xl bg-[#f5efe6] px-[18px] pt-[18px] pb-4 min-[560px]:mx-[22px] min-[560px]:mt-[26px] min-[560px]:mb-[22px] min-[560px]:px-7 min-[560px]:pt-[22px] min-[560px]:pb-[18px]"
          aria-labelledby="passport-cycles"
        >
          <div className="flex items-center gap-[18px] border-b border-[#e6dccd] pb-3.5">
            <p
              className={`${SERIF} min-w-[52px] border-r border-[#e6dccd] pr-[18px] text-[60px] leading-none text-[#111] tabular-nums min-[560px]:min-w-[70px] min-[560px]:text-[72px]`}
              data-testid="reuse-cycles"
            >
              {passport.reuseCycles}
            </p>
            <p id="passport-cycles" className="text-[17px] leading-[1.35] min-[560px]:text-[19px]">
              {t.cyclesLabel}
            </p>
          </div>
          <dl>
            <Fact testId="fact-status" label={t.statusLabel}>
              {t.unavailable}
            </Fact>
            <Fact testId="fact-place" label={t.placeLabel}>
              {t.unavailable}
            </Fact>
            <Fact testId="fact-co2e" label={t.co2Label}>
              <span>{t.co2Pending}</span>
              <span className="mt-[3px] block text-xs leading-[1.4] font-normal text-[#5f5a53] min-[560px]:text-[13px]">
                {t.co2Scope}
              </span>
            </Fact>
            <Fact testId="fact-code" label={t.codeLabel}>
              <span className="font-mono font-normal" data-testid="bottle-code">
                {passport.bottleCode}
              </span>
            </Fact>
          </dl>
          {/* Closed by default; the method only — never a figure (doc 011). */}
          <details className="mt-3 text-sm leading-[1.55]" data-testid="impact-method">
            <summary className="inline-block min-h-8 cursor-pointer list-none py-1 text-[#111] underline underline-offset-4 [&::-webkit-details-marker]:hidden">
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
        </section>
      </article>
    </main>
  );
}
