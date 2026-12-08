// The illustrative digital bottle passport demo (/demo/): static checks of its files.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';

const site = join(resolve(import.meta.dirname, '..'), 'site');
const html = readFileSync(join(site, 'demo', 'index.html'), 'utf8');
const js = readFileSync(join(site, 'demo', 'demo.js'), 'utf8');

/** The TEXT dictionary of demo.js, evaluated without a DOM. */
function dictionary() {
  const src = js.match(/const TEXT = (\{[\s\S]*?\n {4}\},\n {2}\});/)[1];
  return vm.runInNewContext(`(${src})`);
}

/**
 * The structure of the real public passport — the same constant as in
 * apps/web/src/components/passport/passport.test.ts: one screen, this order, these labels.
 */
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

describe('/demo/ — illustrative digital bottle passport', () => {
  it('is its own page: English by default, canonical /demo/, not indexed, not in the sitemap', () => {
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.ok(html.includes('<link rel="canonical" href="https://ayvo.co/demo/" />'));
    assert.match(html, /<meta name="robots" content="noindex" \/>/);
    assert.doesNotMatch(readFileSync(join(site, 'sitemap.xml'), 'utf8'), /\/demo\//);
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1);
  });

  it('own CSS and JS only: no analytics, no consent script, no forms, no storage', () => {
    assert.deepEqual(
      [...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map((m) => m[1]),
      ['/demo/demo.js'],
    );
    assert.deepEqual(
      [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]),
      ['/demo/demo.css'],
    );
    assert.doesNotMatch(html, /consent|<form|<input/i);
    assert.doesNotMatch(
      js,
      /localStorage|sessionStorage|document\.cookie|indexedDB|fetch\(|XMLHttpRequest|sendBeacon|innerHTML|eval\(/,
    );
  });

  it('the same single screen as the real passport: same order and labels (EN + CZ)', () => {
    const ids = [...html.matchAll(/data-testid="([^"]+)"/g)]
      .map((m) => m[1])
      .filter((id) => PASSPORT_STRUCTURE.includes(id));
    assert.deepEqual(ids, PASSPORT_STRUCTURE);
    const t = dictionary();
    for (const lang of ['en', 'cs'])
      for (const [key, label] of Object.entries(PASSPORT_LABELS[lang]))
        assert.equal(t[lang][key], label, `${lang}.${key}`);
  });

  it('only the values differ, each marked: 3, demo status, fictitious hotel and code', () => {
    assert.match(html, /data-testid="demo-flag" data-i18n="flag">Illustrative demo data</);
    assert.match(html, /<p class="pp-count" data-testid="reuse-cycles">3<\/p>/);
    assert.match(html, /data-i18n="statusValue">In a hotel<\/span>\s*<span class="pp-demo-chip"/);
    assert.match(
      html,
      /<span class="pp-value">Hotel Aurora Demo<\/span>\s*<span class="pp-demo-chip" data-i18n="fictitiousChip">/,
    );
    assert.match(
      html,
      /data-testid="bottle-code">AYV-B-DEMO<\/span>\s*<span class="pp-demo-chip" data-i18n="fictitiousChip">/,
    );
  });

  it('CO2e shows the unavailable state of real data, never a number', () => {
    const co2 = html.slice(
      html.indexOf('<dt data-i18n="co2Label">'),
      html.indexOf('<div class="pp-fact" data-testid="fact-code">'),
    );
    assert.match(
      co2,
      /class="pp-value pp-unavailable" data-i18n="unavailable"\s*>Not available yet</,
    );
    assert.doesNotMatch(co2.replace(/<[^>]*>/g, ''), /\d/); // visible text only
  });

  it('one generic bottle visual, no product photo pair, no SKU; no QR panel, history or steps', () => {
    assert.equal(html.match(/<img\b/g).length, 2); // wordmark + the one bottle visual
    assert.match(html, /src="\/demo\/ayvo-bottle-illustration\.svg"/);
    assert.match(html, /not a specific product/);
    const svg = readFileSync(join(site, 'demo', 'ayvo-bottle-illustration.svg'), 'utf8');
    assert.doesNotMatch(svg, /<text|<image|href=/); // a drawing only: no label text, no photo
    assert.doesNotMatch(html, /ayvo-bottles|\.webp|Shampoo|Body Wash|Hand Soap/);
    assert.doesNotMatch(html, /ayvo-demo-qr|pp-history|pp-event|pp-step|Cycle 1/);
  });

  it('the demo QR files stay available separately (not on the screen)', () => {
    for (const f of ['ayvo-demo-qr.png', 'ayvo-demo-qr.svg'])
      assert.ok(readFileSync(join(site, 'demo', f)).length > 1000, f);
  });

  it('no real identifiers, tokens, people, partners or unbacked claims', () => {
    const text = `${html}\n${js}`;
    assert.doesNotMatch(
      text,
      /AYV-[BC]-\d|HT-\d|\/q\/|qr\.ayvo\.co|(?<![\w-])[A-Za-z0-9_-]{22}(?![\w-])/,
    );
    assert.doesNotMatch(text, /carbon|uhlík|waste saved|ušetř|\d+\s?ml\b|partner/i);
    assert.doesNotMatch(text, /\d+(?:[.,]\d+)?\s?(?:k?g|t)\s?CO/i);
  });

  it('English and Czech have the same keys; every data-i18n key exists', () => {
    const t = dictionary();
    assert.deepEqual(Object.keys(t.cs).sort(), Object.keys(t.en).sort());
    const keys = [...html.matchAll(/data-i18n(?:-alt|-label)?="([^"]+)"/g)].map((m) => m[1]);
    for (const k of keys) assert.ok(k in t.en, k);
    assert.equal(t.cs.flag, 'Ilustrativní ukázková data');
  });
});
