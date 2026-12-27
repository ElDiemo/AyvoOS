// The static site as files (ADR 0040): languages and their metadata, every local link and asset
// resolves, anchors exist, the same section ids in every language (the language switch keeps the
// section), nothing loads from elsewhere (no external fonts, no WordPress leftovers; Google
// Analytics 4 only from the one opt-in script, ADR 0040 amendment), nothing the strict CSP would
// block, and the Caddy redirect targets exist.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'site');
const read = (rel) => readFileSync(join(site, rel), 'utf8');

/** The 13 languages: their URL prefix and BCP 47 tag (ADR 0040; /cz/ and /no/ kept). */
const LANGS = [
  ['', 'en'],
  ['cz/', 'cs'],
  ['de/', 'de'],
  ['fr/', 'fr'],
  ['es/', 'es'],
  ['it/', 'it'],
  ['pl/', 'pl'],
  ['nl/', 'nl'],
  ['sv/', 'sv'],
  ['da/', 'da'],
  ['no/', 'nb'],
  ['pt/', 'pt'],
  ['fi/', 'fi'],
];
/** Every page type of the site (owner 2026-12-21: 6 segments + 4 cross-cutting pages + contact). */
const SLUGS = [
  '',
  'hospitality/',
  'care/',
  'workplace/',
  'active/',
  'education/',
  'health/',
  'how-it-works/',
  'technology/',
  'for-groups/',
  'innovation/',
  'contact/',
];
/** Where a plain form post lands (ADR 0054): in every language, never in the sitemap. */
const RESULT_SLUGS = ['contact/thanks/', 'contact/error/'];
const page = (prefix, slug, lang) => ({
  file: `${prefix}${slug}index.html`,
  path: `/${prefix}${slug}`,
  lang,
  slug,
  prefix,
});
const HOMES = LANGS.map(([prefix, lang]) => page(prefix, '', lang));
const PAGES = LANGS.flatMap(([prefix, lang]) => SLUGS.map((slug) => page(prefix, slug, lang)));
const ALL_PAGES = [
  ...PAGES,
  ...LANGS.flatMap(([prefix, lang]) => RESULT_SLUGS.map((slug) => page(prefix, slug, lang))),
];
const ORIGIN = 'https://ayvo.co';
/** HTML with Prettier's line breaks inside tags removed: one space, never before `>`. */
const flatHtml = (h) => h.replace(/\s+/g, ' ').replace(/\s+>/g, '>');

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const attrs = (html, name) =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((m) => m[1]);
const ids = (html) => attrs(html, 'id');
/** Width and height of a WebP file (VP8X, VP8 or VP8L). */
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error(`unknown WebP chunk ${chunk}`);
}
/** A site path ("/", "/cz/", "/assets/x.css") → the file it serves. */
const fileOf = (path) => join(site, path.endsWith('/') ? `${path}index.html` : path);

/**
 * The only external links of the site: the method sources cited by /demo/ under "How we calculate
 * impact" (owner 2026-12-08) — plain links (navigation), never loaded resources.
 */
const DEMO_METHOD_SOURCES = new Set([
  'https://www.wri.org/research/estimating-and-reporting-comparative-emissions-impacts-products',
  'https://pub.epsilon.slu.se/25276/1/obersteiner_g_et_al_210908.pdf',
]);

describe('pages', () => {
  for (const pg of ALL_PAGES) {
    const html = read(pg.file);
    it(`${pg.path}: language, title, description, canonical, hreflang of the same page`, () => {
      assert.match(html, new RegExp(`^<!doctype html>\\n<html lang="${pg.lang}">`));
      assert.match(html, /<title>[^<]{10,}<\/title>/);
      assert.match(html, /<meta\s+name="description"\s+content="[^"]{10,}"/);
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${pg.path}" />`));
      for (const [prefix, lang] of LANGS)
        assert.ok(
          html.includes(
            `<link rel="alternate" hreflang="${lang}" href="${ORIGIN}/${prefix}${pg.slug}" />`,
          ),
          `hreflang ${lang}`,
        );
      assert.ok(
        html.includes(`<link rel="alternate" hreflang="x-default" href="${ORIGIN}/${pg.slug}" />`),
      );
      assert.equal(html.match(/<h1[\s>]/g)?.length, 1, 'exactly one h1');
    });

    it(`${pg.path}: the language switch marks this page and links the same page in all 13`, () => {
      const html = flatHtml(read(pg.file));
      const current = [
        ...html.matchAll(/<a href="([^"]+)"[^>]*hreflang="[^"]+"[^>]*aria-current="page"/g),
      ].map((m) => m[1]);
      assert.deepEqual([...new Set(current)], [pg.path]);
      for (const [prefix, lang] of LANGS)
        assert.ok(html.includes(`<a href="/${prefix}${pg.slug}" hreflang="${lang}"`), lang);
    });

    it(`${pg.path}: links stay in this language; no unbacked claims; no portal sign-in yet`, () => {
      const main = html.match(/<main[\s\S]*<\/main>/)[0];
      for (const href of attrs(main, 'href'))
        if (href.startsWith('/demo/'))
          // The passport demo is one page for all languages: it gets the page's language.
          assert.match(href, new RegExp(`^/demo/\\?lang=${pg.lang}$`), href);
        else if (href.startsWith('/') && !href.startsWith('/assets/'))
          assert.ok(
            pg.prefix === ''
              ? !/^\/(cz|de|fr|es|it|pl|nl|sv|da|no|pt|fi)\//.test(href)
              : href.startsWith(`/${pg.prefix}`),
            `${href}`,
          );
      // No CO2 figures, savings percentages or regulatory compliance promises on the site.
      // CO₂e figures and percentages only inside the labelled interactive preview (illustrative data).
      const text = html
        .replace(/\shref="[^"]*"/g, '')
        .replace(/<section id="portal"[\s\S]*?<\/section>/, '');
      assert.doesNotMatch(text, /CO2|CO₂|\d+\s?%/i);
      // The European framework is named only as a pillar of The AYVO Standard (owner 2026-12-21),
      // never as a compliance promise elsewhere; no certification name unless verified.
      const outside = text.replace(/<section id="standard"[\s\S]*?<\/section>/, '');
      assert.doesNotMatch(outside, /regulat|regulac|Regulier/i);
      const certs = JSON.parse(
        readFileSync(join(root, 'i18n', 'certifications.json'), 'utf8'),
      ).certifications;
      for (const c of certs.filter((x) => x.status !== 'verified'))
        assert.ok(
          !html.includes(c.name) && !/Nordic Swan|Ecolabel|ISO 22716|ISO 9001|ISO 14001/.test(html),
          c.id,
        );
      assert.doesNotMatch(html, /portal\.ayvo\.co/);
    });
  }

  for (const home of HOMES) {
    it(`${home.path}: the hero leads to Hospitality and to the system, with the slogan`, () => {
      const html = flatHtml(read(home.file));
      const hero = html.match(/<section id="top"[\s\S]*?<\/section>/)[0];
      assert.deepEqual(attrs(hero, 'href'), [`/${home.prefix}hospitality/`, '#system']);
      assert.ok(html.includes('Refill. Redefined.'));
      assert.match(
        html,
        /<link rel="preload" as="image" href="\/assets\/img\/ayvo-hero-scene\.webp"[^>]*fetchpriority="high" \/>/,
      );
    });
  }

  for (const [prefix, lang] of LANGS) {
    it(`/${prefix}contact/: the form posts to the enquiry intake (ADR 0054), with honeypot and language`, () => {
      const html = flatHtml(read(`${prefix}contact/index.html`));
      const form = html.match(/<form class="ayvo-form"[\s\S]*?<\/form>/)[0];
      assert.match(
        form,
        /^<form class="ayvo-form" data-enquiry novalidate method="post" action="\/enquiry" /,
      );
      assert.ok(form.includes(`data-thanks="/${prefix}contact/thanks/"`));
      assert.ok(form.includes(`<input type="hidden" name="lang" value="${lang}" />`));
      assert.ok(form.includes('<input type="hidden" name="token" value="" />'));
      assert.match(
        form,
        /<div class="ayvo-hp" aria-hidden="true">[\s\S]*name="website" tabindex="-1" autocomplete="off"/,
      );
      // Exactly the fields the intake accepts (apps/enquiry/src/validate.mjs).
      const names = [...new Set(attrs(form, 'name'))].sort();
      assert.deepEqual(names, [
        'country',
        'email',
        'lang',
        'message',
        'name',
        'organisation',
        'phone',
        'privacy',
        'rooms',
        'segment',
        'sites',
        'size',
        'token',
        'website',
      ]);
      for (const k of ['sending', 'err-token', 'err-rate', 'err-unavailable'])
        assert.match(form, new RegExp(`data-${k}="[^"]{3,}"`));
      assert.doesNotMatch(html, /mailto:hello@ayvo\.co\?/, 'no prepared mail any more');
      assert.ok(
        html.includes('href="mailto:hello@ayvo.co"'),
        'the address stays as an alternative',
      );
    });
  }

  it('every language has the same section ids as English on every page, in the same order', () => {
    for (const slug of [...SLUGS, ...RESULT_SLUGS]) {
      const sections = LANGS.map(([prefix]) =>
        [...read(`${prefix}${slug}index.html`).matchAll(/<section\b[^>]*\sid="([^"]+)"/g)].map(
          (m) => m[1],
        ),
      );
      assert.ok(sections[0].length >= 1, slug);
      for (const s of sections) assert.deepEqual(s, sections[0], slug);
    }
    assert.deepEqual(
      [...read('index.html').matchAll(/<section\b[^>]*\sid="([^"]+)"/g)].map((m) => m[1]),
      [
        'top',
        'system',
        'hospitality',
        'solutions',
        'product',
        'ayvo-os',
        'standard',
        'europe',
        'contact',
      ],
      'the 9 home blocks (owner 2026-12-22: one compact AYVO OS block between Product & design and the Standard)',
    );
  });

  /**
   * The two sections of 2026-12-09 (owner): Collections, then European deliveries. Only
   * documented statements; the delivery countries only from the verified list — empty until the
   * owner confirms it, then only the AYVO headquarters (no number, no list, no placeholder).
   */
  const DELIVERY = JSON.parse(readFileSync(join(root, 'i18n', 'delivery_countries.json'), 'utf8'));
  it('the verified delivery list: unique codes; the map highlights exactly its countries', () => {
    assert.ok(Array.isArray(DELIVERY.countries));
    if (DELIVERY.countries.length) assert.ok(DELIVERY.source, 'a verified list names its source');
    for (const field of ['alpha2', 'numeric']) {
      const codes = DELIVERY.countries.map((c) => String(c[field]));
      assert.equal(new Set(codes).size, codes.length, `unique ${field}`);
    }
    const svg = read('assets/img/ayvo-europe-map.svg');
    const highlighted = [...svg.matchAll(/data-delivery-country="(\d+)"/g)].map((m) => m[1]);
    assert.deepEqual(
      highlighted.sort(),
      DELIVERY.countries.map((c) => String(c.numeric).padStart(3, '0')).sort(),
    );
  });

  for (const page of PAGES.filter((p) => p.slug === 'hospitality/')) {
    it(`${page.path}: Collections (Essential / Premium / Signature) and European deliveries`, () => {
      const html = read(page.file);
      // Whitespace as formatted by prettier (line breaks inside tags) normalised away.
      const flat = (h) => h.replace(/\s+/g, ' ').replace(/\s+>/g, '>').replace(/> </g, '><');
      const collections = flat(html.match(/<section id="collections"[\s\S]*?<\/section>/)[0]);
      // One picture area (owner 2026-12-22): the three collection photos, one shown; the names choose
      // it and stay real text, the products real HTML lists (dl / ul) – visible without JavaScript.
      const imgs = [...collections.matchAll(/<img\s[^>]*>/g)].map((m) => m[0]);
      assert.deepEqual(
        imgs.map((i) => i.match(/src="\/assets\/img\/v\/ayvo-collection-([a-z]+)\.webp"/)[1]),
        ['essential', 'premium', 'signature'],
      );
      for (const i of imgs) assert.match(i, /loading="lazy"/);
      assert.doesNotMatch(
        collections,
        /<svg|ayvo-hero-products|ayvo-card|ayvo-btn|ayvo-collection-tag/,
      );
      const rows = [
        ...collections.matchAll(
          /<div class="ayvo-row" data-collection="([a-z]+)"><dt class="ayvo-row-name"><button type="button" class="ayvo-row-pick" data-pick="[a-z]+" aria-pressed="(?:true|false)"> ?([A-Za-z]+) ?<\/button><\/dt><dd class="ayvo-row-items"><ul class="ayvo-dotlist">([\s\S]*?)<\/ul><\/dd><\/div>/g,
        ),
      ];
      assert.deepEqual(
        rows.map((r) => [r[1], r[2]]),
        [
          ['essential', 'Essential'],
          ['premium', 'Premium'],
          ['signature', 'Signature'],
        ],
      );
      const items = (c) => [...c.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1].trim());
      const [essential, premium, signature] = rows.map((r) => items(r[3]));
      // Essential: liquid soap + Hair & Body Wash; Premium: soap, shower gel, shampoo, conditioner;
      // Signature: Premium + body lotion, on request.
      assert.equal(essential.length, 2);
      assert.equal(essential[0], premium[0]);
      assert.equal(essential[1], 'Hair &amp; Body Wash');
      assert.equal(premium.length, 4);
      assert.deepEqual(signature.slice(0, 4), premium);
      assert.equal(signature.length, 5);
      assert.match(
        signature[4],
        /^[^<(]+$/,
        'every collection product can be delivered – no availability note',
      );
      const deliveries = flat(html.match(/<section id="deliveries"[\s\S]*?<\/section>/)[0]);
      assert.match(
        deliveries,
        /<img\s+src="\/assets\/img\/ayvo-europe-map\.svg"[^>]*alt="[^"]{10,}"/,
      );
      // One figure: the map, then its only figcaption (the headquarters, and the countries once confirmed).
      const figure = deliveries.match(/<figure class="ayvo-map">([\s\S]*?)<\/figure>/)[1];
      assert.match(
        figure,
        /^<img\s[^>]*><figcaption class="ayvo-map-legend">[\s\S]*<\/figcaption>$/,
      );
      assert.equal(figure.match(/<figcaption/g).length, 1);
      assert.match(
        figure,
        /<span class="ayvo-map-hq"><span class="ayvo-map-dot" aria-hidden="true"><\/span><span>[^<]{4,}<\/span><span class="ayvo-map-place">[^<]{4,}<\/span><\/span>/,
      );
      assert.doesNotMatch(deliveries, /<svg|<script/);
      // The number, the highlight and the list only from the verified list; until then the
      // headquarters only — no number, no empty list, no placeholder.
      const heading = deliveries
        .match(/<h2[^>]*data-deliveries-heading>([\s\S]*?)<\/h2>/)[1]
        .replace(/<[^>]+>/g, '');
      const listed = [...deliveries.matchAll(/data-delivery-countries>([\s\S]*?)<\/ul>/g)];
      if (DELIVERY.countries.length === 0) {
        assert.doesNotMatch(heading, /\d/);
        assert.equal(listed.length, 0);
        assert.doesNotMatch(deliveries, /data-delivery-heading/);
      } else {
        assert.ok(DELIVERY.source);
        assert.ok(heading.includes(String(DELIVERY.countries.length)));
        assert.equal(listed[0][1].match(/<li>/g).length, DELIVERY.countries.length);
        assert.match(
          figure,
          /<figcaption[^>]*>[\s\S]*data-delivery-countries[\s\S]*<\/figcaption>$/,
        );
      }
      const mails = attrs(deliveries, 'href');
      assert.equal(mails.length, 1);
      assert.match(mails[0], /^mailto:hello@ayvo\.co\?subject=[^&\s]+$/);
      // The visible text of both sections: no prices, certificates, partners, CO2 figures or placeholders.
      const text = (collections + deliveries).replace(/<[^>]+>/g, ' ');
      assert.doesNotMatch(text, /CO2|CO₂|\d+\s?%|Radisson|Nordic Swan|Svanen|Ecolabel|€/i);
      assert.doesNotMatch(text, /(^|[^\p{L}])(EUR|CZK|Kč|XX)(?![\p{L}])/u);
    });
  }

  it('ids are unique per page', () => {
    for (const p of [...ALL_PAGES.map((x) => x.file), '404.html']) {
      const list = ids(read(p));
      assert.equal(new Set(list).size, list.length, p);
    }
  });
});

describe('links and assets', () => {
  const htmlFiles = files(site).filter((f) => f.endsWith('.html'));

  it('every local href/src resolves to a file; every #anchor exists on its page', () => {
    for (const f of files(site).filter((x) => x.endsWith('.html'))) {
      const html = readFileSync(f, 'utf8');
      const own = new Set(ids(html));
      const sources = f.endsWith(join('demo', 'index.html')) ? DEMO_METHOD_SOURCES : new Set();
      for (const ref of [...attrs(html, 'href'), ...attrs(html, 'src')]) {
        if (/^(https:\/\/ayvo\.co\/|mailto:)/.test(ref)) continue;
        if (sources.has(ref) && attrs(html, 'src').every((s) => s !== ref)) continue;
        assert.ok(!/^[a-z]+:/i.test(ref) && !ref.startsWith('//'), `${f}: external ${ref}`);
        if (ref.startsWith('#')) {
          assert.ok(own.has(ref.slice(1)), `${f}: missing anchor ${ref}`);
          continue;
        }
        assert.ok(ref.startsWith('/'), `${f}: relative ${ref}`);
        const [path, hash] = ref.split('?')[0].split('#');
        assert.ok(existsSync(fileOf(path)), `${f}: ${ref} does not exist`);
        if (hash) assert.ok(ids(readFileSync(fileOf(path), 'utf8')).includes(hash), ref);
      }
    }
  });

  it('absolute URLs point only to the canonical site and to files that exist', () => {
    for (const f of htmlFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/https:\/\/ayvo\.co(\/[^"\s]*)/g))
        assert.ok(existsSync(fileOf(m[1])), `${f}: ${m[0]}`);
    }
  });

  it('SVG files are well-formed: an XML comment never contains "--" (the image would not load)', () => {
    for (const f of files(site).filter((x) => x.endsWith('.svg'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<!--([\s\S]*?)-->/g))
        assert.ok(!m[1].includes('--'), f);
    }
  });

  it('art-directed phone crops (<source>) have their real dimensions and a visualisation label', () => {
    let seen = 0;
    for (const f of htmlFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<source\s[^>]*>/g)) {
        seen++;
        const [, src] = m[0].match(/\ssrcset="([^" ]+)"/);
        const [, w] = m[0].match(/\swidth="(\d+)"/);
        const [, h] = m[0].match(/\sheight="(\d+)"/);
        assert.match(m[0], /\smedia="\(max-width: 960px\)"/, f);
        assert.deepEqual(webpSize(readFileSync(fileOf(src))), [Number(w), Number(h)], src);
      }
      for (const fig of readFileSync(f, 'utf8').matchAll(
        /<figure class="ayvo-visual[^"]*ayvo-visual-art[\s\S]*?<\/figure>/g,
      ))
        assert.match(fig[0], /ayvo-visual-label/, f);
    }
    assert.ok(seen > 0, 'the delivered visualisations with a phone crop are served');
  });

  it('images have alt text and their real dimensions', () => {
    for (const f of htmlFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/<img\s[^>]*>/g)) {
        assert.match(m[0], /\salt="[^"]+"/, `${f}: ${m[0]}`);
        const [, w] = m[0].match(/\swidth="(\d+)"/) ?? [];
        const [, h] = m[0].match(/\sheight="(\d+)"/) ?? [];
        const [, src] = m[0].match(/\ssrc="([^"]+)"/);
        const file = readFileSync(fileOf(src));
        if (src.endsWith('.svg')) {
          const svg = file.toString('utf8');
          assert.equal(svg.match(/<svg[^>]*\swidth="(\d+)"/)?.[1], w, src);
          assert.equal(svg.match(/<svg[^>]*\sheight="(\d+)"/)?.[1], h, src);
        } else if (src.endsWith('.webp')) {
          assert.deepEqual(webpSize(file), [Number(w), Number(h)], src);
        } else {
          assert.equal(file.readUInt32BE(16), Number(w), src);
          assert.equal(file.readUInt32BE(20), Number(h), src);
        }
      }
    }
  });
});

describe('no third parties except the opt-in analytics script, strict CSP', () => {
  const CONSENT = join(site, 'assets', 'consent.js');
  const all = files(site).filter((f) => /\.(html|css|js|txt|xml)$/.test(f) && f !== CONSENT);
  const FORBIDDEN = [
    /googletagmanager|google-analytics|gtag\(|dataLayer/i,
    /cookieyes|cookie-law-info|cky-/i,
    /fonts\.googleapis|fonts\.gstatic|@import|@font-face/i,
    /wp-content|wp-json|wp-includes|xmlrpc|elementor|jquery/i,
    /portal\.ayvo\.co/i,
  ];

  it('no tracking, external fonts or WordPress leftovers', () => {
    for (const f of all) {
      const text = readFileSync(f, 'utf8');
      for (const re of FORBIDDEN) assert.doesNotMatch(text, re, f);
    }
  });

  it('Google Analytics 4 only in consent.js: one ID, advertising denied, no user data', () => {
    const js = readFileSync(CONSENT, 'utf8');
    assert.deepEqual([...new Set(js.match(/G-[A-Z0-9]{6,}/g))], ['G-W8X01GWW5Z']);
    assert.deepEqual(js.match(/https:\/\/[^\s'`"]+/g), [
      'https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}',
    ]);
    assert.match(js, /PUBLIC_HOSTS = \['ayvo\.co', 'www\.ayvo\.co'\]/);
    for (const ad of ['ad_storage', 'ad_user_data', 'ad_personalization']) {
      assert.match(js, new RegExp(`${ad}: 'denied'`));
      assert.doesNotMatch(js, new RegExp(`${ad}: 'granted'`));
    }
    assert.match(js, /allow_google_signals: false/);
    assert.match(
      js,
      /page_location: `\$\{window\.location\.origin\}\$\{window\.location\.pathname\}`/,
    );
    assert.match(js, /cookie_expires: COOKIE_EXPIRES_S/);
    assert.match(js, /COOKIE_EXPIRES_S = 180 \* 24 \* 60 \* 60;/);
    assert.match(js, /cookie_update: false/);
    assert.match(js, /allow_ad_personalization_signals: false/);
    assert.doesNotMatch(js, /user_id|(?<!ad_)user_data|email|gtag\('event'/i);
    assert.doesNotMatch(js, /\beval\(|new Function|innerHTML|document\.write/);
    // Every page with the banner loads the script and offers the choice again in the footer.
    for (const page of ALL_PAGES) {
      const html = read(page.file);
      assert.match(html, /<script src="\/assets\/consent\.js" defer><\/script>/, page.file);
      const banner = html.match(/<section\s+class="ayvo-consent"[\s\S]*?<\/section>/)[0];
      assert.match(banner, /\shidden\s*>/, `${page.file}: hidden until the script decides`);
      const choices = [
        ...banner.matchAll(
          /<button type="button" class="ayvo-consent-btn" data-consent="(granted|denied)">/g,
        ),
      ].map((m) => m[1]);
      assert.deepEqual(choices, ['granted', 'denied'], page.file);
      assert.doesNotMatch(banner, /autofocus|aria-pressed|checked|selected/, page.file);
      assert.match(banner, /Google Analytics 4/, page.file);
      assert.match(banner, /_ga/, page.file);
      assert.match(
        html,
        /<button type="button" class="ayvo-consent-open" data-consent-open hidden>/,
      );
    }
  });

  it('nothing the CSP blocks: no inline style, no inline script, no event handlers', () => {
    for (const f of all.filter((x) => x.endsWith('.html'))) {
      const html = readFileSync(f, 'utf8');
      assert.doesNotMatch(html, /\sstyle="/, `${f}: inline style`);
      assert.doesNotMatch(html, /<style[\s>]/, `${f}: style element`);
      assert.doesNotMatch(html, /\son[a-z]+="/, `${f}: event handler`);
      for (const m of html.matchAll(/<script\b[^>]*>/g)) assert.match(m[0], /\ssrc="\//, f);
    }
  });
});

describe('robots, sitemap, Caddy', () => {
  it('robots points to the sitemap; the sitemap lists the 13 languages with alternates', () => {
    assert.match(read('robots.txt'), /^Sitemap: https:\/\/ayvo\.co\/sitemap\.xml$/m);
    const xml = read('sitemap.xml');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    // Every page in every language, each with its 13 alternates + x-default; the result pages never.
    assert.deepEqual([...locs].sort(), PAGES.map((p) => `${ORIGIN}${p.path}`).sort());
    assert.equal(xml.match(/<xhtml:link /g).length, PAGES.length * (LANGS.length + 1));
    assert.doesNotMatch(xml, /contact\/(thanks|error)/);
  });

  it('every redirect of the Caddyfile leads to a page or file that exists', () => {
    const caddy = readFileSync(join(root, 'Caddyfile'), 'utf8');
    const redirects = [...caddy.matchAll(/^\s*redir (\S+) (\S+) 301$/gm)];
    assert.ok(redirects.length >= 10);
    for (const [, from, to] of redirects) {
      const shadowed = existsSync(fileOf(from)) && statSync(fileOf(from)).isFile();
      assert.ok(!shadowed, `${from} shadows a file`);
      assert.ok(existsSync(fileOf(to)), `${from} → ${to}`);
    }
  });

  it('relative links of the README resolve (from apps/marketing/)', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const links = [...readme.matchAll(/\]\((\.{1,2}\/[^)#]+)\)/g)].map((m) => m[1]);
    assert.ok(links.length > 0);
    for (const l of links) assert.ok(existsSync(resolve(root, l)), l);
  });

  it('indexing follows the environment (one artifact): only drafts, result pages and 404 say noindex; the DEV notice is hidden', () => {
    for (const f of files(site).filter((x) => x.endsWith('.html'))) {
      const html = readFileSync(f, 'utf8');
      const own = /<meta name="robots" content="noindex" \/>/.test(html);
      const expected = /\/(contact\/thanks|contact\/error|demo)\/index\.html$|404\.html$/.test(f);
      assert.equal(own, expected, f);
      assert.doesNotMatch(html, /noindex, nofollow/, f);
      // Owner 2026-12-22 (GO LIVE): no "design proposal for review" notice in the released files.
      assert.doesNotMatch(html, /ayvo-proto|data-dev-only/, f);
    }
  });

  it('the 404 page links back to every language', () => {
    const html = read('404.html');
    for (const p of HOMES) assert.ok(html.includes(`href="${p.path}"`));
    assert.match(html, /<meta name="robots" content="noindex" \/>/);
    assert.doesNotMatch(html.match(/<header[\s\S]*?<\/header>/)[0], /Refill|ayvo-tagline/);
  });
});

it('privacy notice, public version (owner 2026-12-22): full identification, legal bases per purpose, verified facts, no draft label or internal notes', () => {
  for (const l of ['en', 'cz', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'no', 'pt', 'fi']) {
    const prefix = l === 'en' ? '' : `${l}/`;
    const html = readFileSync(join(site, `${prefix}privacy/index.html`), 'utf8').replace(
      /\s+/g,
      ' ',
    );
    const contact = readFileSync(join(site, `${prefix}contact/index.html`), 'utf8').replace(
      /\s+/g,
      ' ',
    );
    for (const page of [html, contact]) {
      assert.match(page, /REvolaris, s\.r\.o\./, l);
      assert.match(page, /Příčná 1892\/4, 110 00 Praha 1/, l);
      assert.match(page, /23261781/, l);
      assert.match(page, /423467/, l);
    }
    assert.equal((html.match(/<div class="ayvo-pp-part">/g) ?? []).length, 9, l);
    assert.match(html, /6\s?\(?1\)?/, l); // GDPR article 6(1) named per purpose
    assert.match(html, /180/, l); // consent choice and _ga cookies
    assert.match(html, /30/, l); // technical copy of an enquiry
    assert.match(html, /24/, l); // in-memory rate limit window
    assert.match(html, /Google Workspace/, l);
    assert.doesNotMatch(html, /name="robots" content="noindex"/, l);
    assert.match(html, /Hetzner Online GmbH/, l);
    assert.match(html, /Helsin|Helsínq/, l); // the production data centre (hel1-dc2)
    assert.match(html, /Data Privacy Framework/, l);
    assert.match(html, /14/, l); // Google Analytics, at most 14 months
    // No internal notes on the public page (owner 2026-12-22).
    assert.doesNotMatch(
      html,
      /legal review|právní kontrol|rechtliche Prüfung|revue juridique|ayvo-tag-onDark/i,
      l,
    );
  }
});

it('every description and og:description in the generated HTML is at most 160 characters (attribute order and line breaks tolerated)', () => {
  const decode = (s) =>
    s
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#([0-9]+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  const long = [];
  let seen = 0;
  for (const f of files(site).filter((x) => x.endsWith('.html'))) {
    const html = readFileSync(f, 'utf8');
    for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) {
      const t = tag.replace(/\s+/g, ' ');
      const name = t.match(/(?:name|property)="([^"]+)"/)?.[1] ?? '';
      const content = t.match(/content="([^"]*)"/)?.[1];
      if (!name.endsWith('description') || content === undefined) continue;
      seen++;
      const n = [...decode(content)].length;
      if (n > 160) long.push(`${f.slice(site.length + 1)} ${name} ${n}`);
    }
  }
  assert.ok(seen > 300, `descriptions checked: ${seen}`);
  assert.deepEqual(long, []);
});

it('the form asks to acknowledge the privacy notice, not for consent (owner 2026-12-22), in 13 languages', () => {
  for (const l of ['en', 'cz', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'no', 'pt', 'fi']) {
    const prefix = l === 'en' ? '' : `${l}/`;
    const html = readFileSync(join(site, `${prefix}contact/index.html`), 'utf8').replace(
      /\s+/g,
      ' ',
    );
    const label = html.match(/<label for="f-privacy"\s*>(.*?)<\/label\s*>/)?.[1] ?? '';
    assert.match(
      label,
      new RegExp(`<a class="ayvo-textlink-dark" href="/${prefix}privacy/"\\s*>[^<]+</a\\s*>`),
      l,
    );
    assert.doesNotMatch(
      label,
      /agree|souhlas|einverstanden|accepte|acepto|acconsent|zgadzam|ga akkoord|samtyck|samtykke|concordo|hyväksyn/i,
      l,
    );
    assert.doesNotMatch(label, /\{link\}/, l);
  }
});

it('homepage AYVO OS block (owner 2026-12-22): a real, labelled portal view per language, the CTA to the interactive preview', () => {
  for (const [code, lang] of [
    ['', 'en'],
    ['cz/', 'cs'],
    ['de/', 'de'],
    ['no/', 'nb'],
    ['fi/', 'fi'],
  ]) {
    const html = readFileSync(join(site, `${code}index.html`), 'utf8').replace(/\s+/g, ' ');
    const block = html.match(/<section id="ayvo-os".*?<\/section>/)?.[0] ?? '';
    assert.match(block, new RegExp(`src="/assets/img/os/ayvo-os-portal-${lang}\\.webp"`), code);
    assert.match(block, /loading="lazy"/, code);
    assert.match(block, new RegExp(`href="/${code}technology/#portal"`), code);
    assert.equal((block.match(/<li>/g) ?? []).length, 4, code);
    assert.ok(existsSync(join(site, `assets/img/os/ayvo-os-portal-${lang}.webp`)), code);
  }
});

it('Hospitality order (owner 2026-12-22): products and the price model early, deliveries after the technology', () => {
  const html = read('hospitality/index.html');
  assert.deepEqual(
    [...html.matchAll(/<section\b[^>]*\sid="([^"]+)"/g)].map((m) => m[1]),
    [
      'top',
      'benefits',
      'collections',
      'includes',
      'how',
      'planning',
      'technology',
      'deliveries',
      'faq',
      'pilot',
      'more',
    ],
  );
});
