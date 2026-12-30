import { expect, test } from '@playwright/test';

/**
 * The portal's language: it follows the browser (cs-CZ here, from the config), and the switch
 * keeps an explicit choice in a browser cookie and reloads the same page.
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

  test('the choice is a browser cookie; the server accepts only a known language', async ({
    page,
    context,
  }) => {
    await page.goto('/login');
    const sw = page.getByTestId('language-switch');
    await sw.locator('summary').click();
    await sw.getByRole('button', { name: /Deutsch/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    const cookie = (await context.cookies()).find((c) => c.name === '__Host-ayvo_portal_lang');
    expect(cookie).toMatchObject({ value: 'de', path: '/', secure: true, sameSite: 'Lax' });
    // The choice holds on other pages, and no request but GETs was needed.
    await page.goto('/forgot-password');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    // A forged value is ignored: the browser's language applies (cs-CZ here).
    await context.addCookies([{ ...cookie!, value: 'constructor' }]);
    await page.goto('/login');
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    // There is no language POST route.
    const post = await page.request.post('/language', { form: { lang: 'en' }, maxRedirects: 0 });
    expect(post.status()).toBe(404);
  });
});
