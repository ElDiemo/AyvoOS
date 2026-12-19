import { expect, test, type Page } from '@playwright/test';
const ADMIN_STATE = 'e2e/.auth/admin.json';
import { json, noOverflow } from './dispatch-setup';

/**
 * Zákazníci (owner 2026-12-19, revize-3): the compact filterable list over the same hotel list
 * (no API change). Search regardless of case and diacritics, type (Hotel only), country by name,
 * city by country (the same city in two countries told apart, an invalid city dropped), the
 * serving AYVO site; combinations, an empty result, reset, the return from a detail, keyboard,
 * 320/390 px and a computer. Synthetic hotels with a run tag only.
 */
test.describe.configure({ mode: 'serial' });
test.use({ storageState: ADMIN_STATE });

const tag = Date.now().toString(36).slice(-5).toUpperCase();
const city = `Frankfurt ${tag}`;
const H = {
  a: { name: `Žluťoučký kůň ${tag}`, city: `Přerov ${tag}`, country: 'CZ', site: 'main' },
  b: { name: `Bečva ${tag}`, city: `Olomouc ${tag}`, country: 'CZ', site: 'main' },
  c: { name: `Grand ${tag}`, city, country: 'DE', site: 'other' },
  d: { name: `Odra ${tag}`, city, country: 'PL', site: 'other' },
} as const;
const code: Record<keyof typeof H, string> = { a: '', b: '', c: '', d: '' };
let otherSite = '';
const SHOTS = 'test-results/customers';

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: ADMIN_STATE });
  const sites = await json<{ id: string; code: string; name: string }[]>(
    await admin.request.get('/api/admin/hotels/fulfillment-sites'),
  );
  const me = await json<{ activeSiteId: string | null }>(await admin.request.get('/api/auth/me'));
  const main = sites.find((s) => s.id === me.activeSiteId)!;
  const other = sites.find((s) => s.id !== main.id)!;
  otherSite = other.code;
  for (const key of Object.keys(H) as (keyof typeof H)[]) {
    const x = H[key];
    code[key] = (
      await json<{ code: string }>(
        await admin.request.post('/api/admin/hotels', {
          data: {
            requestId: crypto.randomUUID(),
            name: x.name,
            addressLine1: 'Filtrová 1',
            addressLine2: null,
            postalCode: '750 02',
            city: x.city,
            countryCode: x.country,
            contactName: 'Recepce',
            contactPhone: '+420 581 000 444',
            contactEmail: `recepce-${key}-${tag.toLowerCase()}@filtry.test`,
            fulfillmentSiteId: (x.site === 'main' ? main : other).id,
          },
        }),
      )
    ).code;
  }
  await admin.close();
});

const rows = (page: Page) => page.getByTestId('hotels').locator('li');
const visible = async (page: Page, keys: (keyof typeof H)[]) => {
  for (const k of Object.keys(H) as (keyof typeof H)[])
    await expect(page.getByTestId(`hotel-${code[k]}`)).toHaveCount(keys.includes(k) ? 1 : 0);
};
const f = (page: Page, key: string) => page.getByTestId(`customers-filter-${key}`);

test('search, type, country, city and site combine; empty result and reset', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/hotels');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zákazníci');
  const count = page.getByTestId('customers-count');
  const total = await rows(page).count();
  await expect(count).toHaveText(`Zobrazeno ${total} z ${total}`);
  await expect(page.getByRole('button', { name: 'Zrušit filtry' })).toHaveCount(0);
  // Only type Hotel exists in this step.
  await expect(f(page, 'type').locator('option')).toHaveText(['Všechny typy', 'Hotel']);

  // Any case, no diacritics; by code too.
  await f(page, 'q').fill(`ZLUTOUCKY KUN ${tag}`);
  await visible(page, ['a']);
  await expect(count).toHaveText(`Zobrazeno 1 z ${total}`);
  await f(page, 'q').fill(code.b.toLowerCase());
  await visible(page, ['b']);

  // The same city in two countries is told apart; a country narrows the cities.
  await f(page, 'q').fill(tag);
  await visible(page, ['a', 'b', 'c', 'd']);
  await expect(f(page, 'city').locator('option', { hasText: city })).toHaveText([
    `${city} (Německo)`,
    `${city} (Polsko)`,
  ]);
  await f(page, 'country').selectOption({ label: 'Polsko (PL)' });
  await expect(f(page, 'city').locator('option', { hasText: city })).toHaveText([city]);
  await f(page, 'city').selectOption({ label: city });
  await visible(page, ['d']);
  // Another country drops the city that is not there.
  await f(page, 'country').selectOption({ label: 'Německo (DE)' });
  await expect(f(page, 'city')).toHaveValue('');
  await visible(page, ['c']);

  // The serving AYVO site is its own filter (not the customer's location).
  await f(page, 'country').selectOption('');
  await f(page, 'site').selectOption(otherSite);
  await visible(page, ['c', 'd']);
  await f(page, 'type').selectOption('HOTEL');
  await visible(page, ['c', 'd']);
  await expect(page).toHaveURL(new RegExp(`site=${otherSite}`));
  await page.screenshot({ path: `${SHOTS}/filters-desktop-combined.png`, fullPage: true });

  // Nothing matches: a clear empty state; reset brings everything back.
  await f(page, 'q').fill('neexistující zákazník xyz');
  await expect(page.getByText('Žádný zákazník neodpovídá zvoleným filtrům.')).toBeVisible();
  await expect(count).toHaveText(`Zobrazeno 0 z ${total}`);
  await page.screenshot({ path: `${SHOTS}/filters-desktop-empty.png`, fullPage: true });
  await page.getByRole('button', { name: 'Zrušit filtry' }).click();
  await expect(count).toHaveText(`Zobrazeno ${total} z ${total}`);
  for (const k of ['q', 'type', 'country', 'city', 'site'])
    await expect(f(page, k)).toHaveValue('');
  await expect(page).toHaveURL(/\/hotels$/);
  await expect(page.getByRole('button', { name: 'Zrušit filtry' })).toHaveCount(0);
});

test('the return from a detail keeps the choice (breadcrumb and browser back)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/hotels');
  await f(page, 'q').fill(tag);
  await f(page, 'country').selectOption({ label: 'Česko (CZ)' });
  await visible(page, ['a', 'b']);
  await page.getByTestId(`hotel-${code.a}`).getByTestId('hotel-name').click();
  await expect(page).toHaveURL(new RegExp(`/hotels/${code.a}$`));
  await page.goBack();
  await expect(f(page, 'q')).toHaveValue(tag);
  await visible(page, ['a', 'b']);
  await page.getByTestId(`hotel-${code.b}`).getByTestId('hotel-name').click();
  await page
    .getByRole('navigation', { name: 'Umístění' })
    .getByRole('link', { name: 'Zákazníci' })
    .click();
  await expect(f(page, 'q')).toHaveValue(tag);
  await expect(f(page, 'country')).toHaveValue('CZ');
  await visible(page, ['a', 'b']);
  // Row actions stay as they were.
  await expect(page.getByTestId(`hotel-actions-${code.a}`)).toBeVisible();
  await page.getByRole('button', { name: 'Zrušit filtry' }).click();
});

test('keyboard only: search, selects and reset', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/hotels');
  await f(page, 'q').focus();
  await page.keyboard.type(`odra ${tag.toLowerCase()}`);
  await visible(page, ['d']);
  await page.keyboard.press('Tab'); // type
  await expect(f(page, 'type')).toBeFocused();
  await page.keyboard.press('Tab'); // country
  await expect(f(page, 'country')).toBeFocused();
  await page.keyboard.press('Tab'); // city
  await page.keyboard.press('Tab'); // site
  await expect(f(page, 'site')).toBeFocused();
  await page.keyboard.press('Tab'); // reset
  await expect(page.getByRole('button', { name: 'Zrušit filtry' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(f(page, 'q')).toHaveValue('');
});

for (const width of [320, 390]) {
  test(`phone ${width}px: filters and list without sideways scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/hotels');
    for (const k of ['q', 'type', 'country', 'city', 'site'])
      await expect(f(page, k)).toBeVisible();
    await noOverflow(page);
    await f(page, 'q').fill(tag);
    await f(page, 'site').selectOption(otherSite);
    await visible(page, ['c', 'd']);
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/filters-phone-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Zrušit filtry' }).click();
  });
}
