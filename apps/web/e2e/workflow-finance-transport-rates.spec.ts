import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5), read only in this cut: lines recorded through
 * the API (synthetic TEST rates) show the version in force, bands, surcharges and "Chybí sazba".
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
const tomorrow = new Date(`${today}T12:00:00Z`);
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const version = (o: Record<string, unknown>) => ({
  effectiveFrom: today,
  source: 'TEST',
  cratePrice: null,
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
  ...o,
});

test('Dopravní sazby: a crate tariff, a pallet tariff with bands, a line without a rate today', async ({
  page,
}) => {
  const post = async (o: Record<string, unknown>) => {
    const res = await page.request.post('/api/admin/finance/transport-rates', {
      data: {
        requestId: randomUUID(),
        carrier: 'PPL',
        siteCode: 'CZ-PREROV-01',
        countryCode: 'CZ',
        postalFrom: null,
        postalTo: null,
        direction: 'OUTBOUND',
        model: 'PER_CRATE',
        palletUnit: null,
        ...o,
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    return ((await res.json()) as { code: string }).code;
  };
  const crate = await post({
    service: 'E2E Parcel CZ',
    version: version({
      cratePrice: '189',
      surcharges: [{ label: 'Palivo', kind: 'PERCENT', value: '10' }],
    }),
  });
  const palletCode = await post({
    service: 'E2E Pallet SE',
    countryCode: 'SE',
    postalFrom: '10000',
    postalTo: '19999',
    model: 'PALLET_BAND',
    palletUnit: 'PER_PALLET',
    version: version({
      cratesPerPallet: 12,
      palletTareKg: '25',
      minChargeableKg: '100',
      chargeableStepKg: '10',
      bands: [{ fromKg: '0', toKg: '300', price: '2500' }],
    }),
  });
  const later = await post({
    service: 'E2E Later',
    direction: 'RETURN',
    version: version({ cratePrice: '99', effectiveFrom: tomorrow.toISOString().slice(0, 10) }),
  });

  await page.goto('/finance/settings/transport-rates');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dopravní sazby');
  const card = (code: string) => page.locator(`[data-code="${code}"]`);
  await expect(card(crate)).toContainText('Cena za bednu: 189,00 CZK');
  await expect(card(crate)).toContainText('TESTOVACÍ ceník – ne produkční cena');
  await expect(card(crate)).toContainText('Palivo 10 %');
  await expect(card(palletCode)).toContainText('SE · PSČ 10000–19999');
  await expect(card(palletCode)).toContainText('Kapacita: 12 beden na paletu');
  await expect(card(palletCode)).toContainText('0–300 kg: 2 500,00 CZK');
  await expect(card(palletCode)).toContainText('minimum 100 kg');
  await expect(card(later)).toContainText('Chybí sazba');
  await expect(page.getByRole('link', { name: 'Dopravní sazby' }).first()).toBeVisible();
});
