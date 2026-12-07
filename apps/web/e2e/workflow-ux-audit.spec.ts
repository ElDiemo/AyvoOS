import { expect, test, type Page } from '@playwright/test';
import { json, noOverflow } from './dispatch-setup';
import { pragueDay, prospect, shot } from './sales-setup';

/**
 * Five fixes from the signed-in UX audit of DEV (owner 2026-12-07): Finance's "K úhradě" and
 * "Po splatnosti" open Faktury filtered as the overview counts them; Akvizice on a phone keeps
 * search open and the advanced filters behind "Filtry"; Nový hotel describes the real portal
 * access and Hotely names its portal accounts "Účty portálu"; the Kalendář's month navigation
 * fits 320 px. (Expedice's empty "Dnes" with overdue orders is a unit test of OrdersEmpty: e2e
 * has no way to make an order past its day.) Synthetic data only; nothing leaves the test.
 */
test.describe.configure({ mode: 'serial' });
test.use({ storageState: 'e2e/.auth/admin.json' });

const tag = Date.now().toString(36).slice(-5).toUpperCase();
const INITIAL_SITE_ID = '01990000-0000-7000-8000-000000000001';

interface Sums {
  invoices: { currency: string; open: { count: number }; overdue: { count: number } }[];
}

test('Finance: K úhradě and Po splatnosti open Faktury filtered, with the overview counts', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const r = page.request;
  const issuer = await json<{ current: unknown; defaults: { currency: string }[] }>(
    await r.get('/api/admin/finance/issuer'),
  );
  expect(
    issuer.current !== null && issuer.defaults.some((d) => d.currency === 'CZK'),
    'the issuer and a CZK default account (workflow-finance-issuer.spec.ts)',
  ).toBe(true);
  const customer = await json<{ id: string }>(
    await r.post('/api/admin/finance/billing/customers', {
      data: {
        requestId: crypto.randomUUID(),
        customer: {
          legalName: `Filtr ${tag} s.r.o. (E2E)`,
          companyId: '55667799',
          vatId: null,
          addressLine1: 'Filtrová 1',
          addressLine2: null,
          postalCode: '602 00',
          city: 'Brno',
          countryCode: 'CZ',
          billingEmail: 'fakturace@filtr.test',
          documentLanguage: 'cs',
        },
      },
    }),
  );
  // Two hotels of one customer: one invoice long past due, one issued today (not due yet).
  const invoices: Record<'overdue' | 'notDue', string> = { overdue: '', notDue: '' };
  for (const [key, issuedOn] of [
    ['overdue', '2026-01-05'],
    ['notDue', pragueDay()],
  ] as const) {
    const hotel = await json<{ code: string }>(
      await r.post('/api/admin/hotels', {
        data: {
          requestId: crypto.randomUUID(),
          name: `Hotel Filtr ${tag} ${key} (E2E)`,
          addressLine1: 'Filtrová 1',
          addressLine2: null,
          postalCode: '602 00',
          city: 'Brno',
          countryCode: 'CZ',
          contactName: 'Recepce',
          contactPhone: '+420 500 000 043',
          contactEmail: 'recepce@filtr.test',
          fulfillmentSiteId: INITIAL_SITE_ID,
        },
      }),
    );
    const financeHotels = await json<{ id: string; code: string }[]>(
      await r.get('/api/admin/finance/billing/hotels'),
    );
    const agreement = await json<{ code: string }>(
      await r.post('/api/admin/finance/billing/agreements', {
        data: {
          requestId: crypto.randomUUID(),
          hotelId: financeHotels.find((h) => h.code === hotel.code)!.id,
          terms: {
            effectiveFrom: '2026-01',
            customerId: customer.id,
            contractNumber: null,
            billedRooms: 5,
            ownPricePerRoomMonth: '300.00',
            currency: 'CZK',
            paymentTermsDays: 14,
            billingTiming: 'ARREARS',
            validFrom: '2026-01-01',
            validTo: null,
            reason: 'Smlouva (syntetická)',
          },
        },
      }),
    );
    const shown = (
      await json<{
        items: {
          agreement: { code: string };
          version: { revision: number; billedRooms: number };
          customer: { version: number };
          price: { perRoomMonth: string; priceListVersionId: string | null };
        }[];
      }>(await r.get('/api/admin/finance/billing/agreements/effective?month=2026-01'))
    ).items.find((i) => i.agreement.code === agreement.code)!;
    const result = await json<{ invoices: { number: string }[] }>(
      await r.post('/api/admin/finance/invoices/test-run', {
        data: {
          requestId: crypto.randomUUID(),
          month: '2026-01',
          issuedOn,
          lines: [
            {
              agreementCode: agreement.code,
              agreementRevision: shown.version.revision,
              customerVersion: shown.customer.version,
              priceListVersionId: shown.price.priceListVersionId,
              unitPrice: shown.price.perRoomMonth,
              billedRooms: shown.version.billedRooms,
            },
          ],
        },
      }),
    );
    invoices[key] = result.invoices[0]!.number;
  }
  const czk = (await json<Sums>(await r.get('/api/admin/finance/invoices/overview'))).invoices.find(
    (c) => c.currency === 'CZK',
  )!;
  const rows = page.getByTestId('invoices').locator('[data-testid^="invoice-row-"]');

  await page.goto('/finance');
  await page.getByTestId('overview-overdue-CZK').click();
  await expect(page).toHaveURL(/\/finance\/invoices\?state=overdue&currency=CZK$/);
  await expect(page.getByTestId('invoices-filter')).toContainText('po splatnosti v měně CZK');
  await expect(rows).toHaveCount(czk.overdue.count);
  await expect(page.getByTestId(`invoice-row-${invoices.overdue}`)).toBeVisible();
  await expect(page.getByTestId(`invoice-row-${invoices.notDue}`)).toHaveCount(0);
  for (const text of await rows.allTextContents()) expect(text).toContain('CZK');

  await page.goto('/finance');
  await page.getByTestId('overview-open-CZK').click();
  await expect(page).toHaveURL(/\/finance\/invoices\?state=open&currency=CZK$/);
  await expect(page.getByTestId('invoices-filter')).toContainText('k úhradě v měně CZK');
  await expect(rows).toHaveCount(czk.open.count);
  await expect(page.getByTestId(`invoice-row-${invoices.overdue}`)).toBeVisible();
  await expect(page.getByTestId(`invoice-row-${invoices.notDue}`)).toBeVisible();

  // The plain address stays the whole list.
  await page.getByTestId('invoices-filter-clear').click();
  await expect(page).toHaveURL(/\/finance\/invoices$/);
  await expect(page.getByTestId('invoices-filter')).toHaveCount(0);
  expect(await rows.count()).toBeGreaterThanOrEqual(czk.open.count);
});

/** The rows a phone shows (the table of a computer stays in the page, hidden). */
const shown = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).filter({ visible: true });
const firstAction = (page: Page) =>
  page
    .getByRole('button', { name: /^Přidat akci/ })
    .filter({ visible: true })
    .first();

test('Akvizice at 390: search open, filters behind "Filtry", an applied filter kept', async ({
  page,
}) => {
  const r = page.request;
  for (const [name, priority] of [
    [`Filtrovaný ${tag} A`, 'A'],
    [`Filtrovaný ${tag} C`, 'C'],
  ] as const)
    await json(await r.post('/api/admin/sales/prospects', { data: prospect(name, { priority }) }));

  // Desktop: the filters stay as they were, no toggle.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/sales/prospects');
  await expect(page.getByTestId('prospect-filters-toggle')).toBeHidden();
  await expect(page.getByTestId('filter-priority')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sales/prospects');
  await expect(page.getByTestId('prospect-search')).toBeVisible();
  const toggle = page.getByTestId('prospect-filters-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('filter-priority')).toBeHidden();
  // The first row's action is no longer below ~970 px of open filters.
  const y = (await firstAction(page).boundingBox())!.y;
  expect(y).toBeLessThan(800);
  await noOverflow(page);
  await shot(page, 'ux-audit-prospects-390-collapsed');

  await page.getByTestId('prospect-search').fill(`Filtrovaný ${tag}`);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByTestId('filter-priority').selectOption('A');
  await page.getByTestId('apply-filters').click();
  await expect(page).toHaveURL(/priority=A/);
  // After the reload: collapsed again, the count says one filter is active, the list filtered.
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('1 aktivní');
  await expect(page.getByTestId('prospect-total')).toContainText('1');
  await expect(shown(page, `Filtrovaný ${tag} A`)).toBeVisible();
  await expect(shown(page, `Filtrovaný ${tag} C`)).toHaveCount(0);

  // Away and back: the address keeps the filter, the hidden field still holds it.
  await shown(page, `Filtrovaný ${tag} A`).click();
  await expect(page).toHaveURL(/\/sales\/prospects\/[^?]+$/);
  await page.goBack();
  await expect(page).toHaveURL(/priority=A/);
  await expect(toggle).toContainText('1 aktivní');
  await toggle.click();
  await expect(page.getByTestId('filter-priority')).toHaveValue('A');
  await page.getByTestId('apply-filters').click();
  await expect(page).toHaveURL(/priority=A/);
  await expect(shown(page, `Filtrovaný ${tag} C`)).toHaveCount(0);
  await noOverflow(page);
});

test('Hotely: Nový hotel describes portal access; the portal accounts are "Účty portálu"', async ({
  page,
}) => {
  await page.goto('/hotels/new');
  await expect(page.getByText('Přihlašování hotelu zatím není')).toHaveCount(0);
  await expect(
    page.getByText(/najdete přístup v detailu v části Přístup do portálu/),
  ).toBeVisible();
  await page.goto('/hotels');
  const accounts = page.getByRole('link', { name: 'Účty portálu' }).first();
  await expect(accounts).toHaveAttribute('href', '/hotels/users');
  await accounts.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Účty portálu' })).toBeVisible();
});

test('Kalendář at 320 and 390: the month navigation wraps, every control works', async ({
  page,
}) => {
  const month = pragueDay().slice(0, 7);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/sales/calendar?month=${month}&assignee=me`);
    const nav = page.getByTestId('calendar-nav');
    await expect(nav.getByRole('heading', { level: 2 })).toBeVisible();
    await noOverflow(page);
    await shot(page, `ux-audit-calendar-${width}`);
    await nav.getByRole('link', { name: 'Předchozí měsíc' }).click();
    await expect(page).not.toHaveURL(new RegExp(`month=${month}`));
    await noOverflow(page);
    await page.getByTestId('calendar-nav').getByRole('link', { name: 'Další měsíc' }).click();
    await expect(page).toHaveURL(new RegExp(`month=${month}`));
    await page.getByTestId('calendar-nav').getByRole('link', { name: 'Další měsíc' }).click();
    await expect(page).not.toHaveURL(new RegExp(`month=${month}`));
    await page.getByTestId('calendar-nav').getByRole('link', { name: 'Dnes' }).click();
    await expect(page).toHaveURL(new RegExp(`month=${month}`));
  }
});
