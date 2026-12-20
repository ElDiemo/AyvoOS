import { expect, test, type Page } from '@playwright/test';
import { json, noOverflow } from './dispatch-setup';
import { signIn } from './sales-setup';

const ADMIN_STATE = 'e2e/.auth/admin.json';

/**
 * Zákazníci beside hotels (ADR 0053) in the browser. Covered:
 * - the entrusted administrator creates a type, and the new empty type can be chosen in Přidat
 *   zařízení;
 * - the first facility gets its own FC code;
 * - the common list filters by type and code;
 * - separate permissions: a facility reader never sees hotels, their numbers or the Hotel type,
 *   and a hotel reader never sees facilities;
 * - a deactivated type stays in history, marked, and is no longer offered;
 * - phones at 390 and 320 px.
 * Synthetic data with a run tag only.
 */
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TYPE = `Škola ${tag}`;
const TYPE_NO_UNIT = `Kancelář ${tag}`;
const TYPE_LONG = `Domov pro seniory se zvláštním režimem ${tag}`;
const HOTEL = `Hotel Souběh ${tag}`;
const FACILITY = `ZŠ Zákaznická ${tag}`;
const SHOTS = 'test-results/customers-facilities';
const U = {
  facilities: { email: `e2e-zar-cteni-${tag}@ayvo.test`.toLowerCase(), name: 'Zora Zařízení' },
  hotels: { email: `e2e-zar-hotely-${tag}@ayvo.test`.toLowerCase(), name: 'Hugo Hotely' },
  manage: { email: `e2e-zar-zaklada-${tag}@ayvo.test`.toLowerCase(), name: 'Zdena Zakládá' },
  mixed: { email: `e2e-zar-smisene-${tag}@ayvo.test`.toLowerCase(), name: 'Marek Smíšený' },
} as const;
const PERMS: Record<keyof typeof U, string[]> = {
  facilities: ['facilities:read'],
  hotels: ['hotels:read'],
  // Creating without reading: no page opens, nothing is added (types_manage is ADMIN only).
  manage: ['facilities:manage'],
  // Reads facilities and may manage hotels without reading them: no Nový hotel offered.
  mixed: ['facilities:read', 'hotels:manage'],
};
let facilityCode = '';
let hotelCode = '';

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Hlavní navigace' });
const strip = (page: Page) => page.getByRole('navigation', { name: 'Zákazníci' });
const f = (page: Page, key: string) => page.getByTestId(`customers-filter-${key}`);
const rows = (page: Page) => page.getByTestId('hotels').locator('li');
/**
 * Every filter shows its chosen option in full: the text (measured in the select's own font)
 * fits inside the select between its paddings (the right one holds the arrow).
 */
async function filtersUnclipped(page: Page) {
  // Polled: the layout follows the chosen option after React re-renders.
  await expect
    .poll(() =>
      page.getByRole('search').evaluate((root) => {
        const ctx = document.createElement('canvas').getContext('2d')!;
        return [...root.querySelectorAll('select')]
          .map((el) => {
            const sel = el as HTMLSelectElement;
            const cs = getComputedStyle(sel);
            ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            const text = sel.selectedOptions[0]?.text ?? '';
            const room =
              sel.getBoundingClientRect().width -
              parseFloat(cs.paddingLeft) -
              parseFloat(cs.paddingRight) -
              parseFloat(cs.borderLeftWidth) -
              parseFloat(cs.borderRightWidth) +
              1;
            return ctx.measureText(text).width > room ? text : null;
          })
          .filter(Boolean);
      }),
    )
    .toEqual([]);
}

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: ADMIN_STATE });
  const me = await json<{ activeSiteId: string }>(await admin.request.get('/api/auth/me'));
  hotelCode = (
    await json<{ code: string }>(
      await admin.request.post('/api/admin/hotels', {
        data: {
          requestId: crypto.randomUUID(),
          name: HOTEL,
          addressLine1: 'Hotelová 1',
          addressLine2: null,
          postalCode: '750 02',
          city: 'Přerov',
          countryCode: 'CZ',
          contactName: 'Recepce',
          contactPhone: '+420 581 000 555',
          contactEmail: `recepce-${tag.toLowerCase()}@zarizeni.test`,
          fulfillmentSiteId: me.activeSiteId,
        },
      }),
    )
  ).code;
  // A second active type without a default unit (the form's unit follows the type).
  for (const name of [TYPE_NO_UNIT, TYPE_LONG])
    await json(
      await admin.request.post('/api/admin/facility-types', {
        data: { requestId: crypto.randomUUID(), name, defaultCapacityUnit: null },
      }),
    );
  for (const key of Object.keys(U) as (keyof typeof U)[]) {
    const role = `E2E_ZAR_${key.toUpperCase()}_${tag}`;
    await json(
      await admin.request.post('/api/admin/identity/roles', {
        data: {
          code: role,
          name: `Zařízení ${key} ${tag}`,
          description: 'Zákazníci facilities (E2E)',
          permissions: PERMS[key],
          copiedFrom: null,
          reason: 'zařízení (E2E)',
        },
      }),
    );
    await json(
      await admin.request.post('/api/admin/identity/users', {
        data: {
          email: U[key].email,
          displayName: U[key].name,
          roles: [role],
          siteIds: [me.activeSiteId],
          warehouseCodes: [],
          reason: 'zařízení (E2E)',
        },
      }),
    );
  }
  await admin.close();
});

test('admin: a new empty type is selectable; the first facility gets FC; one list filters both', async ({
  browser,
}) => {
  const context = await browser.newContext({
    storageState: ADMIN_STATE,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto('/hotels');
  await strip(page).getByRole('link', { name: 'Typy zařízení' }).click();
  await expect(page).toHaveURL(/\/hotels\/types$/);
  const typeForm = page.getByTestId('facility-type-form');
  // Hotel is never a facility type.
  await typeForm.getByLabel('Nový typ zařízení').fill('Hotel');
  await typeForm.getByRole('button', { name: 'Přidat typ' }).click();
  await expect(typeForm).toContainText('„Hotel“ není typ zařízení');
  await typeForm.getByLabel('Nový typ zařízení').fill(TYPE);
  await typeForm.getByLabel('Navrhovaná jednotka').selectOption({ label: 'Lůžko' });
  await typeForm.getByRole('button', { name: 'Přidat typ' }).click();
  await expect(page.getByTestId(`facility-type-${TYPE}`)).toContainText('Aktivní');
  await page.screenshot({ path: `${SHOTS}/desktop-types.png`, fullPage: true });

  // The type has no facility yet and is offered all the same.
  await page.getByRole('link', { name: 'Přidat zařízení' }).click();
  await expect(page).toHaveURL(/\/hotels\/facilities\/new$/);
  const form = page.getByTestId('facility-form');
  const unit = form.getByLabel('Jednotka', { exact: true });
  // The preselected unit follows the type, also to a type without one…
  await form.getByLabel('Typ zařízení').selectOption({ label: TYPE });
  await expect(unit).toHaveValue('BED');
  await form.getByLabel('Typ zařízení').selectOption({ label: TYPE_NO_UNIT });
  await expect(unit).toHaveValue('');
  await form.getByLabel('Typ zařízení').selectOption({ label: TYPE });
  await expect(unit).toHaveValue('BED');
  // …while a unit chosen by hand stays through a change of type: the type only suggests it
  // (a home billed by rooms).
  await unit.selectOption({ label: 'Pokoj' });
  await form.getByLabel('Typ zařízení').selectOption({ label: TYPE_NO_UNIT });
  await expect(unit).toHaveValue('ROOM');
  await form.getByLabel('Typ zařízení').selectOption({ label: TYPE });
  await expect(unit).toHaveValue('ROOM');
  await form.getByLabel('Název zařízení').fill(FACILITY);
  await form.getByLabel('Provozovna AYVO').selectOption({ label: 'Přerov 1 (CZ-PREROV-01)' });
  // The serving site never fills in the place's country: a Swedish place, served from Přerov.
  await expect(form.getByLabel('Země', { exact: true })).toHaveValue('');
  await expect(form.getByLabel('Země', { exact: true }).locator('option[value="EU"]')).toHaveCount(
    0,
  );
  await expect(form.getByLabel('Země', { exact: true }).locator('option[value="ZZ"]')).toHaveCount(
    0,
  );
  await form.getByLabel('Země', { exact: true }).selectOption('SE');
  await form.getByLabel('Ulice a číslo').fill('Školní 1');
  await form.getByLabel('PSČ').fill('750 02');
  await form.getByLabel('Město').fill('Přerov');
  await form.getByLabel('Kapacita', { exact: true }).fill('120');
  await page.screenshot({ path: `${SHOTS}/desktop-new-facility.png`, fullPage: true });
  await form.getByRole('button', { name: 'Založit zařízení' }).click();
  await expect(page).toHaveURL(/\/hotels\/facilities\/FC-\d{6}$/);
  facilityCode = page.url().split('/').pop()!;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FACILITY);
  await expect(page.getByTestId('facility-type')).toHaveText(TYPE);
  await expect(page.getByRole('main')).toContainText('120 pokojů');
  await expect(page.getByRole('main')).toContainText('Přerov, SE');
  // No actions that would not work yet (orders, transport, portal, Finance).
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/desktop-facility-detail.png`, fullPage: true });

  // One list: both kinds; the type select now has Hotel and the new type.
  await page.goto('/hotels');
  // Creating is an action at the title, never a tab: one secondary Nový hotel, one primary
  // Přidat zařízení (the owner's design).
  await expect(strip(page).getByRole('link')).toHaveText([
    'Obsluhovaná místa',
    'Účty portálu',
    'Typy zařízení',
  ]);
  await expect(page.getByRole('link', { name: 'Nový hotel' })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Přidat zařízení' })).toHaveCount(1);
  await expect(f(page, 'type').locator('option', { hasText: 'Hotel' })).toHaveCount(1);
  await f(page, 'q').fill(tag);
  await expect(rows(page)).toHaveCount(2);
  await f(page, 'type').selectOption({ label: TYPE });
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId(`hotel-${facilityCode}`)).toContainText(TYPE);
  await f(page, 'type').selectOption({ label: 'Hotel' });
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId(`hotel-${hotelCode}`)).toBeVisible();
  // By code: FC and HT of whatever number are told apart.
  await f(page, 'type').selectOption('');
  await f(page, 'q').fill(facilityCode.toLowerCase());
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId(`hotel-${facilityCode}`)).toBeVisible();
  await f(page, 'q').fill(tag);
  await page.screenshot({ path: `${SHOTS}/desktop-list-both.png`, fullPage: true });
  await page.getByTestId(`hotel-${facilityCode}`).getByTestId('hotel-name').click();
  await expect(page).toHaveURL(new RegExp(`/hotels/facilities/${facilityCode}$`));
  await context.close();
});

for (const width of [390, 320]) {
  test(`admin, phone ${width}px: the list and Přidat zařízení without overflow`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      storageState: ADMIN_STATE,
      viewport: { width, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(`/hotels?q=${tag}`);
    await expect(rows(page)).toHaveCount(2);
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/phone-${width}-list.png`, fullPage: true });
    await page.goto('/hotels/facilities/new');
    await expect(page.getByTestId('facility-form')).toBeVisible();
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/phone-${width}-new-facility.png`, fullPage: true });
    await page.goto(`/hotels/facilities/${facilityCode}`);
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/phone-${width}-detail.png`, fullPage: true });
    await context.close();
  });
}

// The owner's design review (2026-12-20): the same widths as the reference PNGs.
test('design review shots: list 1440/1024/390, actions, detail, types, form, hotels only', async ({
  browser,
}) => {
  const shots = 'test-results/customers-design';
  for (const [width, height] of [
    [1440, 812],
    [1024, 812],
    [390, 1416],
  ] as const) {
    const context = await browser.newContext({
      storageState: ADMIN_STATE,
      viewport: { width, height },
    });
    const page = await context.newPage();
    await page.goto('/hotels');
    await expect(page.getByTestId('customers-count')).toBeVisible();
    await filtersUnclipped(page);
    await page.screenshot({ path: `${shots}/seznam-${width}.png` });
    // Long choices: the longest type and site stay whole (the row wraps instead).
    await f(page, 'type').selectOption({ label: TYPE_LONG });
    await f(page, 'site').selectOption({ index: 1 });
    await filtersUnclipped(page);
    await page.screenshot({ path: `${shots}/seznam-${width}-dlouhe-volby.png` });
    await page.getByRole('button', { name: 'Zrušit filtry' }).click();
    if (width === 1024) {
      await page.getByTestId(`hotel-actions-${hotelCode}-open`).click();
      await page.screenshot({ path: `${shots}/akce-1024.png` });
      await page.keyboard.press('Escape');
      await page.goto(`/hotels/facilities/${facilityCode}`);
      await page.screenshot({ path: `${shots}/detail-1024.png` });
      await page.goto('/hotels/types');
      await page.screenshot({ path: `${shots}/typy-1024.png` });
    }
    if (width !== 1440) {
      await page.goto('/hotels/facilities/new');
      await page.screenshot({ path: `${shots}/nove-zarizeni-${width}.png`, fullPage: true });
    }
    await context.close();
  }
  // Hotels only: the shared list keeps its general names, nothing of facilities.
  for (const width of [1024, 390]) {
    const page = await signIn(browser, U.hotels.email);
    await page.setViewportSize({ width, height: width === 390 ? 1416 : 812 });
    await page.goto('/hotels');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zákazníci');
    await filtersUnclipped(page);
    await page.screenshot({ path: `${shots}/jen-hotely-${width}.png` });
    await page.context().close();
  }
});

test('facilities only: no hotel, hotel number, Hotel type or hotel page reaches the user', async ({
  browser,
}) => {
  const page = await signIn(browser, U.facilities.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  const facilities = await json<{ code: string }[]>(
    await page.request.get('/api/admin/facilities'),
  );
  await mainNav(page).getByRole('link', { name: 'Zákazníci' }).click();
  await expect(page).toHaveURL(/\/hotels$/);
  await expect(strip(page).getByRole('link')).toHaveText(['Obsluhovaná místa']);
  // Counts and options only of what this user may read: facilities.
  await expect(page.getByTestId('customers-count')).toHaveText(
    `Zobrazeno ${facilities.length} z ${facilities.length}`,
  );
  await expect(page.getByRole('main')).not.toContainText('HT-');
  await expect(page.getByRole('main')).not.toContainText(HOTEL);
  const typeOptions = await f(page, 'type')
    .locator('option')
    .allTextContents()
    .catch(() => [] as string[]);
  expect(typeOptions).not.toContain('Hotel');
  // A stored or linked hotel filter does not apply (and leaks nothing).
  await page.goto(`/hotels?type=HOTEL&q=${tag}`);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId(`hotel-${facilityCode}`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nový hotel' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Přidat zařízení' })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/role-facilities-only.png`, fullPage: true });
  for (const url of [`/hotels/${hotelCode}`, '/hotels/new', '/hotels/users', '/hotels/types'])
    await page.goto(url).then(() => expect(page).toHaveURL(/\/forbidden$/));
  await page.goto(`/hotels/facilities/${facilityCode}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(FACILITY);
  await page.context().close();
});

test('hotels only: no facility, FC number or facility type reaches the user', async ({
  browser,
}) => {
  const page = await signIn(browser, U.hotels.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  const hotels = await json<unknown[]>(await page.request.get('/api/admin/hotels'));
  await page.goto('/hotels');
  await expect(page.getByTestId('customers-count')).toHaveText(
    `Zobrazeno ${hotels.length} z ${hotels.length}`,
  );
  await expect(page.getByRole('main')).not.toContainText('FC-');
  await expect(page.getByRole('main')).not.toContainText(FACILITY);
  // Only Hotel: no type select at all.
  await expect(f(page, 'type')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/role-hotels-only.png`, fullPage: true });
  for (const url of [
    `/hotels/facilities/${facilityCode}`,
    '/hotels/facilities/new',
    '/hotels/types',
  ])
    await page.goto(url).then(() => expect(page).toHaveURL(/\/forbidden$/));
  await page.context().close();
});

test('manage without read: no Zákazníci page opens and nothing is granted implicitly', async ({
  browser,
}) => {
  const page = await signIn(browser, U.manage.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(mainNav(page).getByRole('link', { name: 'Zákazníci' })).toHaveCount(0);
  for (const url of ['/hotels', '/hotels/facilities/new', '/hotels/types'])
    await page.goto(url).then(() => expect(page).toHaveURL(/\/forbidden$/));
  await page.context().close();
});

test('facilities:read + hotels:manage without hotels:read: Nový hotel is never offered', async ({
  browser,
}) => {
  const page = await signIn(browser, U.mixed.email);
  await page.setViewportSize({ width: 1024, height: 812 });
  await page.goto('/hotels');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zákazníci');
  await expect(page.getByRole('link', { name: 'Nový hotel' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Přidat zařízení' })).toHaveCount(0);
  // The hotel pages keep their own rule (hotels:read), unchanged.
  await page.goto('/hotels/new');
  await expect(page).toHaveURL(/\/forbidden$/);
  await page.context().close();
});

test('a deactivated type stays with its facility, marked, and is no longer offered', async ({
  browser,
}) => {
  const context = await browser.newContext({
    storageState: ADMIN_STATE,
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto('/hotels/types');
  await page
    .getByTestId(`facility-type-${TYPE}`)
    .getByRole('button', { name: 'Deaktivovat' })
    .click();
  const dialog = page.getByTestId('facility-type-status');
  await dialog.getByLabel('Důvod').fill('segment pozastaven (E2E)');
  await dialog.getByRole('button', { name: 'Potvrdit' }).click();
  await expect(page.getByTestId(`facility-type-${TYPE}`)).toContainText('Neaktivní');

  await page.goto(`/hotels?q=${tag}`);
  await expect(page.getByTestId(`hotel-${facilityCode}`)).toContainText(`${TYPE} (neaktivní typ)`);
  await expect(
    f(page, 'type').locator('option', { hasText: `${TYPE} (neaktivní typ)` }),
  ).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/desktop-inactive-type.png`, fullPage: true });
  await page.goto(`/hotels/facilities/${facilityCode}`);
  await expect(page.getByRole('main')).toContainText('Typ je neaktivní');
  await page.goto('/hotels/facilities/new');
  await expect(
    page
      .getByTestId('facility-form')
      .getByLabel('Typ zařízení')
      .locator('option', { hasText: TYPE }),
  ).toHaveCount(0);
  await context.close();
});
