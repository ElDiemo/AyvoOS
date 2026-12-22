// The Technology page and the 2026-12-22 content (owner): the passport is the real /demo/ in the
// page's language, the QR codes exist per language, the portal demo speaks with the portal's own
// texts (portal_texts.json is re-rendered from apps/portal and must match), each portal view names
// its status, the old portal screenshot is gone, the Hospitality FAQ exists in every language and the
// visualisations carry the right labels (concept / planned) – exchange stays a working visual.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { DEMO, all, overview } from '../i18n/portal_texts.mjs';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'site');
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
const flat = (s) => s.replace(/\s+/g, ' ');
const page = (prefix, slug) => flat(readFileSync(join(site, prefix, slug, 'index.html'), 'utf8'));
const portal = JSON.parse(readFileSync(join(root, 'i18n', 'portal_texts.json'), 'utf8'));

describe('Technology: passport, portal demo, reporting', () => {
  it('portal_texts.json is exactly what the portal texts render today (no drift)', async () => {
    assert.deepEqual(portal, JSON.parse(await all()));
  });

  for (const [prefix, lang] of LANGS) {
    it(`/${prefix}technology/: the live demo in the phone, its QR, the portal views with status`, () => {
      const html = page(prefix, 'technology');
      assert.match(
        html,
        new RegExp(`<iframe src="/demo/\\?lang=${lang}" title="[^"]+" loading="lazy"`),
      );
      assert.ok(existsSync(join(site, 'assets', 'img', 'qr', `ayvo-demo-${lang}.svg`)));
      assert.match(html, new RegExp(`src="/assets/img/qr/ayvo-demo-${lang}\\.svg"`));
      const svg = readFileSync(join(site, 'assets', 'img', 'qr', `ayvo-demo-${lang}.svg`), 'utf8');
      assert.match(svg, /^<svg width="200" height="200" /);
      for (const v of ['hotels', 'deliveries', 'invoices']) {
        assert.ok(html.includes(`id="pd-${v}"`), v);
        assert.ok(html.includes(portal[lang].nav[v]), `${v} label from the portal`);
      }
      assert.match(html, /ayvo-pd-status-live[\s\S]*ayvo-pd-status-prep[\s\S]*ayvo-pd-status-dev/);
      assert.doesNotMatch(html, /id="pd-esg"/, 'ESG is shown once, in the reporting section');
      assert.match(html, /<details class="ayvo-tr-more">/, 'methodology behind a disclosure');
      for (const r of portal[lang].esg.reasons)
        assert.ok(html.includes(r.replace(/'/g, '&#x27;')) || html.includes(r), r);
      assert.doesNotMatch(html, /ayvo-portal-deliveries/);
    });

    it(`/${prefix}hospitality/: FAQ for purchasing, housekeeping and management`, () => {
      const html = page(prefix, 'hospitality');
      assert.match(html, /<section id="faq"/);
      assert.equal((html.match(/<details class="ayvo-faq">/g) ?? []).length, 11);
      assert.match(html, new RegExp(`href="/demo/\\?lang=${lang}"`));
    });
  }

  it('demo data: one source – the overview matches the deliveries detail in every language', () => {
    // Derived from the one order list: next = the first order not yet with the carrier.
    for (const h of overview()) {
      assert.ok(h.next && h.last, h.name);
      assert.ok(['PREPARED', 'PLANNED'].includes(h.next.state));
    }
    for (const [, lang] of LANGS) {
      const p = portal[lang];
      const aurora = p.overview.hotels[0];
      const row = p.deliveries.rows.find((r) => r.when.includes(aurora.next));
      assert.ok(row, `${lang}: the overview's next dispatch is an order in the detail`);
      assert.equal(row.qty, aurora.qty, `${lang}: same crates and bottles in overview and detail`);
      const lastDate = aurora.last.replace(/^.*?(\d)/, '$1');
      assert.ok(
        p.deliveries.past[0].when.includes(lastDate.slice(0, 2).trim()),
        `${lang}: last delivery`,
      );
    }
    assert.equal(DEMO.orders.filter((o) => o.hotel === 0 && o.state !== 'DELIVERED').length, 3);
  });

  it('homepage collections: room for product photos, never an empty placeholder', () => {
    for (const [prefix] of LANGS) {
      const html = page(prefix, '');
      const colls = html.match(/<ul class="ayvo-colls">[\s\S]*?<\/ul>/)[0];
      for (const n of ['essential', 'premium', 'signature']) {
        const file = join(site, 'assets', 'img', 'v', `ayvo-collection-${n}.webp`);
        assert.equal(colls.includes(`ayvo-collection-${n}`), existsSync(file), n);
      }
      assert.doesNotMatch(colls, /placeholder|ayvo-coll-photo"><\/figure>/);
    }
  });

  it('visualisations: processing is a concept, translucent planned, exchange a working visual', () => {
    const v = JSON.parse(readFileSync(join(root, 'i18n', 'visuals.json'), 'utf8')).images;
    const by = Object.fromEntries(v.map((x) => [x.id, x]));
    assert.equal(by.processing.label_key, 'vis_label_concept');
    assert.equal(by.translucent.label_key, 'vis_label_planned');
    assert.equal(by.exchange.status, 'working');
    assert.equal(by['qr-macro'].status, 'decorative');
    const home = page('', '');
    assert.doesNotMatch(home, /ayvo-qr-macro/, 'the decorative QR is not placed');
  });
});
