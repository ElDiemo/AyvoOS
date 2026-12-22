// The illustrative digital bottle passport demo (/demo/): static checks of its files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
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
  'product-name',
  'passport-invite',
  'reuse-cycles',
  'fact-status',
  'fact-place',
  'fact-co2e',
  'fact-code',
  'impact-method',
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

  it('the real passport screen with example values, each recognisable as an example (EN + CZ)', () => {
    const t = dictionary();
    // One quiet label says the data are illustrative.
    assert.match(
      html,
      /<p class="pp-band" data-testid="demo-flag" data-i18n="flag">Example – illustrative data<\/p>/,
    );
    assert.equal(t.en.flag, 'Example – illustrative data');
    assert.equal(t.cs.flag, 'Ukázková data');
    // The model bottle of the illustrative model (esg_demo_model.mjs): eight cycles (owner 2026-12-22).
    assert.match(html, /<p class="pp-count" data-testid="reuse-cycles" data-env="cycles">8<\/p>/);
    // An example status and a clearly fictitious hotel, in the same rows as on a real passport.
    assert.match(html, /data-testid="fact-status">[^]*?data-i18n="exampleStatus">In a hotel</);
    assert.match(
      html,
      /data-testid="fact-place">[^]*?data-i18n="exampleHotel">Hotel Aurora \(example\)</,
    );
    assert.equal(t.en.exampleStatus, 'In a hotel');
    assert.equal(t.cs.exampleStatus, 'V hotelu');
    assert.equal(t.en.exampleHotel, 'Hotel Aurora (example)');
    assert.equal(t.cs.exampleHotel, 'Hotel Aurora (ukázka)');
    // The fictitious hotel always says it is an example; no real name or brand.
    assert.match(t.en.exampleHotel, /\(example\)$/);
    assert.match(t.cs.exampleHotel, /\(ukázka\)$/);
    assert.doesNotMatch(`${html}\n${js}`, /radisson|hilton|marriott|accor|ihg|hyatt|wyndham/i);
    assert.match(html, /<dd class="pp-code" data-testid="bottle-code">AYV-B-DEMO<\/dd>/);
    assert.doesNotMatch(html, /pp-demo-chip|pp-tagline|Fictitious|Refillable/);
  });

  it('the invitation under the title line, word for word (EN + CZ), with no claim', () => {
    const t = dictionary();
    assert.equal(t.en.inviteLead, 'You’re part of this bottle’s reuse journey.');
    assert.equal(
      t.en.inviteText,
      'Your stay is one stop along the way. When the bottle is empty, your hotel sends it back to AYVO. We wash and refill it for future guests.',
    );
    assert.equal(t.cs.inviteLead, 'I váš pobyt je součástí příběhu téhle lahve.');
    assert.equal(
      t.cs.inviteText,
      'Když se vyprázdní, hotel ji vrátí do AYVO. Umyjeme ji a znovu naplníme pro další hosty.',
    );
    // Plain text under the title: no card, no button or link of its own.
    const invite = html.slice(
      html.indexOf('data-testid="passport-invite"'),
      html.indexOf('<section class="pp-card"'),
    );
    assert.doesNotMatch(invite, /<a\b|<button|pp-card/);
    // No savings figure and no "after every stay".
    const words = `${t.en.inviteLead} ${t.en.inviteText} ${t.cs.inviteLead} ${t.cs.inviteText}`;
    assert.doesNotMatch(words, /\d|save|saving|úspor|every stay|each stay|každém pobytu/i);
  });

  it('the short story of the model bottle (8 cycles) and the product name from the label', () => {
    const t = dictionary();
    assert.equal(t.en.title, 'Eight journeys. One bottle.');
    assert.equal(t.cs.title, 'Osm oběhů. Pořád stejná lahev.');
    assert.match(html, /<h1 class="pp-h1" data-i18n="title">Eight journeys\. One bottle\.<\/h1>/);
    assert.match(
      html,
      /<p class="pp-product" data-testid="product-name">AYVO® Hair &amp; Body Wash<\/p>/,
    );
    // No volume, scent, INCI, allergens or composition claims without the variant's documents.
    // The only volume is the verified "330 ml" of this variant's label (owner 2026-12-08).
    assert.doesNotMatch(
      `${html}\n${js}`.replaceAll('330 ml', ''),
      /\d+\s?ml\b|INCI|ingredient|složení|allergen|alergen|parfum|fragrance|vůně|scent/i,
    );
  });

  it('CO2e, plastic and packs of the model bottle (owner 2026-12-22): figures only from the illustrative model, under the example band; the method opens on request', () => {
    const t = dictionary();
    assert.equal(t.en.co2Pending, 'compared with single-use packs');
    assert.equal(t.cs.co2Pending, 'oproti jednorázovým balením');
    for (const k of ['co2', 'plastic', 'packs'])
      assert.match(html, new RegExp(`data-env="${k}"`), k);
    assert.match(t.en.methodPilot, /^Illustrative figures for a model bottle/);
    // A closed <details> (no JavaScript needed) with the method and its sources.
    assert.match(html, /<details class="pp-details" data-testid="impact-method">/);
    assert.doesNotMatch(html, /<details[^>]*\sopen/);
    assert.equal(t.en.methodTitle, 'How we calculate impact');
    assert.equal(t.cs.methodTitle, 'Jak počítáme dopad');
    assert.match(t.en.methodText, /original amenity system with AYVO's for the same amount/);
    for (const part of [
      'bottle and pump once',
      'washing',
      'refill packaging',
      'and back',
      'end of life',
    ])
      assert.ok(t.en.methodText.includes(part), part);
    assert.ok(
      html.includes(
        'href="https://www.wri.org/research/estimating-and-reporting-comparative-emissions-impacts-products"',
      ),
    );
    assert.ok(
      html.includes('href="https://pub.epsilon.slu.se/25276/1/obersteiner_g_et_al_210908.pdf"'),
    );
    assert.match(t.en.methodStudyNote, /values are not transferred to AYVO/);
    assert.match(t.cs.methodStudyNote, /nepřenášíme/);
  });

  it('one product photo from the site asset in a thin gold frame, 330 ml; no pair, no QR panel', () => {
    assert.equal(html.match(/<img\b/g).length, 2); // wordmark + the one bottle photo
    assert.match(
      html,
      /<figure class="pp-photo" data-testid="bottle-frame">[^]*?src="\/demo\/ayvo-hair-body-wash\.webp"/,
    );
    assert.match(html, /<p class="pp-volume" data-testid="bottle-volume">330 ml<\/p>/);
    // The whole passport in a thin gold line on cream, with the gold top band.
    const css = readFileSync(join(site, 'demo', 'demo.css'), 'utf8');
    assert.match(css, /\.pp-passport \{[^}]*border: 1px solid var\(--pp-line\)/);
    assert.match(css, /\.pp-band \{[^}]*background: var\(--pp-band\)/);
    // Cropped 1:1 from /assets/img/ayvo-hero-products.webp (the right bottle) — no new artwork.
    const photo = readFileSync(join(site, 'demo', 'ayvo-hair-body-wash.webp'));
    assert.equal(
      createHash('sha256').update(photo).digest('hex'),
      '51d61cc3a3074ec2a34e63630928962043ec1febef88cb9364951da41c6ebfdc',
    );
    assert.ok(photo.length < 40_000);
    assert.ok(statSync(join(site, 'assets', 'img', 'ayvo-hero-products.webp')).size > 0);
    assert.doesNotMatch(html, /ayvo-bottles|ayvo-bottle-illustration|Shampoo|Hand Soap/);
    assert.doesNotMatch(html, /ayvo-demo-qr|pp-history|pp-event|pp-step|Cycle 1/);
  });

  it('the demo QR files stay available separately (not on the screen)', () => {
    for (const f of ['ayvo-demo-qr.png', 'ayvo-demo-qr.svg'])
      assert.ok(readFileSync(join(site, 'demo', f)).length > 1000, f);
  });

  it('no real identifiers, tokens, people, partners or unbacked claims', () => {
    const text = `${html}\n${js}`.replaceAll('330 ml', ''); // the verified label volume
    assert.doesNotMatch(
      text,
      /AYV-[BC]-\d|HT-\d|\/q\/|qr\.ayvo\.co|(?<![\w-])[A-Za-z0-9_-]{22}(?![\w-])/,
    );
    assert.doesNotMatch(text, /carbon|uhlík|waste saved|\d+\s?ml\b|partner|radisson/i);
    // CO₂e figures only in the model bottle's value fields (data-env), never in a sentence.
    const outsideValues = html.replace(/data-env="[a-z0-9]+">[^<]*/g, '');
    assert.doesNotMatch(outsideValues, /\d+(?:[.,]\d+)?\s?(?:k?g|t)\s?CO/i);
  });

  it('13 European languages: every one has every text; the select offers all 13', () => {
    const t = dictionary();
    const langs = ['en', 'cs', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'nb', 'pt', 'fi'];
    assert.deepEqual(Object.keys(t), langs);
    const keys = Object.keys(t.en).sort();
    for (const l of langs) {
      assert.deepEqual(Object.keys(t[l]).sort(), keys, l);
      for (const [k, v] of Object.entries(t[l]))
        assert.ok(String(v).trim().length > 0, `${l}.${k}`);
      // The fictitious hotel says it is an example, in every language.
      assert.match(t[l].exampleHotel, /^Hôtel Aurora \(|^Hotel Aurora \(/, l);
      // No figure and no savings claim in the guest texts and the CO2e row.
      const words = [
        t[l].inviteLead,
        t[l].inviteText,
        t[l].co2Pending,
        t[l].co2Scope,
        t[l].methodPilot,
      ];
      assert.doesNotMatch(words.join(' '), /\d/, l);
      assert.match(t[l].title, /^8 |^Eight |^Osm /, l);
    }
    const options = [...html.matchAll(/<option value="([a-z]{2})" lang="\1"/g)].map((m) => m[1]);
    assert.deepEqual(options, langs);
  });

  it('English and Czech have the same keys; every data-i18n key exists', () => {
    const t = dictionary();
    assert.deepEqual(Object.keys(t.cs).sort(), Object.keys(t.en).sort());
    const keys = [...html.matchAll(/data-i18n(?:-alt|-label)?="([^"]+)"/g)].map((m) => m[1]);
    for (const k of keys) assert.ok(k in t.en, k);
    assert.equal(t.en.flag, 'Example – illustrative data');
  });
});

describe('/demo/ — the website passes the visitor language (?lang=)', () => {
  it('a supported ?lang= wins over the browser; an unknown one falls back to the browser', () => {
    assert.equal(runDemo(['de-DE'], undefined, '?lang=cs').lang, 'cs');
    assert.equal(runDemo(['de-DE'], undefined, '?lang=no').lang, 'nb');
    assert.equal(runDemo(['de-DE'], undefined, '?lang=constructor').lang, 'de');
    assert.equal(runDemo(['xx'], undefined, '?lang=<script>').lang, 'en');
  });
});

/**
 * demo.js in a minimal DOM: the browser language → the page language, the selected option, the
 * title and the texts. Review of the language selection (2026-12-09): only an own key of TEXT (one
 * of the 13) or a known alias is a language — never an inherited name such as "constructor" — and
 * anything else falls back to English.
 */
function runDemo(languages, choose, search = '') {
  const root = { lang: 'en' };
  const headline = { dataset: { i18n: 'title' }, textContent: '' };
  const flag = { dataset: { i18n: 'flag' }, textContent: '' };
  const listeners = {};
  const select = {
    value: '',
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
  };
  const document = {
    documentElement: root,
    title: '',
    querySelector: (s) => (s === '[data-lang-select]' ? select : null),
    querySelectorAll: (s) => (s === '[data-i18n]' ? [headline, flag] : []),
  };
  vm.runInNewContext(js, {
    document,
    navigator: { languages, language: languages[0] ?? '' },
    location: { search },
    URLSearchParams,
    window: { self: 1, top: 1 },
  });
  if (choose !== undefined) {
    select.value = choose;
    listeners.change();
  }
  return {
    lang: root.lang,
    option: select.value,
    title: document.title,
    headline: headline.textContent,
    flag: flag.textContent,
  };
}

describe('/demo/ — choosing the language', () => {
  const t = dictionary();
  const LANGS = Object.keys(t);
  const english = {
    lang: 'en',
    option: 'en',
    title: `AYVO Hair & Body Wash – ${t.en.flag}`,
    headline: t.en.title,
    flag: t.en.flag,
  };

  it('each of the 13 languages is chosen with its own option, title and texts', () => {
    assert.equal(LANGS.length, 13);
    for (const l of LANGS) {
      const tag = l === 'nb' ? 'nb-NO' : `${l}-XX`;
      assert.deepEqual(
        runDemo([tag]),
        {
          lang: l,
          option: l,
          title: `AYVO Hair & Body Wash – ${t[l].flag}`,
          headline: t[l].title,
          flag: t[l].flag,
        },
        l,
      );
    }
  });

  it('known aliases: no and nn mean Norwegian Bokmål', () => {
    for (const tag of ['no', 'nn-NO', 'NO']) assert.equal(runDemo([tag]).lang, 'nb', tag);
    assert.equal(runDemo(['nn']).option, 'nb');
  });

  it('an unknown language — also one named like an inherited property — falls back to English', () => {
    for (const tag of [
      'hu-HU',
      'sk',
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
      'valueOf',
      '',
    ])
      assert.deepEqual(runDemo([tag]), english, tag);
  });

  it('an unknown language before a supported one: the supported one is chosen', () => {
    assert.equal(runDemo(['constructor', 'cs-CZ']).lang, 'cs');
    assert.equal(runDemo(['__proto__', 'nn']).lang, 'nb');
  });

  it('the select accepts only one of the 13; anything else shows English with a valid option', () => {
    assert.equal(runDemo(['en-GB'], 'fi').lang, 'fi');
    for (const value of ['constructor', '__proto__', 'xx', ''])
      assert.deepEqual(runDemo(['cs-CZ'], value), english, value);
  });
});
