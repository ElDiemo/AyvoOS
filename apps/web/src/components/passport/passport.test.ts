import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BottlePassport } from './bottle-passport';
import { METHOD_SOURCES, passportLanguageFrom, passportTexts } from './passport-texts';
import { productVisual } from './product-visuals';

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
  const render = (
    reuseCycles: number,
    initialLanguage: 'en' | 'cs',
    productName: string | null = null,
  ) =>
    renderToStaticMarkup(
      createElement(BottlePassport, {
        passport: { bottleCode: 'AYV-B-000042', reuseCycles, productName },
        initialLanguage,
        wordmarkSrc: '/_next/static/media/ayvo-wordmark.0000.svg',
        bottleSrc: '/_next/static/media/ayvo-bottle-illustration.0000.svg',
        photoSrcs: { 'hair-body-wash': '/_next/static/media/ayvo-hair-body-wash.0000.webp' },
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
    for (const text of [t.headline(3), t.cyclesLabel, t.codeLabel, t.co2Label, t.unavailable])
      expect(html).toContain(text);
    expect(html).toContain(`aria-pressed="true"`);
  });

  it('static resources only; the only links are the two method sources; no forms or demo data', () => {
    const html = render(0, 'en');
    expect(html).toContain('src="/_next/static/media/ayvo-wordmark.0000.svg"');
    expect(html).toContain('alt="AYVO"');
    expect(html).toContain('src="/_next/static/media/ayvo-bottle-illustration.0000.svg"');
    expect(html).not.toMatch(/<form\b|<script\b|\/_next\/image/);
    // Every loaded resource is a static file of the page (what the public QR edge passes).
    for (const [, url] of html.matchAll(/src="([^"]*)"/g))
      expect(url).toMatch(/^\/_next\/static\//);
    // Links: exactly the method sources under "How we calculate impact" (navigation, not loads).
    // (React's own image preloads point to /_next/static as well.)
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    for (const url of hrefs.filter((u) => !/^https?:/.test(u)))
      expect(url).toMatch(/^\/_next\/static\//);
    expect(hrefs.filter((u) => /^https?:/.test(u))).toEqual([
      METHOD_SOURCES.wri,
      METHOD_SOURCES.study,
    ]);
    expect(html).not.toMatch(/illustrative|demo|fictitious|qr\.ayvo\.co/i);
  });

  it('status and hotel "not available yet"; CO2e "to be quantified" with its method — never a number', () => {
    const html = renderToStaticMarkup(
      createElement(BottlePassport, {
        passport: { bottleCode: 'AYV-B-000042', reuseCycles: 5, productName: null },
        initialLanguage: 'en',
        wordmarkSrc: '/_next/static/a.svg',
        bottleSrc: '/_next/static/b.svg',
        photoSrcs: { 'hair-body-wash': '/_next/static/p.webp' },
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
    const co2 = row('fact-co2e');
    expect(co2.startsWith('CO₂e comparisonTo be measured in the pilot')).toBe(true);
    expect(co2).toContain('How we calculate impact');
    // No figure anywhere in the row (entities decoded first).
    expect(co2.replace(/&#x27;/g, "'")).not.toMatch(/\d/);
    // The method is closed by default.
    expect(html).toMatch(/<details class="[^"]*" data-testid="impact-method">/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
  });

  it('the invitation under the title line, word for word (EN + CZ), with no claim', () => {
    expect(passportTexts.en.inviteLead).toBe('You’re part of this bottle’s reuse journey.');
    expect(passportTexts.en.inviteText).toBe(
      'Your stay is one stop along the way. When the bottle is empty, your hotel sends it back to AYVO. We wash and refill it for future guests.',
    );
    expect(passportTexts.cs.inviteLead).toBe('I váš pobyt je součástí příběhu téhle lahve.');
    expect(passportTexts.cs.inviteText).toBe(
      'Když se vyprázdní, hotel ji vrátí do AYVO. Umyjeme ji a znovu naplníme pro další hosty.',
    );
    const html = render(2, 'cs');
    const invite = html.slice(html.indexOf('passport-invite'), html.indexOf('passport-cycles'));
    expect(invite).toContain('I váš pobyt je součástí příběhu téhle lahve.');
    expect(invite).not.toMatch(/<a\b|<button/);
    const words = Object.values(passportTexts)
      .map((t) => `${t.inviteLead} ${t.inviteText}`)
      .join(' ');
    expect(words).not.toMatch(/\d|save|saving|úspor|every stay|each stay|každém pobytu/i);
  });

  it.each([
    ['AYVO® Hair & Body Wash', true],
    ['AYVO Hair &  Body Wash', true],
    ['hair & body wash', true],
    ['AYVO® Body Wash', false],
    ['Hair & Body Wash 330 ml', false],
    ['AYVO® Liquid Hand Soap', false],
    ['Tekuté mýdlo 330 ml', false],
    [null, false],
  ])('the approved photo only for an approved name: %s → %s', (name, photo) => {
    expect(productVisual(name)).toEqual(photo ? { key: 'hair-body-wash', volume: '330 ml' } : null);
    const html = render(3, 'en', name);
    expect(html).toContain('data-testid="bottle-frame"');
    if (photo) {
      expect(html).toContain('src="/_next/static/media/ayvo-hair-body-wash.0000.webp"');
      expect(html).toContain('data-testid="bottle-volume">330 ml</figcaption>');
    } else {
      // Another or unknown product: the illustration, no photo of another variant, no volume.
      expect(html).toContain('src="/_next/static/media/ayvo-bottle-illustration.0000.svg"');
      expect(html).not.toContain('hair-body-wash');
      expect(html).not.toContain('bottle-volume');
    }
  });

  it('the product: its catalogue name from the contract; nothing for a bottle without one', () => {
    const named = render(3, 'en', 'AYVO® Body Wash');
    expect(named).toContain('data-testid="product-name">AYVO® Body Wash</p>');
    // Between the eyebrow and the title line.
    expect(named.indexOf('passport-kicker')).toBeLessThan(named.indexOf('product-name'));
    expect(named.indexOf('product-name')).toBeLessThan(named.indexOf('<h1'));
    expect(render(3, 'en', null)).not.toContain('product-name');
    // Rendered as text, never as markup.
    expect(render(1, 'en', '<b>x</b>')).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it.each([
    [0, 'Made to come back. Again and again.', 'Vyrobená, aby se vracela. Znovu a znovu.'],
    [1, 'One journey. One bottle.', 'Jeden oběh. Pořád stejná lahev.'],
    [2, 'Two journeys. One bottle.', 'Dva oběhy. Pořád stejná lahev.'],
    [3, 'Three journeys. One bottle.', 'Tři oběhy. Pořád stejná lahev.'],
    [5, 'Five journeys. One bottle.', 'Pět oběhů. Pořád stejná lahev.'],
    [12, '12 journeys. One bottle.', '12 oběhů. Pořád stejná lahev.'],
  ])('the title line for %i completed cycles (EN + CZ), from the DTO', (n, en, cz) => {
    expect(passportTexts.en.headline(n)).toBe(en);
    expect(passportTexts.cs.headline(n)).toBe(cz);
    const html = render(n, 'en');
    expect(html).toContain(`>${en}</h1>`);
    // 0 is about a returnable bottle in general — never a claim that the bottle is new.
    expect(passportTexts.en.headline(0) + passportTexts.cs.headline(0)).not.toMatch(
      /\bnew\b|nová|nový|nové/i,
    );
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
      'passport-invite',
      'reuse-cycles',
      'fact-status',
      'fact-place',
      'fact-co2e',
      'impact-method',
      'fact-code',
    ];
    const PASSPORT_LABELS = {
      en: {
        eyebrow: 'Reusable AYVO bottle',
        counter: 'Completed reuse cycles',
        statusLabel: 'Last confirmed status',
        placeLabel: 'Last confirmed hotel',
        co2Label: 'CO₂e comparison',
        codeLabel: 'Bottle code',
        unavailable: 'Not available yet',
      },
      cs: {
        eyebrow: 'Vratná lahev AYVO',
        counter: 'Dokončené cykly použití',
        statusLabel: 'Poslední potvrzený stav',
        placeLabel: 'Poslední potvrzený hotel',
        co2Label: 'Srovnání emisí CO₂e',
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
        t.cyclesLabel,
        t.statusLabel,
        t.placeLabel,
        t.co2Label,
        t.codeLabel,
        t.unavailable,
      ]).toEqual([
        l.eyebrow,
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
    expect(passportTexts.en.headline(3)).toBe('Three journeys. One bottle.');
    expect(passportTexts.cs.headline(3)).toBe('Tři oběhy. Pořád stejná lahev.');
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
