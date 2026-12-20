import { expect, test, type Browser, type Page } from '@playwright/test';
import { json, noOverflow } from './dispatch-setup';
import { signIn } from './sales-setup';

const ADMIN_STATE = 'e2e/.auth/admin.json';
const OPERATOR_STATE = 'e2e/.auth/operator.json';

/**
 * Zákazníci (owner 2026-12-19, revize-3): today's Hotely moved under one navigation group, web
 * only. The group opens the hotel list directly; inside stay Hotely, Nový hotel and Účty portálu
 * with their own permissions. The original URLs, details, tabs, quick actions and the hotel form
 * are unchanged. Read, manage and no-permission modes; computer and phone. Synthetic data only.
 */
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString(36).slice(-5).toUpperCase();
const READER = { email: `e2e-zak-cte-${tag}@ayvo.test`.toLowerCase(), name: 'Zuzana Čtenářka' };
const MANAGER = { email: `e2e-zak-sprava-${tag}@ayvo.test`.toLowerCase(), name: 'Zdeněk Správce' };
const SHOTS = 'test-results/customers';
let hotelCode = '';

const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Hlavní navigace' });
const strip = (page: Page) => page.getByRole('navigation', { name: 'Zákazníci' });

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: ADMIN_STATE });
  const me = await json<{ activeSiteId: string | null }>(await admin.request.get('/api/auth/me'));
  const roles: [string, string[]][] = [
    [`E2E_ZAK_READ_${tag}`, ['hotels:read']],
    [`E2E_ZAK_MANAGE_${tag}`, ['hotels:read', 'hotels:manage']],
  ];
  for (const [code, permissions] of roles)
    await json(
      await admin.request.post('/api/admin/identity/roles', {
        data: {
          code,
          name: `Zákazníci ${code.includes('READ') ? 'čtení' : 'správa'} ${tag}`,
          description: 'Zákazníci navigation (E2E)',
          permissions,
          copiedFrom: null,
          reason: 'navigace Zákazníci (E2E)',
        },
      }),
    );
  for (const [u, role] of [
    [READER, roles[0]![0]],
    [MANAGER, roles[1]![0]],
  ] as const)
    await json(
      await admin.request.post('/api/admin/identity/users', {
        data: {
          email: u.email,
          displayName: u.name,
          roles: [role],
          siteIds: [me.activeSiteId],
          warehouseCodes: [],
          reason: 'navigace Zákazníci (E2E)',
        },
      }),
    );
  await admin.close();
});

async function adminPage(browser: Browser, width: number) {
  const context = await browser.newContext({
    storageState: ADMIN_STATE,
    viewport: { width, height: 900 },
  });
  return context.newPage();
}

test('admin, computer: Zákazníci opens the hotel list; pages, active item, creation and return', async ({
  browser,
}) => {
  const page = await adminPage(browser, 1280);
  await page.goto('/');
  const nav = mainNav(page);
  await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute('href', '/hotels');
  await expect(nav.getByRole('link', { name: 'Hotely', exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Zákazníci' }).click();

  // Directly the hotel list: no type choice, no extra screen.
  await expect(page).toHaveURL(/\/hotels$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zákazníci');
  await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(strip(page).getByRole('link')).toHaveText([
    'Seznam',
    'Nový hotel',
    'Přidat zařízení',
    'Typy zařízení',
    'Účty portálu',
  ]);
  await expect(page.getByRole('navigation', { name: 'Umístění' })).toContainText('Zákazníci');
  await page.screenshot({ path: `${SHOTS}/after-desktop-hotels.png`, fullPage: true });

  // Nový hotel: the same form, the same result.
  await strip(page).getByRole('link', { name: 'Nový hotel' }).click();
  await expect(page).toHaveURL(/\/hotels\/new$/);
  await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const form = page.getByTestId('hotel-form');
  await form.getByLabel('Název hotelu').fill(`Hotel Zákazníci ${tag} (E2E)`);
  await form
    .getByLabel('Obsluhující provozovna')
    .selectOption({ label: 'Přerov 1 (CZ-PREROV-01)' });
  await form.getByLabel('Ulice a číslo').fill('Zákaznická 1');
  await form.getByLabel('PSČ').fill('750 02');
  await form.getByLabel('Město').fill('Přerov');
  await form.getByLabel('Země').fill('cz');
  await form.getByLabel('Kontaktní osoba').fill('Recepce');
  await form.getByLabel('Telefon').fill('+420 581 000 333');
  await form.getByLabel('E-mail').fill(`recepce-${tag.toLowerCase()}@zakaznici.test`);
  await form.getByRole('button', { name: 'Založit hotel' }).click();
  await expect(page).toHaveURL(/\/hotels\/HT-\d{6}$/);
  hotelCode = page.url().split('/').pop()!;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Hotel Zákazníci ${tag} (E2E)`);
  // The detail keeps its place under the group (Seznam active), with its own tabs and actions.
  await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(strip(page).getByRole('link', { name: 'Seznam' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByTestId('hotel-site')).toContainText('CZ-PREROV-01');
  await page.screenshot({ path: `${SHOTS}/after-desktop-detail.png`, fullPage: true });

  // Back through the breadcrumb: the list with the new hotel; the browser back works too.
  await page
    .getByRole('navigation', { name: 'Umístění' })
    .getByRole('link', { name: 'Zákazníci' })
    .click();
  await expect(page).toHaveURL(/\/hotels$/);
  await expect(page.getByRole('main')).toContainText(`Hotel Zákazníci ${tag} (E2E)`);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/hotels/${hotelCode}$`));

  // The original URLs, directly.
  for (const [url, heading] of [
    ['/hotels', 'Zákazníci'],
    ['/hotels/new', 'Nový hotel'],
    ['/hotels/users', 'Účty portálu'],
  ] as const) {
    await page.goto(url);
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
    await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  }
  await page.goto(`/hotels/${hotelCode}/plan`);
  await expect(page).toHaveURL(new RegExp(`/hotels/${hotelCode}/plan$`));
  await expect(nav.getByRole('link', { name: 'Zákazníci' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto('/hotels/users');
  await page.screenshot({ path: `${SHOTS}/after-desktop-portal-accounts.png`, fullPage: true });
  await page.context().close();
});

for (const width of [390, 320]) {
  test(`admin, phone ${width}px: Zákazníci in the drawer, the list and its pages without overflow`, async ({
    browser,
  }) => {
    const page = await adminPage(browser, width);
    await page.goto('/');
    await page.getByRole('button', { name: 'Otevřít navigaci' }).click();
    const drawer = page.getByRole('dialog', { name: 'Hlavní navigace' });
    await expect(drawer.getByRole('link', { name: 'Zákazníci' })).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'Hotely', exact: true })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/after-phone-${width}-drawer.png` });
    await drawer.getByRole('link', { name: 'Zákazníci' }).click();
    await expect(page).toHaveURL(/\/hotels$/);
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zákazníci');
    await expect(strip(page).getByRole('link')).toHaveText([
      'Seznam',
      'Nový hotel',
      'Přidat zařízení',
      'Typy zařízení',
      'Účty portálu',
    ]);
    await noOverflow(page);
    await page.screenshot({ path: `${SHOTS}/after-phone-${width}-hotels.png`, fullPage: true });
    await strip(page).getByRole('link', { name: 'Účty portálu' }).click();
    await expect(page).toHaveURL(/\/hotels\/users$/);
    await noOverflow(page);
    await page.context().close();
  });
}

test('read only: Zákazníci with Seznam only; no new hotel or portal accounts', async ({
  browser,
}) => {
  const page = await signIn(browser, READER.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await mainNav(page).getByRole('link', { name: 'Zákazníci' }).click();
  await expect(page).toHaveURL(/\/hotels$/);
  await expect(strip(page).getByRole('link')).toHaveText(['Seznam']);
  await expect(page.getByRole('link', { name: 'Nový hotel' })).toHaveCount(0);
  await page.goto(`/hotels/${hotelCode}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Hotel Zákazníci ${tag}`);
  for (const url of ['/hotels/new', '/hotels/users', '/hotels/facilities/new', '/hotels/types'])
    await page.goto(url).then(() => expect(page).toHaveURL(/\/forbidden$/));
  await page.context().close();
});

test('manage: Seznam and Nový hotel, without portal accounts', async ({ browser }) => {
  const page = await signIn(browser, MANAGER.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await mainNav(page).getByRole('link', { name: 'Zákazníci' }).click();
  await expect(strip(page).getByRole('link')).toHaveText(['Seznam', 'Nový hotel']);
  await strip(page).getByRole('link', { name: 'Nový hotel' }).click();
  await expect(page.getByTestId('hotel-form')).toBeVisible();
  await page.goto('/hotels/users');
  await expect(page).toHaveURL(/\/forbidden$/);
  await page.context().close();
});

test('no hotel permission: no Zákazníci item, the URLs stay closed', async ({ browser }) => {
  const context = await browser.newContext({ storageState: OPERATOR_STATE });
  const page = await context.newPage();
  await page.goto('/');
  await expect(mainNav(page).getByRole('link', { name: 'Zákazníci' })).toHaveCount(0);
  await expect(mainNav(page).getByRole('link', { name: 'Hotely' })).toHaveCount(0);
  await page.goto('/hotels');
  await expect(page).toHaveURL(/\/forbidden$/);
  await context.close();
});
