// The Technology page and the 2026-12-22 content (owner): the passport is the real /demo/ in the
// page's language, the QR codes exist per language, the portal demo speaks with the portal's own
// texts (portal_texts.json is re-rendered from apps/portal and must match), each portal view names
// its status, the old portal screenshot is gone, the Hospitality FAQ exists in every language and the
// visualisations carry the right labels (concept / planned) – exchange stays a working visual.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { all } from '../i18n/portal_texts.mjs';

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
      for (const v of ['hotels', 'deliveries', 'invoices', 'esg']) {
        assert.ok(html.includes(`id="pd-${v}"`), v);
        assert.ok(html.includes(portal[lang].nav[v]), `${v} label from the portal`);
      }
      assert.match(html, /ayvo-pd-status-live[\s\S]*ayvo-pd-status-prep[\s\S]*ayvo-pd-status-dev/);
      assert.ok(html.includes(portal[lang].demo), 'marked as synthetic demo data');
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
