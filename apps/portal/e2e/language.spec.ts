import { expect, test } from '@playwright/test';

/**
 * The portal's language: it follows the browser (cs-CZ here, from the config), and the switch
 * keeps an explicit choice in a cookie and returns to the same page — without JavaScript too.
 */
test.describe('language', () => {
  test('the switch changes the sign-in page to English and back', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();

    const sw = page.getByTestId('language-switch');
    await sw.locator('summary').click();
    await sw.getByRole('button', { name: /English/ }).click();

    await expect(page).toHaveURL(/\/login$/); // the same page, reloaded
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();

    await sw.locator('summary').click();
    await sw.getByRole('button', { name: /Čeština/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    await expect(page.getByRole('heading', { name: 'Přihlášení' })).toBeVisible();
  });

  test('an English browser gets English without a choice', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'en-GB' });
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await context.close();
  });

  test('the language route refuses an unknown language and a foreign origin', async ({ page }) => {
    await page.goto('/login');
    const bad = await page.request.post('/language', {
      form: { lang: 'xx' },
      headers: { origin: new URL(page.url()).origin },
      maxRedirects: 0,
    });
    expect(bad.status()).toBe(400);
    const foreign = await page.request.post('/language', {
      form: { lang: 'en' },
      headers: { origin: 'https://evil.example' },
      maxRedirects: 0,
    });
    expect(foreign.status()).toBe(403);
  });
});
