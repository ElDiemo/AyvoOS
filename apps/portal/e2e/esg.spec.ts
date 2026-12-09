import { expect, test, type Page } from '@playwright/test';
import { PORTAL_LANGUAGES } from '../src/i18n/index';

/**
 * The ESG section in the browser against the core stub (the read model's rules are tested against
 * the real core in the API suite): it exists only for an account with operations today — in the
 * menu and as a page — and an invoice-only account is refused; opened directly, its menu entry is
 * whole on a phone (320 / 390 px) in every language.
 */
const STUB = 'http://127.0.0.1:4301';
const control = (page: Page, body: Record<string, unknown>) =>
  page.request.post(`${STUB}/__control`, { data: body });

async function signIn(page: Page) {
  await page.goto('/login');
  await page.locator('[name=email]').fill('recepce@hotel-e2e.test');
  await page.locator('[name=password]').fill('Dlouhe portalove heslo 2026');
  await page.getByRole('button', { name: 'Pokračovat' }).click();
  await page.locator('[name=code]').fill('123456');
  await page.getByRole('button', { name: 'Přihlásit' }).click();
  await expect(page.getByRole('heading', { name: 'Moje hotely' })).toBeVisible();
}

test.describe('hotel portal: ESG', () => {
  test.afterEach(async ({ page }) => {
    await control(page, { invoicesOnly: false });
  });

  test('an account with operations: ESG in the menu; opened directly, its entry is whole at 320 / 390 px in every language', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile-390', 'phone widths only');
    await signIn(page);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      for (const lang of PORTAL_LANGUAGES) {
        await page.evaluate(
          (l) => (document.cookie = `__Host-ayvo_portal_lang=${l}; Path=/; Secure; SameSite=Lax`),
          lang,
        );
        await page.goto('/esg');
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        const nav = page.locator('header nav');
        const active = nav.locator('a[aria-current="page"]');
        await expect(active).toHaveText('ESG');
        // Every menu entry — the current one too — lies fully inside the screen.
        for (const link of await nav.getByRole('link').all()) {
          const box = (await link.boundingBox())!;
          expect(box.x, `${lang} @${width}`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${lang} @${width}`).toBeLessThanOrEqual(width);
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
        ).toBeLessThanOrEqual(0);
        await expect(page.getByTestId('esg-total')).toBeVisible();
      }
    }
  });

  test('an invoice-only account: no ESG in the menu, and the page refuses (no grant picker, no figures)', async ({
    page,
  }) => {
    await control(page, { invoicesOnly: true });
    await signIn(page); // "Moje hotely" then says the account has no hotel yet
    await page.goto('/invoices');
    const nav = page.getByRole('navigation', { name: 'Hlavní navigace' });
    await expect(nav.getByRole('link')).toHaveText([
      'Moje hotely',
      'Dodávky',
      'Smlouvy',
      'Faktury',
    ]);
    await page.goto('/esg');
    await expect(page.getByTestId('esg-no-operations')).toBeVisible();
    await expect(page.getByTestId('esg-filter')).toHaveCount(0);
    await expect(page.getByTestId('esg-total')).toHaveCount(0);
  });
});
