// The Technology page and the 2026-12-22 content (owner): the passport is the real /demo/ in the
// page's language, the QR codes exist per language, the portal demo speaks with the portal's own
// texts (portal_texts.json is re-rendered from apps/portal and must match), each portal view names
// its status, the old portal screenshot is gone, the Hospitality FAQ exists in every language and the
// visualisations carry the right labels (concept / planned) – exchange stays a working visual.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { INPUTS, bottleModel, hotelModel } from '../i18n/esg_demo_model.mjs';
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
    it(`/${prefix}technology/: the live demo in the phone, its QR, the full portal preview`, () => {
      const html = page(prefix, 'technology');
      assert.match(
        html,
        new RegExp(`<iframe src="/demo/\\?lang=${lang}" title="[^"]+" loading="lazy"`),
      );
      assert.ok(existsSync(join(site, 'assets', 'img', 'qr', `ayvo-demo-${lang}.svg`)));
      assert.match(html, new RegExp(`src="/assets/img/qr/ayvo-demo-${lang}\\.svg"`));
      const svg = readFileSync(join(site, 'assets', 'img', 'qr', `ayvo-demo-${lang}.svg`), 'utf8');
      assert.match(svg, /^<svg width="200" height="200" /);
      for (const v of ['hotels', 'deliveries', 'supply', 'circ', 'esg', 'report'])
        assert.ok(html.includes(`id="pd-${v}"`), v);
      for (const v of ['hotels', 'deliveries'])
        assert.ok(html.includes(portal[lang].nav[v]), `${v} label from the portal`);
      // One discreet label for the whole preview; no development states anywhere in it.
      const preview = html.match(/<section id="portal"[\s\S]*?<\/section>/)[0];
      assert.equal(preview.match(/class="ayvo-pd-demo"/g).length, 1);
      assert.doesNotMatch(html, /ayvo-pd-status|In development|Coming soon|Working version/);
      // The chart: 12 months, a tooltip per month, the same numbers as a table; the export exists.
      assert.equal((preview.match(/class="ayvo-ch-hit">\s*<title>/g) ?? []).length, 12);
      assert.equal((preview.match(/<tr>\s*<th scope="row">/g) ?? []).length, 12);
      assert.match(
        preview,
        new RegExp(`href="/assets/demo/ayvo-esg-report-${lang}\\.csv" download`),
      );
      const csv = readFileSync(join(site, 'assets', 'demo', `ayvo-esg-report-${lang}.csv`), 'utf8');
      assert.equal(csv.trim().split('\r\n').length, 3 + 12);
      for (const k of Object.values(portal[lang].preview.kpi))
        assert.ok(preview.includes(String(k).replace(/\s+/g, ' ')), `figure ${k} shown`);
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
    assert.equal(DEMO.orders.filter((o) => o.hotel === 0 && o.state !== 'DELIVERED').length, 2);
    // Demo Hotel Aurora follows its supply plan: its orders fall on the plan days with the plan's crates,
    // and the plan's crates per month are the model's latest months (one source for every tab).
    const perDelivery = INPUTS.plan.rules.reduce((s, [, c]) => s + c, 0);
    for (const o of DEMO.orders.filter((x) => x.hotel === 0)) {
      assert.ok(INPUTS.plan.days.includes(Number(o.at.slice(8))), o.order);
      assert.equal(o.crates, perDelivery, o.order);
    }
    for (const iso of DEMO.plan) assert.ok(INPUTS.plan.days.includes(Number(iso.slice(8))), iso);
    const perMonth = perDelivery * INPUTS.plan.days.length;
    assert.equal(INPUTS.delivered.at(-1) / 40, perMonth);
    assert.equal(INPUTS.delivered.at(-2) / 40, perMonth);
  });

  it('the illustrative model is mathematically consistent (months → year, CSV, passport)', () => {
    const H = hotelModel();
    const sum = (k) => H.months.reduce((s, m) => s + m[k], 0);
    assert.equal(
      H.totals.delivered,
      INPUTS.delivered.reduce((s, x) => s + x, 0),
    );
    assert.ok(Math.abs(H.totals.ayvoKg - sum('ayvo')) < 1e-9);
    assert.ok(Math.abs(H.totals.differenceKg - (H.totals.referenceKg - H.totals.ayvoKg)) < 1e-9);
    assert.ok(
      Math.abs(H.totals.differencePct - (H.totals.differenceKg / H.totals.referenceKg) * 100) <
        1e-9,
    );
    for (const m of H.months) {
      assert.equal(m.reused + m.fresh, m.delivered, 'every delivered bottle is new or reused');
      assert.ok(m.reused <= m.delivered);
    }
    // Reuse never exceeds what came back (minus retired), cumulatively.
    let back = 0;
    let used = 0;
    for (const m of H.months) {
      back += m.returned - m.retired;
      used += m.reused;
      assert.ok(used <= back);
    }
    assert.equal(H.months[0].reused, 0, 'the first month has no returned bottles to reuse');
    assert.ok(H.months[0].ayvo > H.months[0].reference, 'a negative first month is shown as it is');
    // The CSV carries the same monthly numbers as the chart.
    const csv = readFileSync(join(site, 'assets', 'demo', 'ayvo-esg-report-en.csv'), 'utf8');
    const rows = csv
      .trim()
      .split('\r\n')
      .slice(3)
      .map((r) => r.split(',').map((c) => c.replace(/"/g, '')));
    rows.forEach((r, i) => {
      assert.equal(Number(r[1]), H.months[i].delivered);
      assert.equal(Number(r[5]), Math.round(H.months[i].reference * 10) / 10);
      assert.equal(Number(r[6]), Math.round(H.months[i].ayvo * 10) / 10);
    });
    // The passport's model bottle: production once, then per cycle; break-even after 2 cycles.
    const B = bottleModel();
    assert.ok(Math.abs(B.ayvoKg - (H.production + B.cycles * H.perCycle)) < 1e-9);
    assert.equal(B.breakEvenCycles, 2);
    assert.ok(H.production + 1 * H.perCycle > 1 * H.perCycleRef, 'not yet after 1 cycle');
    assert.ok(H.production + 2 * H.perCycle < 2 * H.perCycleRef, 'reached after 2 cycles');
  });

  it('the /demo/ passport shows the same model bottle as the model (cycles, CO₂e, plastic, packs)', () => {
    const js = readFileSync(join(site, 'demo', 'demo.js'), 'utf8');
    const m = js
      .match(/const MODEL = (\{[^}]+\});/)[1]
      .replace(/(\w+):/g, '"$1":')
      .replace(/,\s*}/, '}');
    const model = JSON.parse(m);
    const B = bottleModel();
    assert.deepEqual(model, {
      cycles: B.cycles,
      co2SavedKg: B.differenceKg,
      co2SavedPct: B.differencePct,
      plasticSavedG: B.plasticSavedG,
      packs: B.packs,
    });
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
