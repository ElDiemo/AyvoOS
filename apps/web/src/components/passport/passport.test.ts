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
      }),
    );

  it.each([0, 1, 7])('shows exactly the DTO: code and %i completed reuse cycles', (cycles) => {
    const html = render(cycles, 'en');
    expect(html).toContain(`data-testid="reuse-cycles">${cycles}</p>`);
    expect(html).toContain('data-testid="bottle-code">AYV-B-000042</p>');
  });

  it.each(['en', 'cs'] as const)('renders the %s texts with the matching lang', (language) => {
    const html = render(3, language);
    const t = passportTexts[language];
    expect(html).toContain(`<main lang="${language}"`);
    for (const text of [t.headline, t.cyclesLabel, t.codeLabel, ...t.steps])
      expect(html).toContain(text.replace('&', '&amp;'));
    expect(html).toContain(`aria-pressed="true"`);
  });

  it('uses the static wordmark only — no remote resources, links, forms or demo data', () => {
    const html = render(0, 'en');
    expect(html).toContain('src="/_next/static/media/ayvo-wordmark.0000.svg"');
    expect(html).toContain('alt="AYVO"');
    expect(html).not.toMatch(/https?:\/\/|<a\b|<form\b|<script\b|\/_next\/image/);
    // Every referenced resource is a static file of the page (what the public QR edge passes).
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]*)"/g))
      expect(url).toMatch(/^\/_next\/static\//);
    expect(html).not.toMatch(/illustrative|demo|CO2|CO₂|qr\.ayvo\.co/i);
  });

  it('the two languages say the same things', () => {
    const keys = Object.keys(passportTexts.en).sort();
    expect(Object.keys(passportTexts.cs).sort()).toEqual(keys);
    expect(passportTexts.cs.steps).toHaveLength(4);
    expect(passportTexts.en.headline).toBe('This bottle has a story.');
    expect(passportTexts.cs.headline).toBe('Tahle lahev má svůj příběh.');
    expect(passportTexts.en.cyclesLabel).toBe('Completed reuse cycles');
    expect(passportTexts.cs.cyclesLabel).toBe('Dokončené cykly použití');
  });
});
