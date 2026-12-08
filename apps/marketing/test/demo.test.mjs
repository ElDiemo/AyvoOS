// The illustrative digital bottle passport demo (/demo/): static checks of its files.
import assert from 'node:assert/strict';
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

describe('/demo/ — illustrative digital bottle passport', () => {
  it('is its own page: English by default, canonical /demo/, not indexed, not in the sitemap', () => {
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.ok(html.includes('<link rel="canonical" href="https://ayvo.co/demo/" />'));
    assert.match(html, /<meta name="robots" content="noindex" \/>/);
    assert.doesNotMatch(readFileSync(join(site, 'sitemap.xml'), 'utf8'), /\/demo\//);
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1);
    assert.match(html, /This bottle has a story\./);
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

  it('the demo marking is visible, and the counter is the synthetic scenario of 3 cycles', () => {
    assert.match(html, /<p class="pp-demo-flag" data-i18n="flag">Illustrative demo data<\/p>/);
    assert.match(html, /<p class="pp-count"[^>]*>3<\/p>/);
    assert.equal(html.match(/class="pp-event pp-event-count"/g).length, 3);
    assert.equal(html.match(/class="pp-step"/g).length, 4);
  });

  it('the page shows its own QR (SVG) with PNG/SVG downloads; the photo is a small local variant', () => {
    assert.match(html, /<img\s[^>]*class="pp-qr-img"[^>]*src="\/demo\/ayvo-demo-qr\.svg"/);
    assert.ok(html.includes('href="/demo/ayvo-demo-qr.png" download'));
    assert.ok(html.includes('href="/demo/ayvo-demo-qr.svg" download'));
    assert.match(html, /alt="QR code that opens https:\/\/ayvo\.co\/demo\/"/);
    assert.match(html, /src="\/demo\/ayvo-demo-bottles\.webp"/);
    assert.ok(statSync(join(site, 'demo', 'ayvo-demo-bottles.webp')).size < 60_000);
    assert.doesNotMatch(html, /ayvo-bottles\.png/);
  });

  it('the history says the 3 cycles and the timeline are an illustrative extension (EN + CZ)', () => {
    const t = dictionary();
    assert.match(t.en.historyScope, /illustrative extension/);
    assert.match(t.en.historyScope, /real public passport shows the bottle's real number/);
    assert.match(t.cs.historyScope, /ilustrativní rozšíření/);
    assert.match(html, /data-i18n="historyScope"/);
  });

  it('no internal identifiers, tokens, people, partners or unbacked claims', () => {
    const text = `${html}\n${js}`;
    assert.doesNotMatch(text, /AYV-[BC]-\d|HT-\d|\/q\/|qr\.ayvo\.co|[A-Za-z0-9_-]{22}(?![\w-])/);
    assert.doesNotMatch(text, /co2|carbon|uhlík|waste saved|ušetř|\d+\s?ml\b|partner/i);
  });

  it('English and Czech have the same keys; every data-i18n key exists', () => {
    const t = dictionary();
    assert.deepEqual(Object.keys(t.cs).sort(), Object.keys(t.en).sort());
    const keys = [...html.matchAll(/data-i18n(?:-alt|-label)?="([^"]+)"/g)].map((m) => m[1]);
    for (const k of keys) assert.ok(k in t.en, k);
    assert.equal(t.en.title, 'This bottle has a story.');
    assert.equal(t.cs.flag, 'Ilustrativní ukázková data');
  });
});
