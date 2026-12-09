import { expect, test } from '@playwright/test';
import { DICTS, PORTAL_LANGUAGES } from '../src/i18n/index';

/**
 * Every portal language end to end (synthetic stub data): a browser in that language signs in,
 * sees the signed-in pages in it (html lang, navigation, headings) and no Czech-only text leaks
 * into another language.
 */
const email = 'recepce@hotel-e2e.test';
const password = 'Dlouhe portalove heslo 2026';
const CZECH_ONLY = ['Moje hotely', 'Dodávky', 'Smlouvy', 'Odhlásit', 'Přihlášení'];
const LOCALE: Record<string, string> = { nb: 'nb-NO', en: 'en-GB', cs: 'cs-CZ' };

test.describe('all portal languages', () => {
  for (const lang of PORTAL_LANGUAGES) {
    test(`${lang}: sign-in and signed-in pages`, async ({ browser }, info) => {
      test.skip(info.project.name !== 'desktop-1440', 'one viewport is enough for the texts');
      const L = DICTS[lang];
      const context = await browser.newContext({ locale: LOCALE[lang] ?? lang });
      const page = await context.newPage();

      await page.goto('/login');
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { name: L.login.title })).toBeVisible();
      await page.locator('[name=email]').fill(email);
      await page.locator('[name=password]').fill(password);
      await page.getByRole('button', { name: L.login.submit, exact: true }).click();
      await page.locator('[name=code]').fill('123456');
      await page.getByRole('button', { name: L.login.confirm, exact: true }).click();

      await expect(page.getByRole('heading', { name: L.hotels.title })).toBeVisible();
      const nav = page.getByRole('navigation', { name: L.nav.label });
      for (const key of ['hotels', 'deliveries', 'contracts', 'invoices'] as const) {
        await expect(nav.getByRole('link', { name: L.nav[key] })).toBeVisible();
      }
      for (const path of ['/deliveries', '/contracts', '/invoices']) {
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        if (lang !== 'cs') {
          const text = await page.locator('main').innerText();
          for (const czech of CZECH_ONLY) expect(text, `${lang} ${path}`).not.toContain(czech);
        }
      }
      await context.close();
    });
  }
});
