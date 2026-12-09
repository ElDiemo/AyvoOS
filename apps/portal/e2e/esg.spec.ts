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
    await control(page, { invoicesOnly: false, esg: 'ok' });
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

  test('desktop: one summary with the reused-bottle result, the hotel table, methodology by keyboard; marked synthetic', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile-390', 'desktop layout');
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page);
    await page.goto('/esg');
    await expect(page.getByTestId('esg-synthetic')).toHaveText('DEMO · Syntetická data');
    // One grant: no picker; a one-hotel grant shows the hotel's name above the filter.
    await expect(page.getByTestId('esg-grant')).toBeVisible();
    await expect(page.locator('select[name=grant]')).toHaveCount(0);
    const reused = page.getByTestId('esg-reused');
    await expect(reused).toContainText('Dodání v opakovaně použitých lahvích');
    await expect(reused).toContainText('2');
    await expect(reused).toContainText('z celkem 4 dodaných lahví');
    await expect(page.getByTestId('esg-reused-litres')).toContainText('0,66 l');
    // One summary block: exactly one "reused" result and four supporting figures.
    await expect(page.getByTestId('esg-reused')).toHaveCount(1);
    await expect(page.getByTestId('esg-hotel-table')).toBeVisible();
    await expect(page.getByTestId('esg-hotel-rows')).toBeHidden();
    await expect(page.getByTestId('esg-hotel-table').locator('thead th')).toHaveText([
      'Hotel',
      'Lahve / bedny',
      'Opakovaně použité',
      'Doložený objem',
      'Oběhy',
      'Vráceno dosud',
    ]);
    // No CO2e figure, no export, no trend — only the methodology says what is not available.
    await expect(page.locator('main')).not.toContainText(/kg|CO₂e\s*\d/);
    await expect(page.getByRole('button', { name: /export/i })).toHaveCount(0);
    // The methodology opens by keyboard.
    const method = page.getByTestId('esg-methodology');
    await expect(method).not.toHaveAttribute('open', '');
    await method.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(method).toHaveAttribute('open', '');
    await expect(page.getByTestId('esg-not-shown')).toContainText('CO₂e');
    await expect(page.getByTestId('esg-coverage')).toContainText('Lahve s prvním plněním: 2');
  });

  test('phones: compact hotel rows that expand by keyboard; no horizontal scroll at 320 / 390', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile-390', 'phone widths only');
    await signIn(page);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/esg');
      // Opened directly: the active ESG entry is visible in the menu.
      await expect(page.locator('header nav a[aria-current="page"]')).toBeInViewport();
      await expect(page.getByTestId('esg-hotel-table')).toBeHidden();
      const row = page.getByTestId('esg-hotel-row').first();
      await expect(row.locator('summary')).toContainText('4 lahve · z toho 2 opakovaně');
      await row.locator('summary').focus();
      await page.keyboard.press('Enter');
      await expect(row).toHaveAttribute('open', '');
      await expect(row).toContainText('Doložený objem');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
  });

  test('no documented fill: "not available", never 0; the read model down: a refusal, no figures', async ({
    page,
  }) => {
    await signIn(page);
    await control(page, { esg: 'undocumented' });
    await page.goto('/esg');
    await expect(page.getByTestId('esg-reused')).toContainText('Nedostupné');
    await expect(page.getByTestId('esg-reused')).toContainText('chybí doložené plnění');
    await expect(page.getByTestId('esg-litres')).toContainText('Nedostupné');
    await control(page, { esg: 'down' });
    await page.goto('/esg');
    await expect(page.getByTestId('esg-problem')).toHaveText(
      'ESG přehled se teď nepodařilo načíst.',
    );
    await expect(page.getByTestId('esg-total')).toHaveCount(0);
  });

  test('English: the same tab, translated', async ({ page }) => {
    await signIn(page);
    await page.evaluate(
      () => (document.cookie = '__Host-ayvo_portal_lang=en; Path=/; Secure; SameSite=Lax'),
    );
    await page.goto('/esg');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ESG overview');
    await expect(page.getByTestId('esg-reused')).toContainText('Deliveries in reused bottles');
    await expect(page.getByTestId('esg-synthetic')).toHaveText('DEMO · Synthetic data');
  });
});
