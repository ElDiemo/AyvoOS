import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5): lines recorded through the API (synthetic
 * TEST rates, only in the e2e database) in a compact list grouped by country; a row opens the
 * version in force, bands, surcharges, history and "Chybí sazba".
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
  await expect(form.getByTestId('transport-rate-saved')).toContainText('Uloženo jako TR-');
  const card = page.getByTestId('transport-rate').filter({ hasText: service });
  await expect(card).toContainText('Cena za bednu: 189,50 CZK');
  await expect(card).toContainText('CZ-PREROV-01');
  await expect(card).toContainText('Palivo 10 %');

  // A new version of that line from a later day: today unchanged, history 2.
  await card.getByTestId('transport-rate-row').click();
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

test('Dopravní sazby: 12 countries, two carriers, both directions — filter, groups, keyboard, phone, the new line', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const tag = `E2E Seznam ${randomUUID().slice(0, 4)}`;
  const countries = ['AT', 'BE', 'DK', 'EE', 'FI', 'FR', 'HU', 'IT', 'LT', 'NL', 'PL', 'SK'];
  const codes = new Map<string, string>();
  for (const [i, country] of countries.entries()) {
    for (const [carrier, direction] of [
      ['PPL', 'OUTBOUND'],
      ['GEIS', 'RETURN'],
    ] as const) {
      const pallet = carrier === 'GEIS' && i % 3 === 0;
      const res = await page.request.post('/api/admin/finance/transport-rates', {
        data: {
          requestId: randomUUID(),
          carrier,
          service: `${tag} ${carrier} ${country}`,
          siteCode: i % 2 === 0 ? 'CZ-PREROV-01' : 'E2E-DE',
          countryCode: country,
          postalFrom: null,
          postalTo: null,
          direction,
          model: pallet ? 'PALLET_BAND' : 'PER_CRATE',
          palletUnit: pallet ? 'PER_PALLET' : null,
          version: pallet
            ? version({
                cratesPerPallet: 12,
                bands: [
                  { fromKg: '0', toKg: '300', price: '2500' },
                  { fromKg: '300.01', toKg: '600', price: '3900' },
                ],
              })
            : version({ cratePrice: String(100 + i) }),
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      codes.set(`${carrier}-${country}`, ((await res.json()) as { code: string }).code);
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  // Search: only these lines, grouped by the 12 countries, two per country, all countries default.
  await page.goto(`/finance/settings/transport-rates?q=${encodeURIComponent(tag)}`);
  const filter = page.getByTestId('transport-rate-filter');
  await expect(filter.getByLabel('Země')).toHaveValue('');
  await expect(page.getByTestId('transport-country')).toHaveCount(12);
  for (const c of countries) {
    const group = page.locator(`[data-testid="transport-country"][data-country="${c}"]`);
    await expect(group.getByRole('heading', { level: 2 })).toContainText('2 sazby');
    await expect(group.getByTestId('transport-rate')).toHaveCount(2);
  }
  // A compact row: the crate price, TEST, direction; nothing of the detail opened.
  const ppl = page.locator(`[data-code="${codes.get('PPL-FI')}"]`);
  await expect(ppl.getByTestId('transport-rate-row')).toContainText('Dodání');
  await expect(ppl.getByTestId('transport-rate-price')).toHaveText('104,00 CZK');
  await expect(ppl.getByTestId('transport-rate-state')).toHaveText('TEST');
  await expect(ppl.getByText('Cena za bednu: 104,00 CZK')).toBeHidden();
  const geisPallet = page.locator(`[data-code="${codes.get('GEIS-AT')}"]`);
  await expect(geisPallet.getByTestId('transport-rate-price')).toHaveText('Paleta · 2 pásma');
  await expect(geisPallet.getByTestId('transport-rate-row')).toContainText('Svoz');

  // Keyboard: the row opens with Enter (bands, history, new version), closes again.
  await geisPallet.getByTestId('transport-rate-row').focus();
  await page.keyboard.press('Enter');
  await expect(geisPallet).toHaveAttribute('open', '');
  await expect(geisPallet.getByText('300,01–600 kg: 3 900,00 CZK')).toBeVisible();
  await expect(geisPallet.getByText('Zadat novou verzi')).toBeVisible();
  await expect(geisPallet.getByText('Historie verzí (1)')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(geisPallet).not.toHaveAttribute('open', '');

  // Filters by keyboard: country, carrier, direction, site (two sites here) — in the URL.
  await filter.getByLabel('Země').selectOption('FI');
  await filter.getByLabel('Dopravce').selectOption('GEIS');
  await filter.getByLabel('Směr').selectOption('RETURN');
  await filter.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await filter.getByLabel('Hledat službu nebo kód').press('Enter');
  await expect(page).toHaveURL(/country=FI.*carrier=GEIS.*direction=RETURN.*site=CZ-PREROV-01/);
  await expect(page.getByTestId('transport-rate')).toHaveCount(1);
  await expect(page.getByTestId('transport-rate')).toHaveAttribute(
    'data-code',
    codes.get('GEIS-FI')!,
  );
  await expect(page.getByTestId('transport-rate-shown')).toContainText('Zobrazeno 1 z');
  await filter.getByLabel('Směr').selectOption('OUTBOUND');
  await filter.getByRole('button', { name: 'Filtrovat' }).click();
  await expect(page.getByText('Filtru neodpovídá žádná sazba.')).toBeVisible();

  // A new line while a filter hides it: the confirmation leads to its opened row.
  await page.getByTestId('transport-rate-create').getByText('Přidat dopravní sazbu').click();
  const form = page.getByTestId('transport-rate-new');
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill(`${tag} nová`);
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('CZ-PREROV-01');
  await form.getByRole('combobox', { name: /^Země/ }).selectOption('NO');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('321');
  await form.getByLabel('Důvod (zdroj ceny)').fill('nabídka (e2e, fiktivní)');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  const saved = form.getByTestId('transport-rate-saved');
  await expect(saved).toContainText('Uloženo jako TR-');
  const newCode = /TR-\d+/.exec((await saved.textContent()) ?? '')![0];
  await saved.getByRole('link', { name: 'Zobrazit v seznamu' }).click();
  await expect(page).toHaveURL(new RegExp(`open=${newCode}#rate-${newCode}$`));
  const fresh = page.locator(`[data-code="${newCode}"]`);
  await expect(fresh).toHaveAttribute('open', '');
  await expect(fresh.getByText('Cena za bednu: 321,00 CZK')).toBeInViewport();

  // A repeated parameter counts once (its first value) — the page never fails on ?q=a&q=b.
  await page.goto(
    `/finance/settings/transport-rates?q=${encodeURIComponent(tag)}&q=nic&country=FI&country=AT&carrier=GEIS&carrier=PPL`,
  );
  await expect(filter.getByLabel('Hledat službu nebo kód')).toHaveValue(tag);
  await expect(filter.getByLabel('Země')).toHaveValue('FI');
  await expect(page.getByTestId('transport-rate')).toHaveCount(1);
  await expect(page.getByTestId('transport-rate')).toHaveAttribute(
    'data-code',
    codes.get('GEIS-FI')!,
  );

  // Laptop widths with the sidebar: every cell of a row stays inside its country section
  // (the section clips its overflow, so the page's own scroll width would not show it).
  for (const width of [1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/finance/settings/transport-rates?q=${encodeURIComponent(tag)}`);
    const outside = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="transport-country"]')].flatMap((section) => {
        const box = section.getBoundingClientRect();
        return [...section.querySelectorAll('summary > span')]
          .map((cell) => cell.getBoundingClientRect())
          .filter((c) => c.width > 0 && (c.right > box.right + 0.5 || c.left < box.left - 0.5))
          .map((c) => `${Math.round(c.left)}–${Math.round(c.right)} of ${Math.round(box.right)}`);
      }),
    );
    expect(outside, `cells outside their section at ${width}px`).toEqual([]);
    // Columns only where they fit (1024 with the sidebar: stacked lines).
    await expect(ppl.getByTestId('transport-rate-row')).toHaveCSS(
      'display',
      width === 1024 ? 'flex' : 'grid',
    );
    const state = ppl.getByTestId('transport-rate-state');
    await state.scrollIntoViewIfNeeded();
    await expect(state).toBeInViewport({ ratio: 1 });
    await expect(state).toHaveText('TEST');
  }

  // Phone 390 and 320: no horizontal scroll, the rows and the filter still usable.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/finance/settings/transport-rates?q=${encodeURIComponent(tag)}`);
    await expect(page.getByTestId('transport-country')).toHaveCount(13);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal scroll at ${width}px`).toBeLessThanOrEqual(0);
    await ppl.getByTestId('transport-rate-row').click();
    await expect(ppl.getByText('Cena za bednu: 104,00 CZK')).toBeVisible();
  }
});

test('Dopravní sazby: switching PPL → Geis → PPL keeps the shared fields and never carries a price over', async ({
  page,
}) => {
  await page.goto('/finance/settings/transport-rates');
  await page.getByTestId('transport-rate-create').getByText('Přidat dopravní sazbu').click();
  const form = page.getByTestId('transport-rate-new');
  const carrier = form.getByRole('combobox', { name: 'Dopravce' });
  const model = form.getByRole('combobox', { name: /^Cena/ });
  const later = new Date();
  later.setUTCDate(later.getUTCDate() + 10);
  const from = later.toISOString().slice(0, 10);

  // PPL: a crate price by default; shared fields and the PPL draft filled.
  await expect(model).toHaveValue('PER_CRATE');
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('E2E-DE');
  await form.getByRole('combobox', { name: /^Země/ }).selectOption('AT');
  await form.getByRole('combobox', { name: 'Směr' }).selectOption('RETURN');
  await form.getByLabel('Platí od').fill(from);
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill('PPL Parcel AT');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('189');
  await form.getByRole('button', { name: '+ Přidat příplatek' }).click();
  await form.getByTestId('transport-surcharge-row').first().getByLabel('Příplatek').fill('Palivo');

  // Geis: pallet and bands by default, its own empty draft; the shared fields stay.
  await carrier.selectOption('GEIS');
  await expect(model).toHaveValue('PALLET_BAND');
  await expect(form.getByLabel('Beden na paletu (doložená kapacita)')).toBeVisible();
  await expect(form.getByTestId('transport-band-row')).toHaveCount(1);
  await expect(form.getByLabel('Cena za bednu (CZK bez DPH)')).toHaveCount(0);
  await expect(form.getByTestId('transport-surcharge-row')).toHaveCount(0);
  await expect(form.getByLabel('Služba (např. PPL Parcel CZ Business)')).toHaveValue('');
  await expect(form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)')).toHaveValue('E2E-DE');
  await expect(form.getByRole('combobox', { name: /^Země/ })).toHaveValue('AT');
  await expect(form.getByRole('combobox', { name: 'Směr' })).toHaveValue('RETURN');
  await expect(form.getByLabel('Platí od')).toHaveValue(from);
  // The user may still change the model; a crate price typed for Geis stays Geis's.
  await model.selectOption('PER_CRATE');
  await expect(form.getByLabel('Cena za bednu (CZK bez DPH)')).toHaveValue('');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('777');

  // Back to PPL: its own draft (189, the surcharge), not Geis's 777; shared fields unchanged.
  await carrier.selectOption('PPL');
  await expect(model).toHaveValue('PER_CRATE');
  await expect(form.getByLabel('Cena za bednu (CZK bez DPH)')).toHaveValue('189');
  await expect(form.getByTestId('transport-surcharge-row')).toHaveCount(1);
  await expect(form.getByLabel('Služba (např. PPL Parcel CZ Business)')).toHaveValue(
    'PPL Parcel AT',
  );
  await expect(form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)')).toHaveValue('E2E-DE');
  await expect(form.getByLabel('Platí od')).toHaveValue(from);
  await carrier.selectOption('GEIS');
  await expect(form.getByLabel('Cena za bednu (CZK bez DPH)')).toHaveValue('777');
});

test('Dopravní sazby: saving a Geis line keeps the PPL draft typed before it', async ({ page }) => {
  await page.goto('/finance/settings/transport-rates');
  await page.getByTestId('transport-rate-create').getByText('Přidat dopravní sazbu').click();
  const form = page.getByTestId('transport-rate-new');
  const carrier = form.getByRole('combobox', { name: 'Dopravce' });
  const service = `E2E Geis ${randomUUID().slice(0, 4)}`;

  // PPL started, not saved.
  await form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)').fill('CZ-PREROV-01');
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill('PPL rozepsaná');
  await form.getByLabel('Cena za bednu (CZK bez DPH)').fill('188');

  // Geis filled and saved.
  await carrier.selectOption('GEIS');
  await form.getByLabel('Služba (např. PPL Parcel CZ Business)').fill(service);
  await form.getByLabel('Beden na paletu (doložená kapacita)').fill('12');
  const band = form.getByTestId('transport-band-row').first();
  await band.getByLabel('Do kg').fill('300');
  await band.getByLabel('Cena (CZK bez DPH)').fill('2500');
  await form.getByLabel('Důvod (zdroj ceny)').fill('nabídka (e2e, fiktivní)');
  await form.getByRole('button', { name: 'Uložit dopravní sazbu' }).click();
  await expect(form.getByTestId('transport-rate-saved')).toContainText('Uloženo jako TR-');
  await expect(page.getByTestId('transport-rate').filter({ hasText: service })).toHaveCount(1);

  // Geis is clean again; PPL still has its own draft.
  await expect(form.getByLabel('Služba (např. PPL Parcel CZ Business)')).toHaveValue('');
  await expect(form.getByLabel('Beden na paletu (doložená kapacita)')).toHaveValue('');
  await carrier.selectOption('PPL');
  await expect(form.getByLabel('Služba (např. PPL Parcel CZ Business)')).toHaveValue(
    'PPL rozepsaná',
  );
  await expect(form.getByLabel('Cena za bednu (CZK bez DPH)')).toHaveValue('188');
  await expect(form.getByLabel('Provozovna (kód, např. CZ-PREROV-01)')).toHaveValue('CZ-PREROV-01');
});
