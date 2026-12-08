import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BottlePassport } from './bottle-passport';
import { passportLanguageFrom, passportTexts } from './passport-texts';

describe('passport language from Accept-Language', () => {
  it.each([
    [null, 'en'],
    ['', 'en'],
    ['cs', 'cs'],
    ['cs-CZ,cs;q=0.9,en;q=0.8', 'cs'],
    ['CS-cz', 'cs'],
    ['en-US,en;q=0.9,cs;q=0.8', 'en'],
    ['de-DE,de;q=0.9', 'en'],
    ['de-DE,de;q=0.9,cs;q=0.5', 'cs'],
    ['en;q=0.4,cs;q=0.6', 'cs'],
    ['cs;q=0,en;q=0.1', 'en'],
    ['sk-SK,sk;q=0.9', 'en'],
    ['*', 'en'],
    ['cs;q=abc', 'en'],
    [';;,,', 'en'],
  ])('%s → %s', (header, expected) => {
    expect(passportLanguageFrom(header)).toBe(expected);
  });
});

describe('BottlePassport', () => {
  const render = (reuseCycles: number, initialLanguage: 'en' | 'cs') =>
    renderToStaticMarkup(
      createElement(BottlePassport, {
        passport: { bottleCode: 'AYV-B-000042', reuseCycles },
        initialLanguage,
        wordmarkSrc: '/_next/static/media/ayvo-wordmark.0000.svg',
        bottleSrc: '/_next/static/media/ayvo-bottle-illustration.0000.svg',
      }),
    );

  it.each([0, 1, 7])('shows exactly the DTO: code and %i completed reuse cycles', (cycles) => {
    const html = render(cycles, 'en');
    expect(html).toContain(`data-testid="reuse-cycles">${cycles}</p>`);
    expect(html).toContain('data-testid="bottle-code">AYV-B-000042</span>');
  });

  it.each(['en', 'cs'] as const)('renders the %s texts with the matching lang', (language) => {
    const html = render(3, language);
    const t = passportTexts[language];
    expect(html).toContain(`<main lang="${language}"`);
    for (const text of [t.headline, t.cyclesLabel, t.codeLabel, t.co2Label, t.unavailable])
      expect(html).toContain(text);
    expect(html).toContain(`aria-pressed="true"`);
  });

  it('uses the static wordmark only — no remote resources, links, forms or demo data', () => {
    const html = render(0, 'en');
    expect(html).toContain('src="/_next/static/media/ayvo-wordmark.0000.svg"');
    expect(html).toContain('alt="AYVO"');
    expect(html).toContain('src="/_next/static/media/ayvo-bottle-illustration.0000.svg"');
    expect(html).not.toMatch(/https?:\/\/|<a\b|<form\b|<script\b|\/_next\/image/);
    // Every referenced resource is a static file of the page (what the public QR edge passes).
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]*)"/g))
      expect(url).toMatch(/^\/_next\/static\//);
    expect(html).not.toMatch(/illustrative|demo|fictitious|qr\.ayvo\.co/i);
  });

  it('status, hotel and CO2e are "not available yet" — never a number or a guessed value', () => {
    const html = renderToStaticMarkup(
      createElement(BottlePassport, {
        passport: { bottleCode: 'AYV-B-000042', reuseCycles: 5 },
        initialLanguage: 'en',
        wordmarkSrc: '/_next/static/a.svg',
        bottleSrc: '/_next/static/b.svg',
      }),
    );
    /** The visible text of one fact row. */
    const row = (id: string) =>
      html
        .slice(html.indexOf(`data-testid="${id}"`))
        .split('</div>')[0]!
        .replace(/^[^>]*>/, '')
        .replace(/<[^>]*>/g, '');
    expect(row('fact-status')).toBe('Last confirmed statusNot available yet');
    expect(row('fact-place')).toBe('Last confirmed hotelNot available yet');
    expect(row('fact-co2e')).toBe('Estimated CO₂e savingNot available yet');
    expect(row('fact-co2e')).not.toMatch(/\d/);
  });

  /**
   * One passport design: the same structure and labels as the illustrative demo of the marketing
   * site (apps/marketing/test/demo.test.mjs holds the same two constants).
   */
  it('has the structure and labels of the demo (one design, only the values differ)', () => {
    const PASSPORT_STRUCTURE = [
      'language-switch',
      'bottle-visual',
      'passport-kicker',
      'reuse-cycles',
      'fact-status',
      'fact-place',
      'fact-co2e',
      'fact-code',
    ];
    const PASSPORT_LABELS = {
      en: {
        eyebrow: 'Reusable AYVO bottle',
        title: 'This bottle has a story.',
        counter: 'Completed reuse cycles',
        statusLabel: 'Last confirmed status',
        placeLabel: 'Last confirmed hotel',
        co2Label: 'Estimated CO₂e saving',
        codeLabel: 'Bottle code',
        unavailable: 'Not available yet',
      },
      cs: {
        eyebrow: 'Vratná lahev AYVO',
        title: 'Tahle lahev má svůj příběh.',
        counter: 'Dokončené cykly použití',
        statusLabel: 'Poslední potvrzený stav',
        placeLabel: 'Poslední potvrzený hotel',
        co2Label: 'Odhad úspory CO₂e',
        codeLabel: 'Kód lahve',
        unavailable: 'Zatím nedostupné',
      },
    };
    const html = render(3, 'en');
    const ids = [...html.matchAll(/data-testid="([^"]+)"/g)]
      .map((m) => m[1]!)
      .filter((id) => PASSPORT_STRUCTURE.includes(id));
    expect(ids).toEqual(PASSPORT_STRUCTURE);
    for (const lang of ['en', 'cs'] as const) {
      const t = passportTexts[lang];
      const l = PASSPORT_LABELS[lang];
      expect([
        t.eyebrow,
        t.headline,
        t.cyclesLabel,
        t.statusLabel,
        t.placeLabel,
        t.co2Label,
        t.codeLabel,
        t.unavailable,
      ]).toEqual([
        l.eyebrow,
        l.title,
        l.counter,
        l.statusLabel,
        l.placeLabel,
        l.co2Label,
        l.codeLabel,
        l.unavailable,
      ]);
    }
  });

  it('the two languages say the same things', () => {
    const keys = Object.keys(passportTexts.en).sort();
    expect(Object.keys(passportTexts.cs).sort()).toEqual(keys);
    expect(passportTexts.en.headline).toBe('This bottle has a story.');
    expect(passportTexts.cs.headline).toBe('Tahle lahev má svůj příběh.');
    expect(passportTexts.en.cyclesLabel).toBe('Completed reuse cycles');
    expect(passportTexts.cs.cyclesLabel).toBe('Dokončené cykly použití');
  });
});

/** WCAG 2.x relative luminance and contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('passport text contrast (WCAG AA, 4.5:1 for normal text)', () => {
  const source = readFileSync(new URL('./bottle-passport.tsx', import.meta.url), 'utf8');
  const textColours = [
    ...new Set([...source.matchAll(/text-\[(#[0-9a-f]{6})\]/gi)].map((m) => m[1]!)),
  ];

  it('the marketing gold fails as small text, which is why it is not used for text', () => {
    expect(contrast('#b08d57', '#ffffff')).toBeLessThan(4.5);
    expect(textColours).not.toContain('#b08d57');
  });

  it.each(['#ffffff', '#f6f6f6'])('every text colour reaches 4.5:1 on %s', (background) => {
    expect(textColours.length).toBeGreaterThan(0);
    for (const colour of textColours)
      expect(contrast(colour, background), `${colour} on ${background}`).toBeGreaterThanOrEqual(
        4.5,
      );
  });
});
