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
    title: 'Three journeys. One bottle.',
    co2: 'To be measured in the pilot',
    method: 'How we calculate impact',
    flag: 'Example – illustrative data',
    invite: 'You’re part of this bottle’s reuse journey.',
    status: 'In a hotel',
    hotel: 'Hotel Aurora (example)',
    statusLabel: 'Last confirmed status',
    unavailable: 'Not available yet',
  },
  {
    locale: 'cs-CZ',
    lang: 'cs',
    title: 'Tři oběhy. Pořád stejná lahev.',
    co2: 'Změříme v pilotu',
    method: 'Jak počítáme dopad',
    flag: 'Ukázková data',
    invite: 'I váš pobyt je součástí příběhu téhle lahve.',
    status: 'V hotelu',
    hotel: 'Hotel Aurora (ukázka)',
    statusLabel: 'Poslední potvrzený stav',
    unavailable: 'Zatím nedostupné',
  },
];

for (const width of [1440, 390, 320]) {
  for (const l of LANGS) {
    test.describe(`${l.locale} at ${width}px`, () => {
      test.use({ locale: l.locale });
      test('/demo/: one compact passport screen, marked values, no foreign requests', async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        const { res, foreign, errors } = await open(page);
        expect(res.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', l.lang);
        await expect(page.locator('h1')).toHaveText(l.title);
        await expect(page.getByTestId('demo-flag')).toHaveText(l.flag);
        await expect(page.getByTestId('reuse-cycles')).toHaveText('3');
        await expect(page.locator('.pp-invite-lead')).toHaveText(l.invite);
        await expect(page.locator('.pp-invite-text')).toBeVisible();
        await expect(page.getByTestId('fact-status').locator('dt')).toHaveText(l.statusLabel);
        // The same rows as a real passport, with an example status and a fictitious hotel.
        await expect(page.getByTestId('fact-status').locator('dd')).toHaveText(l.status);
        await expect(page.getByTestId('fact-co2e').locator('.pp-sub')).toBeVisible();
        await expect(page.getByTestId('fact-place').locator('dd')).toHaveText(l.hotel);
        await expect(page.getByTestId('product-name')).toHaveText('AYVO® Hair & Body Wash');
        await expect(page.getByTestId('bottle-volume')).toHaveText('330 ml');
        // The approved design: the whole passport in a thin gold line on cream, a gold band.
        const style = (sel, prop) => page.$eval(sel, (e, p) => getComputedStyle(e)[p], prop);
        expect(await style('.pp-passport', 'borderTopColor')).toBe('rgb(220, 203, 176)');
        expect(await style('.pp-passport', 'backgroundColor')).toBe('rgb(252, 249, 244)');
        expect(await style('.pp-band', 'backgroundColor')).toBe('rgb(205, 182, 142)');
        await expect(page.getByTestId('fact-co2e').locator('.pp-value')).toHaveText(l.co2);
        // "How we calculate impact": closed at first, opens in place with both sources.
        const method = page.getByTestId('impact-method');
        await expect(method.locator('summary')).toHaveText(l.method);
        await expect(method.getByRole('link').first()).toBeHidden();
        await expect(page.getByTestId('bottle-code')).toHaveText('AYV-B-DEMO');
        // No invented values or chips: the only demo marks are the label and the code.
        await expect(page.locator('.pp-demo-chip, .pp-tagline')).toHaveCount(0);
        await expect(page.getByTestId('demo-flag')).toBeVisible();
        await expect
          .poll(() =>
            page.$eval('[data-testid="bottle-visual"]', (i) => i.complete && i.naturalWidth > 0),
          )
          .toBe(true);
        // One compact screen: on a phone the whole passport fits a 390 × 900 viewport.
        // Compact on a phone: the count is in the first 390 × 900 view, under the invitation.
        if (width === 390) {
          const bottom = await page.$eval('[data-testid="reuse-cycles"]', (e) =>
            Math.round(e.getBoundingClientRect().bottom),
          );
          expect(bottom).toBeLessThanOrEqual(900);
        }
        // Colours of the real passport (and dark text on the demo gold).
        const colour = (sel) => page.$eval(sel, (e) => getComputedStyle(e).color);
        expect(await colour('.pp-product')).toBe('rgb(125, 95, 48)');
        expect(await colour('.pp-band')).toBe('rgb(17, 17, 17)');
        expect(await page.$eval('.pp-card', (e) => getComputedStyle(e).backgroundColor)).toBe(
          'rgb(245, 239, 230)',
        );
        // The photo and the method link are never cut off.
        const photoBox = await page.getByTestId('bottle-visual').boundingBox();
        expect(photoBox.x).toBeGreaterThanOrEqual(0);
        expect(photoBox.x + photoBox.width).toBeLessThanOrEqual(width);
        await expect(page.getByTestId('impact-method').locator('summary')).toBeVisible();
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
        await method.locator('summary').click();
        await expect(method.getByRole('link')).toHaveCount(2);
        await expect(method.getByRole('link').first()).toBeVisible();
        if (width === 390)
          await page.screenshot({
            path: resolve(SHOTS, `demo-${l.lang}-${width}-method.png`),
            fullPage: true,
          });
      });
    });
  }
}

test('the demo QR files are served separately (not on the screen)', async ({ page }) => {
  for (const href of ['/demo/ayvo-demo-qr.png', '/demo/ayvo-demo-qr.svg'])
    expect((await page.request.get(href)).status(), href).toBe(200);
});

test.describe('German from the browser', () => {
  test.use({ locale: 'de-DE' });
  test('a supported browser language is chosen: German', async ({ page }) => {
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.locator('h1')).toHaveText('3 Reisen. Eine Flasche.');
    await expect(page.getByTestId('fact-place').locator('dd')).toHaveText(
      'Hotel Aurora (Beispiel)',
    );
  });
});

test.describe('language fallback and select', () => {
  test.use({ locale: 'hu-HU' });
  test('an unsupported language falls back to English; the select changes it in place, nothing stored', async ({
    page,
  }) => {
    const { res } = await open(page);
    expect(res.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toHaveText('Three journeys. One bottle.');
    const select = page.getByTestId('language-switch');
    await expect(select.locator('option')).toHaveCount(13);
    await select.selectOption('cs');
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await expect(page.locator('h1')).toHaveText('Tři oběhy. Pořád stejná lahev.');
    for (const [lang, title] of [
      ['fr', '3 voyages. Une bouteille.'],
      ['pl', '3 podróże. Wciąż ta sama butelka.'],
      ['nb', '3 reiser. Én flaske.'],
      ['fi', '3 matkaa. Yksi pullo.'],
    ]) {
      await select.selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('h1')).toHaveText(title);
    }
    expect(page.url()).toMatch(/\/demo\/$/); // no redirect, no query string
    expect(await page.context().cookies()).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    await select.selectOption('en');
    await expect(page.locator('h1')).toHaveText('Three journeys. One bottle.');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false, locale: 'cs-CZ' });
  test('the page is complete in English, with the demo marking', async ({ page }) => {
    const res = await page.goto('/demo/');
    expect(res.status()).toBe(200);
    await expect(page.locator('h1')).toHaveText('Three journeys. One bottle.');
    await expect(page.getByTestId('demo-flag')).toHaveText('Example – illustrative data');
    await expect(page.getByTestId('fact-place').locator('dd')).toHaveText('Hotel Aurora (example)');
    await expect(page.getByTestId('reuse-cycles')).toHaveText('3');
  });
});

test('/demo without the slash leads to /demo/; the other pages are unchanged', async ({ page }) => {
  const res = await page.goto('/demo');
  expect(res.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe('/demo/');
  for (const p of ['/', '/cz/', '/de/']) expect((await page.request.get(p)).status()).toBe(200);
});
