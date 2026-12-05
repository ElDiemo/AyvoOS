import { expect, test, type Locator, type Page } from '@playwright/test';
import { json, noOverflow } from './dispatch-setup';
import { pragueDay, prospect, shot, signIn } from './sales-setup';

/**
 * "Přidat akci" on list rows (Akvizice, Hotely): the detail's own dialogs and links straight from
 * the list. Two different prospects get an activity and a task without leaving the list (filters,
 * page and the updated row kept), a refusal keeps what was typed, an archived prospect offers no
 * write; hotels offer a new order / plan / orders only at their serving site and with orders
 * rights, as the detail. Phone widths 390/320 without horizontal overflow. Synthetic data only.
 */
test.describe.configure({ mode: 'serial' });

const tag = Date.now().toString(36).slice(-5).toUpperCase();
const S = { email: `e2e-akce-${tag}@ayvo.test`.toLowerCase(), name: 'Eva Akční' };
const H = { email: `e2e-akce-hotely-${tag}@ayvo.test`.toLowerCase(), name: 'Hana Hotely' };
const P = {
  first: `Akční hotel ${tag} A`,
  second: `Akční hotel ${tag} B`,
  archived: `Akční hotel ${tag} Archiv`,
};
const codes: Record<keyof typeof P, string> = { first: '', second: '', archived: '' };
const hotels = { here: '', other: '', otherSite: '' };

const hotelBody = (name: string, fulfillmentSiteId: string) => ({
  requestId: crypto.randomUUID(),
  name,
  addressLine1: 'Akční 1',
  addressLine2: null,
  postalCode: '750 02',
  city: 'Přerov',
  countryCode: 'CZ',
  contactName: 'Recepce',
  contactPhone: '+420 581 000 224',
  contactEmail: 'recepce@akce.test',
  fulfillmentSiteId,
});

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const sites = await json<{ id: string; code: string; name: string }[]>(
    await admin.request.get('/api/admin/hotels/fulfillment-sites'),
  );
  // The admin session's active site serves "here"; any other site serves "elsewhere".
  const me = await json<{ activeSiteId: string | null }>(await admin.request.get('/api/auth/me'));
  const main = sites.find((s) => s.id === me.activeSiteId)!;
  const de = sites.find((s) => s.id !== main.id)!;
  hotels.otherSite = de.name;
  hotels.here = (
    await json<{ code: string }>(
      await admin.request.post('/api/admin/hotels', {
        data: hotelBody(`Akce zde ${tag}`, main.id),
      }),
    )
  ).code;
  hotels.other = (
    await json<{ code: string }>(
      await admin.request.post('/api/admin/hotels', {
        data: hotelBody(`Akce jinde ${tag}`, de.id),
      }),
    )
  ).code;
  // A role that may see hotels but not orders (as the detail: no plan, no orders, no new order).
  const role = `E2E_HOTELS_ONLY_${tag}`;
  await json(
    await admin.request.post('/api/admin/identity/roles', {
      data: {
        code: role,
        name: `Jen hotely ${tag}`,
        description: 'Hotels without orders',
        permissions: ['hotels:read'],
        copiedFrom: null,
        reason: 'row actions (E2E)',
      },
    }),
  );
  for (const [u, roles, siteIds] of [
    [S, ['SALES'], []],
    [H, [role], [main.id]],
  ] as const) {
    await json(
      await admin.request.post('/api/admin/identity/users', {
        data: {
          email: u.email,
          displayName: u.name,
          roles,
          siteIds,
          warehouseCodes: [],
          reason: 'akce v seznamu (E2E)',
        },
      }),
    );
  }
  await admin.close();
  const s = await signIn(browser, S.email);
  for (const key of Object.keys(P) as (keyof typeof P)[]) {
    const p = await json<{ code: string }>(
      await s.request.post('/api/admin/sales/prospects', {
        data: prospect(P[key], { city: 'Olomouc' }),
      }),
    );
    codes[key] = p.code;
  }
  const { revision } = await json<{ revision: number }>(
    await s.request.get(`/api/admin/sales/prospects/${codes.archived}`),
  );
  await json(
    await s.request.post(`/api/admin/sales/prospects/${codes.archived}/archive`, {
      data: { requestId: crypto.randomUUID(), revision, reason: 'nemá zájem (E2E)' },
    }),
  );
  await s.context().close();
});

const listUrl = `/sales/prospects?q=${encodeURIComponent(`Akční hotel ${tag}`)}`;

function row(page: Page, code: string): Locator {
  return page.getByTestId('prospect-table').getByTestId(`prospect-${code}`);
}

test('two prospects get an activity and a task straight from the list, which stays as it was', async ({
  browser,
}) => {
  const page = await signIn(browser, S.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(listUrl);
  await expect(page.getByTestId('prospect-total')).toHaveText('2 zájemci');
  const url = page.url();
  const first = row(page, codes.first);
  const second = row(page, codes.second);
  await expect(first.getByTestId('last-contact')).toHaveText('zatím žádný');
  await expect(second.getByTestId('next-step')).toHaveText('Bez dalšího kroku');

  // Activity on the first: the dialog is the detail's, for exactly this prospect.
  await first.getByRole('button', { name: `Přidat akci pro ${P.first}` }).click();
  const menu = first.getByTestId(`row-actions-${codes.first}-menu`);
  await expect(menu.getByRole('button')).toHaveText([
    'Zapsat aktivitu',
    'Přidat úkol',
    'Zahájit návštěvu',
  ]);
  await expect(menu.getByRole('link')).toHaveText('Otevřít detail');
  await shot(page, 'row-actions-01-prospect-menu');
  await menu.getByRole('button', { name: 'Zapsat aktivitu' }).click();
  const activity = first.getByTestId('activity-dialog');
  await expect(activity).toBeVisible();
  // A refusal keeps the typed values: the occurrence in the future is refused by the check.
  await activity.getByTestId('activity-content').fill('Telefonát s recepcí z řádku seznamu.');
  await activity.getByTestId('activity-at').fill(`${pragueDay(2)}T10:00`);
  await activity.getByTestId('activity-dialog-submit').click();
  await expect(activity.getByTestId('activity-dialog-error')).toBeVisible();
  await expect(activity.getByTestId('activity-content')).toHaveValue(
    'Telefonát s recepcí z řádku seznamu.',
  );
  await activity.getByTestId('activity-at').fill(`${pragueDay(0)}T00:01`);
  await shot(page, 'row-actions-02-activity-dialog');
  await activity.getByTestId('activity-dialog-submit').click();
  await expect(activity).not.toBeVisible();
  expect(page.url()).toBe(url);
  await expect(first.getByTestId(`row-actions-${codes.first}-message`)).toContainText(
    'Aktivita u zájemce',
  );
  await expect(first.getByTestId('last-contact')).not.toHaveText('zatím žádný');
  // The second row is untouched.
  await expect(second.getByTestId('last-contact')).toHaveText('zatím žádný');

  // A task on the second: the next step appears in its row; the first keeps its own state.
  await second.getByRole('button', { name: `Přidat akci pro ${P.second}` }).click();
  await second.getByRole('button', { name: 'Přidat úkol' }).click();
  const task = second.getByTestId('task-dialog');
  await task.getByTestId('task-title').fill('Poslat ceník z řádku');
  await task.getByTestId('task-due').fill(pragueDay(1));
  await task.getByTestId('task-dialog-submit').click();
  await expect(task).not.toBeVisible();
  await expect(second.getByTestId('next-step')).toContainText('Poslat ceník z řádku');
  await expect(first.getByTestId('next-step')).not.toContainText('Poslat ceník z řádku');
  await expect(page.getByTestId('prospect-search')).toHaveValue(`Akční hotel ${tag}`);
  await shot(page, 'row-actions-03-prospects-saved');

  // The visit guide opens for the right prospect (not saved here — covered by sales-visit).
  await first.getByRole('button', { name: `Přidat akci pro ${P.first}` }).click();
  await first.getByRole('button', { name: 'Zahájit návštěvu' }).click();
  await expect(first.getByTestId('visit-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(first.getByTestId('visit-dialog')).not.toBeVisible();
  // The detail agrees: the activity and the task were written to these two prospects.
  await page.goto(`/sales/prospects/${codes.second}`);
  await expect(page.getByText('Poslat ceník z řádku').first()).toBeVisible();
  await page.context().close();
});

test('an archived prospect offers no new write, only its detail', async ({ browser }) => {
  const page = await signIn(browser, S.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/sales/prospects?archived=archived&q=${encodeURIComponent(P.archived)}`);
  const archived = row(page, codes.archived);
  await archived.getByRole('button', { name: `Přidat akci pro ${P.archived}` }).click();
  const menu = archived.getByTestId(`row-actions-${codes.archived}-menu`);
  await expect(menu.getByRole('button')).toHaveCount(0);
  await expect(menu.getByRole('link')).toHaveText('Otevřít detail');
  await expect(menu).toContainText('Archivovaný zájemce nepřijímá nové zápisy');
  // The API refuses too (the list is only the entry point).
  const refused = await page.request.post(`/api/admin/sales/prospects/${codes.archived}/tasks`, {
    data: {
      requestId: crypto.randomUUID(),
      title: 'Nesmí vzniknout',
      dueOn: pragueDay(1),
      contactId: null,
      assigneeId: null,
      note: null,
    },
  });
  expect(refused.ok()).toBe(false);
  await page.context().close();
});

test('phones: one readable row per prospect, the action without hover, no overflow', async ({
  browser,
}) => {
  const page = await signIn(browser, S.email);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(listUrl);
    await expect(page.getByTestId('prospect-table')).toBeHidden();
    const card = page.getByTestId(`prospect-card-${codes.first}`);
    const open = card.getByRole('button', { name: `Přidat akci pro ${P.first}` });
    await expect(open).toBeVisible();
    await open.click();
    await expect(card.getByRole('button', { name: 'Přidat úkol' })).toBeVisible();
    await noOverflow(page);
    await shot(page, `row-actions-04-prospects-${width}`);
    await card.getByRole('button', { name: 'Přidat úkol' }).click();
    await expect(card.getByTestId('task-dialog')).toBeVisible();
    await noOverflow(page);
    await page.keyboard.press('Escape');
  }
  await page.context().close();
});

test('phones at 320: after a save the message and the next step go below, the name and stage stay readable', async ({
  browser,
}) => {
  const page = await signIn(browser, S.email);
  // A long name in progress without an open task: a saved activity offers the next step.
  const name = `Hotel a wellness resort U Staré přehrady s velmi dlouhým názvem ${tag}`;
  const d = await json<{ code: string; revision: number }>(
    await page.request.post('/api/admin/sales/prospects', {
      data: prospect(name, { city: 'Olomouc' }),
    }),
  );
  await json(
    await page.request.post(`/api/admin/sales/prospects/${d.code}/stage`, {
      data: {
        requestId: crypto.randomUUID(),
        revision: d.revision,
        stage: 'CONTACTED',
        reason: null,
        lostReason: null,
      },
    }),
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`/sales/prospects?q=${encodeURIComponent(name)}`);
  const url = page.url();
  const card = page.getByTestId(`prospect-card-${d.code}`);
  const open = card.getByRole('button', { name: `Přidat akci pro ${name}` });
  const before = (await open.boundingBox())!;
  await open.click();
  await card.getByRole('button', { name: 'Zapsat aktivitu' }).click();
  const activity = card.getByTestId('activity-dialog');
  await activity.getByTestId('activity-content').fill('Telefonát z mobilu.');
  await activity.getByTestId('activity-at').fill(`${pragueDay(0)}T00:01`);
  await activity.getByTestId('activity-dialog-submit').click();
  await expect(activity).not.toBeVisible();
  expect(page.url()).toBe(url);
  const message = card.getByTestId(`row-actions-${d.code}-message`);
  const next = card.getByTestId(`row-actions-${d.code}-next-step`);
  await expect(message).toContainText('Aktivita u zájemce');
  await expect(next).toBeVisible();
  await noOverflow(page);
  await shot(page, 'row-actions-05-prospect-saved-320');
  // The button column keeps the button's width; the name and the stage keep the rest of the row.
  const after = (await open.boundingBox())!;
  expect(Math.round(after.width)).toBe(Math.round(before.width));
  const box = (await card.boundingBox())!;
  const title = (await card.getByRole('link', { name }).boundingBox())!;
  expect(title.width).toBeGreaterThan(box.width / 2);
  await expect(card.getByText('Oslovený', { exact: true })).toBeVisible();
  // Message and offer sit below the last contact, across the card.
  const last = (await card.getByTestId('last-contact').boundingBox())!;
  for (const b of [(await message.boundingBox())!, (await next.boundingBox())!]) {
    expect(b.y).toBeGreaterThanOrEqual(last.y + last.height);
    expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  // The next step still opens the task dialog of this prospect.
  await next.click();
  await expect(card.getByTestId('task-dialog')).toBeVisible();
  await noOverflow(page);
  await page.keyboard.press('Escape');
  await page.context().close();
});

test('hotels: a new order, plan and orders at the serving site; elsewhere the menu says why', async ({
  browser,
}) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const page = await admin.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/hotels');
  const here = page.getByTestId(`hotel-${hotels.here}`);
  await here.getByRole('button', { name: /^Přidat akci pro/ }).click();
  const menu = here.getByTestId(`hotel-actions-${hotels.here}-menu`);
  await expect(menu.getByRole('link')).toHaveText([
    'Nová objednávka',
    'Plán zásobování',
    'Objednávky hotelu',
    'Otevřít detail',
  ]);
  await shot(page, 'row-actions-05-hotels-menu');
  await menu.getByRole('link', { name: 'Nová objednávka' }).click();
  await expect(page).toHaveURL(new RegExp(`/dispatch/orders/new\\?hotel=${hotels.here}$`));
  await page.goto('/hotels');
  await here.getByRole('button', { name: /^Přidat akci pro/ }).click();
  await menu.getByRole('link', { name: 'Plán zásobování' }).click();
  await expect(page).toHaveURL(new RegExp(`/hotels/${hotels.here}#plan$`));
  await expect(page.getByTestId('hotel-plan')).toBeVisible();
  await page.goto('/hotels');
  await here.getByRole('button', { name: /^Přidat akci pro/ }).click();
  await menu.getByRole('link', { name: 'Objednávky hotelu' }).click();
  await expect(page).toHaveURL(new RegExp(`/hotels/${hotels.here}#objednavky$`));
  await expect(page.getByTestId('hotel-orders')).toBeVisible();
  // The name still opens the detail.
  await page.goto('/hotels');
  await here.getByTestId('hotel-name').click();
  await expect(page).toHaveURL(new RegExp(`/hotels/${hotels.here}$`));

  // A hotel of another site: nothing to order here, as on its detail.
  await page.goto('/hotels');
  const other = page.getByTestId(`hotel-${hotels.other}`);
  await other.getByRole('button', { name: /^Přidat akci pro/ }).click();
  const otherMenu = other.getByTestId(`hotel-actions-${hotels.other}-menu`);
  await expect(otherMenu.getByRole('link')).toHaveText('Otevřít detail');
  await expect(otherMenu).toContainText(hotels.otherSite);
  await page.keyboard.press('Escape');
  await expect(otherMenu).toBeHidden();

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/hotels');
    const open = here.getByRole('button', { name: /^Přidat akci pro/ });
    await expect(open).toBeVisible();
    await open.click();
    await expect(menu.getByRole('link', { name: 'Nová objednávka' })).toBeVisible();
    await noOverflow(page);
    await shot(page, `row-actions-06-hotels-${width}`);
  }
  await admin.close();
});

test('hotels without order rights: no new order, plan or orders in the menu', async ({
  browser,
}) => {
  const page = await signIn(browser, H.email);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/hotels');
  const here = page.getByTestId(`hotel-${hotels.here}`);
  await here.getByRole('button', { name: /^Přidat akci pro/ }).click();
  const menu = here.getByTestId(`hotel-actions-${hotels.here}-menu`);
  await expect(menu.getByRole('link')).toHaveText('Otevřít detail');
  await expect(menu).toContainText('nemáte oprávnění');
  await page.context().close();
});
