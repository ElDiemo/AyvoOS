import { randomUUID } from 'node:crypto';
import { expect, test, type APIResponse } from '@playwright/test';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): a standalone page, no prospect or hotel. A
 * synthetic national route (IS, a run-unique site) in both directions; the page shows the route
 * as the source, lists the missing settings and never a price while anything is missing.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const tag = randomUUID().slice(0, 6).toUpperCase();
const site = `ZZ-OQW-${tag}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());

async function json<T>(res: APIResponse): Promise<T> {
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as T;
}

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const r = admin.request;
  for (const direction of ['OUTBOUND', 'RETURN'] as const) {
    const { code } = await json<{ code: string }>(
      await r.post('/api/admin/finance/transport-rates', {
        data: {
          requestId: randomUUID(),
          carrier: 'PPL',
          service: `E2E nabídka ${direction} ${tag}`,
          siteCode: site,
          countryCode: 'IS',
          postalFrom: null,
          postalTo: null,
          direction,
          model: 'PER_CRATE',
          palletUnit: null,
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
            reason: 'syntetická sazba (e2e nabídka)',
          },
        },
      }),
    );
    await json(
      await r.post('/api/admin/finance/transport-routes', {
        data: {
          requestId: randomUUID(),
          scope: 'ZONE',
          direction,
          siteCode: site,
          countryCode: 'IS',
          postalFrom: null,
          postalTo: null,
          hotelId: null,
          version: { effectiveFrom: today, rateCode: code, reason: 'celostátní trasa (e2e)' },
        },
      }),
    );
  }
  await admin.close();
});

test('a standalone offer: route as the source, missing settings, no price', async ({ page }) => {
  await page.goto('/finance');
  await page.getByRole('link', { name: 'Kalkulace nabídky' }).first().click();
  await expect(page).toHaveURL(/\/finance\/offer-quote$/);
  await expect(page.getByRole('heading', { name: 'Kalkulace nabídky' })).toBeVisible();

  await page.getByLabel('Počet pokojů').fill('120');
  await page.getByLabel('Země').selectOption('IS');
  await page.getByLabel('Měna nabídky').selectOption('EUR');
  await page.getByLabel('Závozů měsíčně (tam i zpět)').fill('2');
  await page.getByLabel('Provozovna').selectOption(site);
  await page.getByText('Pokročilé: odhad známých ročních objemů').click();
  await page.getByLabel('Kód produktu 1').fill('SYN-NEZNAMY');
  await page.getByLabel('Kusů ročně 1').fill('6000');
  await page.getByLabel('Zdroj odhadu 1').fill('syntetický odhad');
  await page.getByRole('button', { name: 'Spočítat' }).click();

  const result = page.getByTestId('offer-result');
  await expect(result.getByTestId('offer-price-none')).toBeVisible();
  await expect(result.getByTestId('offer-options')).toContainText(`${site} ✓`);
  await expect(result.getByTestId('offer-lines')).toContainText('Doprava tam (plné bedny)');
  const missing = result.getByTestId('offer-missing');
  await expect(missing).toContainText('Normy služby');
  await expect(missing).toContainText('Plánovaná provize cenového profilu AYVO');
  await expect(missing).toContainText('Cílová příspěvková marže');
  await expect(missing).toContainText('Kurz CZK ↔ EUR');
  // Consumption and shipped units are two quantities (shipped needs the crate capacity).
  await expect(result.getByTestId('offer-quantities')).toContainText('spotřeba 500 ks');
  await expect(result.getByTestId('offer-quantities')).toContainText('odeslané kusy neznámé');

  // A changed input never leaves the previous offer on screen as current.
  await page.getByLabel('Počet pokojů').fill('121');
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
});
