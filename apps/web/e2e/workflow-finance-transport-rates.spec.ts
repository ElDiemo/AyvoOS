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

test('Dopravní sazby: entering a crate line and a pallet line by the form, then a new version', async ({
  page,
}) => {
  await page.goto('/finance/settings/transport-rates');
  const box = page.getByTestId('transport-rate-create');
  await box.getByText('Přidat dopravní sazbu').click();
  const form = box.getByTestId('transport-rate-new');
  const service = `E2E Formulář ${randomUUID().slice(0, 4)}`;
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill(service);
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('cz-prerov-01');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('189,50');
  await form.getByRole('button', { name: '+ Přidat příplatek' }).click();
  const surcharge = form.getByTestId('transport-surcharge-row').first();
  await surcharge.getByLabel('Příplatek').fill('Palivo');
  await surcharge.getByLabel('Hodnota (% nebo CZK)').fill('10');
  await form.getByLabel('Důvod (zdroj ceny)').fill('nabídka (e2e, fiktivní)');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  await expect(form.getByText('Uloženo.')).toBeVisible();
  const card = page.getByTestId('transport-rate').filter({ hasText: service });
  await expect(card).toContainText('Cena za bednu: 189,50 CZK');
  await expect(card).toContainText('CZ-PREROV-01');
  await expect(card).toContainText('Palivo 10 %');

  // A new version of that line from a later day: today unchanged, history 2.
  await card.getByText('Zadat novou verzi').click();
  const next = card.getByTestId('transport-version-new');
  const later = new Date();
  later.setUTCDate(later.getUTCDate() + 30);
  await next.getByLabel('Platí od').fill(later.toISOString().slice(0, 10));
  await next.getByLabel('Cena za bednu (CZK bez DPH)').fill('199');
  await next.getByLabel('Důvod (zdroj ceny)').fill('nový ceník (e2e)');
  await next.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(card).toContainText('Historie verzí (2)');
  await expect(card).toContainText('Cena za bednu: 189,50 CZK');

  // A pallet line: capacity, tare, rules and bands by the form.
  await page.goto('/finance/settings/transport-rates');
  await box.getByText('Přidat dopravní sazbu').click();
  const palletService = `E2E Paleta ${randomUUID().slice(0, 4)}`;
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill(palletService);
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('CZ-PREROV-01');
  await form.getByRole('combobox', { name: /^Země/ }).selectOption('SE');
  await form.getByRole('combobox', { name: /^Cena/ }).selectOption('PALLET_BAND');
  await form.getByLabel('Beden na paletu (doložená kapacita)').fill('12');
  await form.getByLabel('Tara palety (kg)').fill('25');
  await form.getByLabel('Minimum účtovaných kg (nepovinné)').fill('100');
  const band = form.getByTestId('transport-band-row').first();
  await band.getByLabel('Do kg').fill('300');
  await band.getByLabel('Cena (CZK bez DPH)').fill('2500');
  await form.getByLabel('Důvod (zdroj ceny)').fill('nabídka (e2e, fiktivní)');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  const pallet = page.getByTestId('transport-rate').filter({ hasText: palletService });
  await expect(pallet).toContainText('Kapacita: 12 beden na paletu');
  await expect(pallet).toContainText('0–300 kg: 2 500,00 CZK');

  // A volumetric rule without the height: the field is marked and nothing is sent.
  await page.goto('/finance/settings/transport-rates');
  await box.getByText('Přidat dopravní sazbu').click();
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill('E2E objem bez výšky');
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('CZ-PREROV-01');
  await form.getByRole('combobox', { name: /^Cena/ }).selectOption('PALLET_BAND');
  await form.getByLabel('Beden na paletu (doložená kapacita)').fill('12');
  await form.getByLabel('Délka palety (mm)').fill('1200');
  await form.getByLabel('Šířka palety (mm)').fill('800');
  await form.getByLabel('Objemová hmotnost (kg/m³, nepovinné)').fill('250');
  await expect(form.getByLabel('Výška palety (mm)')).toHaveAttribute('aria-invalid', 'true');
  await form.getByTestId('transport-band-row').first().getByLabel('Do kg').fill('300');
  await form.getByTestId('transport-band-row').first().getByLabel('Cena (CZK bez DPH)').fill('1');
  await form.getByLabel('Důvod (zdroj ceny)').fill('chyba');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  await expect(form.getByRole('alert')).toContainText('celou paletu');
  await expect(
    page.getByTestId('transport-rate').filter({ hasText: 'E2E objem bez výšky' }),
  ).toHaveCount(0);

  // A wrong number is refused in the form, nothing sent.
  await page.goto('/finance/settings/transport-rates');
  await box.getByText('Přidat dopravní sazbu').click();
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill('E2E chyba');
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('CZ-PREROV-01');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('1,23456');
  await form.getByLabel('Důvod (zdroj ceny)').fill('chyba');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  await expect(form.getByRole('alert')).toContainText('Cena za bednu');
  await expect(page.getByTestId('transport-rate').filter({ hasText: 'E2E chyba' })).toHaveCount(0);
});
