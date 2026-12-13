import { randomUUID } from 'node:crypto';
import { expect, test, type APIResponse, type Page } from '@playwright/test';

/**
 * Finance → Nastavení → Dopravní trasy (ADR 0051): the zone default by form, one hotel's exception,
 * "Co platí pro hotel" per direction (exception vs default; TEST visibly marked), a zone that no
 * rate fits (the reason shown), a duplicate refused, and a version from a later day (planned; the
 * day's answer changes only from then). Synthetic rates and fictitious hotels in the e2e database.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
const later = (() => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString().slice(0, 10);
})();
const tag = randomUUID().slice(0, 4);
const R = { live: '', special: '', back: '', sk: '', next: '' };
const H = { a: { id: '', code: '' }, b: { id: '', code: '' } };

async function json<T>(res: APIResponse): Promise<T> {
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as T;
}

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const rate = async (o: Record<string, unknown>, v: Record<string, unknown> = {}) =>
    (
      await json<{ code: string }>(
        await admin.request.post('/api/admin/finance/transport-rates', {
          data: {
            requestId: randomUUID(),
            carrier: 'PPL',
            service: `E2E trasa ${tag}`,
            siteCode: 'CZ-PREROV-01',
            countryCode: 'CZ',
            postalFrom: null,
            postalTo: null,
            direction: 'OUTBOUND',
            model: 'PER_CRATE',
            palletUnit: null,
            ...o,
            version: {
              effectiveFrom: today,
              source: 'QUOTE',
              cratePrice: '150',
              cratesPerPallet: null,
              palletTareKg: null,
              palletLengthMm: null,
              palletWidthMm: null,
              palletHeightMm: null,
              stackable: null,
              volumetricKgPerM3: null,
              minChargeableKg: null,
              chargeableStepKg: null,
              bands: [],
              surcharges: [],
              reason: 'syntetická sazba (e2e)',
              ...v,
            },
          },
        }),
      )
    ).code;
  R.live = await rate({});
  R.special = await rate({ carrier: 'GEIS', service: `E2E výjimka ${tag}` }, { source: 'TEST' });
  R.back = await rate({ direction: 'RETURN', service: `E2E svoz ${tag}` }, { source: 'TEST' });
  R.sk = await rate({ countryCode: 'SK', postalFrom: '80000', postalTo: '80099' });
  R.next = await rate({ service: `E2E nový ceník ${tag}` });
  const sites = await json<{ id: string; code: string }[]>(
    await admin.request.get('/api/admin/hotels/fulfillment-sites'),
  );
  const main = sites.find((s) => s.code === 'CZ-PREROV-01')!;
  for (const key of ['a', 'b'] as const) {
    const h = await json<{ id: string; code: string }>(
      await admin.request.post('/api/admin/hotels', {
        data: {
          requestId: randomUUID(),
          name: `Hotel trasy ${key.toUpperCase()} ${tag}`,
          addressLine1: 'Trasová 1',
          addressLine2: null,
          postalCode: '770 01',
          city: 'Olomouc',
          countryCode: 'CZ',
          contactName: 'Recepce',
          contactPhone: '+420 581 000 777',
          contactEmail: 'recepce@trasy.test',
          fulfillmentSiteId: main.id,
        },
      }),
    );
    H[key] = { id: h.id, code: h.code };
  }
  await admin.close();
});

const open = (page: Page) => page.goto('/finance/settings/transport-routes');
const zoneForm = (page: Page) => page.getByTestId('route-zone-new');

async function addZone(page: Page, direction: 'OUTBOUND' | 'RETURN', rate: string) {
  const form = zoneForm(page);
  // The add section stays open after a save (the next default right away).
  if (!(await form.isVisible()))
    await page.getByTestId('route-zones').getByText('Přidat výchozí trasu').click();
  await form.getByLabel('Směr').selectOption(direction);
  await form.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await form.getByLabel('Země').selectOption('CZ');
  await form.getByLabel('Dopravní sazba').selectOption(rate);
  await form.getByLabel('Důvod').fill('výchozí trasa (e2e)');
  await form.getByRole('button', { name: 'Uložit trasu' }).click();
  await expect(form.getByTestId('route-saved')).toContainText('Uloženo: RT-');
}

async function showFor(page: Page, hotelId: string, day = today) {
  await page.goto(`/finance/settings/transport-routes?hotel=${hotelId}&day=${day}`);
  const result = page.getByTestId('route-effective-result');
  return {
    out: result.locator('[data-testid=route-effective-direction][data-direction=OUTBOUND]'),
    back: result.locator('[data-testid=route-effective-direction][data-direction=RETURN]'),
  };
}

test('Dopravní trasy: zone default, one hotel exception, the other hotel on the default; TEST marked', async ({
  page,
}) => {
  await open(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dopravní trasy');
  await addZone(page, 'OUTBOUND', R.live);
  await addZone(page, 'RETURN', R.back);
  const zones = page.getByTestId('route-zones');
  await expect(zones.getByTestId('route-row').filter({ hasText: R.live })).toContainText('Dodání');
  const backRow = zones.getByTestId('route-row').filter({ hasText: R.back });
  await expect(backRow).toContainText('Svoz');
  await expect(backRow.getByText('TEST', { exact: true })).toBeVisible();

  // Hotel A's exception for Dodání: only rates of its site and address are offered.
  await page.getByTestId('route-hotels').getByText('Přidat výjimku hotelu').click();
  const form = page.getByTestId('route-hotel-new');
  await form.getByLabel('Hotel').selectOption(H.a.id);
  const options = await form.getByLabel('Dopravní sazba').locator('option').allTextContents();
  expect(options.some((o) => o.startsWith(R.sk))).toBe(false); // SK is not the hotel's country
  await form.getByLabel('Dopravní sazba').selectOption(R.special);
  await form.getByLabel('Důvod').fill('hotel A jinou službou (e2e)');
  await form.getByRole('button', { name: 'Uložit trasu' }).click();
  await expect(form.getByTestId('route-saved')).toContainText('Uloženo: RT-');
  await expect(page.getByTestId('route-hotels').getByTestId('route-row')).toContainText(H.a.code);

  // What applies: A by its exception (TEST), the return by the default; B by the default.
  const a = await showFor(page, H.a.id);
  await expect(a.out).toHaveAttribute('data-source', 'HOTEL');
  await expect(a.out).toContainText('Výjimka hotelu');
  await expect(a.out).toContainText(R.special);
  await expect(a.out.getByText('TEST', { exact: true })).toBeVisible();
  await expect(a.back).toHaveAttribute('data-source', 'ZONE');
  await expect(a.back).toContainText(R.back);
  const b = await showFor(page, H.b.id);
  await expect(b.out).toHaveAttribute('data-source', 'ZONE');
  await expect(b.out).toContainText('Výchozí trasa');
  await expect(b.out).toContainText(R.live);
});

test('Dopravní trasy: a zone no rate fits says why; a duplicate default is refused', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('route-zones').getByText('Přidat výchozí trasu').click();
  const form = zoneForm(page);
  await form.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await form.getByLabel('Země').selectOption('SK');
  await form.getByLabel('PSČ od (nepovinné)').fill('90000');
  await form.getByLabel('PSČ do (nepovinné)').fill('90099');
  await expect(form.getByTestId('route-no-rate')).toContainText('jiný rozsah PSČ');
  await expect(form.getByRole('button', { name: 'Uložit trasu' })).toBeDisabled();
  // The same zone and direction again: refused by the API, nothing written.
  await form.getByLabel('Země').selectOption('CZ');
  await form.getByLabel('PSČ od (nepovinné)').fill('');
  await form.getByLabel('PSČ do (nepovinné)').fill('');
  await form.getByLabel('Dopravní sazba').selectOption(R.next);
  await form.getByLabel('Důvod').fill('duplicitní (e2e)');
  await form.getByRole('button', { name: 'Uložit trasu' }).click();
  await expect(form.getByRole('alert')).toContainText('už existuje');
});

test('Dopravní trasy: a version from a later day — planned on the row, today unchanged, that day new', async ({
  page,
}) => {
  await open(page);
  const row = page.getByTestId('route-zones').getByTestId('route-row').filter({ hasText: R.live });
  await row.locator('summary').first().click();
  await row.getByText('Zadat novou verzi').click();
  const form = row.getByTestId('route-version-new');
  await form.getByLabel('Dopravní sazba').selectOption(R.next);
  await form.getByLabel('Platí od').fill(later);
  await form.getByLabel('Důvod').fill('nový ceník (e2e)');
  await form.getByRole('button', { name: 'Uložit verzi' }).click();
  await expect(form.getByTestId('route-saved')).toBeVisible();
  await expect(row.getByTestId('route-planned')).toContainText(R.next);
  await expect((await showFor(page, H.b.id)).out).toContainText(R.live);
  await expect((await showFor(page, H.b.id, later)).out).toContainText(R.next);
});

test('Dopravní trasy: desktop and phone widths without horizontal scroll', async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/finance/settings/transport-routes?hotel=${H.a.id}`);
    await expect(page.getByTestId('route-effective-result')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal scroll at ${width}px`).toBeLessThanOrEqual(0);
    if (process.env.AYVO_SHOTS)
      await page.screenshot({
        path: `${process.env.AYVO_SHOTS}/routes-${width}.png`,
        fullPage: true,
      });
  }
});
