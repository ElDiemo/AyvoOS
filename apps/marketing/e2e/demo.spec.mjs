// The illustrative digital bottle passport demo (/demo/) in a real browser, served by the real
// image: 1440 / 390 / 320 px in English and Czech, the language from the browser's preference
// (Czech → Czech, anything else → English) and the manual switch, no login, no foreign request,
// no CSP or console error, the demo marking and the 3 synthetic cycles. Screenshots for review.
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const SHOTS = resolve(import.meta.dirname, '../../../docs/screenshots/marketing-demo');
const run = JSON.parse(process.env.AYVO_MARKETING_E2E_RUN);
const SELF = `127.0.0.1:${run.port}`;

async function open(page) {
  const foreign = [];
  const errors = [];
  page.on('request', (r) => {
    if (new URL(r.url()).host !== SELF) foreign.push(r.url());
  });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const res = await page.goto('/demo/', { waitUntil: 'networkidle' });
  return { res, foreign, errors };
}

const LANGS = [
  {
    locale: 'en-GB',
    lang: 'en',
    title: 'This bottle has a story.',
    flag: 'Illustrative demo data',
  },
  {
    locale: 'cs-CZ',
    lang: 'cs',
    title: 'Tahle lahev má svůj příběh.',
    flag: 'Ilustrativní ukázková data',
  },
];

for (const width of [1440, 390, 320]) {
  for (const l of LANGS) {
    test.describe(`${l.locale} at ${width}px`, () => {
      test.use({ locale: l.locale });
      test('/demo/: chosen language, demo marking, 3 cycles, photo, no foreign requests', async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        const { res, foreign, errors } = await open(page);
        expect(res.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', l.lang);
        await expect(page.locator('h1')).toHaveText(l.title);
        await expect(page.locator('.pp-demo-flag')).toHaveText(l.flag);
        await expect(page.locator('.pp-demo-flag')).toBeVisible();
        await expect(page.locator('.pp-count')).toHaveText('3');
        await expect(page.locator('.pp-event-count')).toHaveCount(3);
        await expect(page.locator('.pp-step')).toHaveCount(4);
        await expect
          .poll(() => page.$eval('.pp-photo-img', (i) => i.complete && i.naturalWidth > 0))
          .toBe(true);
        // The demo's own QR is on the page, loaded, with both downloads.
        await expect
          .poll(() => page.$eval('.pp-qr-img', (i) => i.complete && i.naturalWidth > 0))
          .toBe(true);
        for (const href of ['/demo/ayvo-demo-qr.png', '/demo/ayvo-demo-qr.svg'])
          expect((await page.request.get(href)).status(), href).toBe(200);
        await expect(page.locator('[data-i18n="historyScope"]')).toBeVisible();
        // Contrast: dark text on the gold flag, darker gold for small text on white.
        expect(await page.$eval('.pp-demo-flag', (e) => getComputedStyle(e).color)).toBe(
          'rgb(17, 17, 17)',
        );
        expect(await page.$eval('.pp-kicker', (e) => getComputedStyle(e).color)).toBe(
          'rgb(122, 92, 46)',
        );
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        expect(foreign).toEqual([]);
        expect(errors).toEqual([]);
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({
          path: resolve(SHOTS, `demo-${l.lang}-${width}.png`),
          fullPage: true,
        });
      });
    });
  }
}

test.describe('language fallback and switch', () => {
  test.use({ locale: 'de-DE' });
  test('another language falls back to English; the switch changes it in place, nothing stored', async ({
    page,
  }) => {
    const { res } = await open(page);
    expect(res.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toHaveText('This bottle has a story.');
    await page.getByRole('button', { name: 'CZ' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await expect(page.locator('h1')).toHaveText('Tahle lahev má svůj příběh.');
    await expect(page.getByRole('button', { name: 'CZ' })).toHaveAttribute('aria-pressed', 'true');
    expect(page.url()).toMatch(/\/demo\/$/); // no redirect, no query string
    expect(await page.context().cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    await page.getByRole('button', { name: 'EN' }).click();
    await expect(page.locator('h1')).toHaveText('This bottle has a story.');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false, locale: 'cs-CZ' });
  test('the page is complete in English, with the demo marking', async ({ page }) => {
    const res = await page.goto('/demo/');
    expect(res.status()).toBe(200);
    await expect(page.locator('h1')).toHaveText('This bottle has a story.');
    await expect(page.locator('.pp-demo-flag')).toHaveText('Illustrative demo data');
  });
});

test('/demo without the slash leads to /demo/; the other pages are unchanged', async ({ page }) => {
  const res = await page.goto('/demo');
  expect(res.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/demo/');
  for (const p of ['/', '/cz/', '/de/']) expect((await page.request.get(p)).status()).toBe(200);
});
