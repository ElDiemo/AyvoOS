import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * Nový hotel: the country is chosen by name or ISO code from the existing list (an accessible
 * combobox), the stored value stays the ISO code and the API contract is unchanged. Choosing or
 * changing the country changes nothing else on the form — never the fulfilment site.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const SITE = 'Přerov 1 (CZ-PREROV-01)';

async function openForm(page: Page) {
  await page.goto('/hotels/new');
  const form = page.getByTestId('hotel-form');
  await expect(form).toBeVisible();
  return form;
}

async function fillRest(form: Locator, name: string) {
  await form.getByLabel('Název hotelu').fill(name);
  await form.getByLabel('Obsluhující provozovna').selectOption({ label: SITE });
  await form.getByLabel('Ulice a číslo').fill('Hlavní 1');
  await form.getByLabel('PSČ').fill('100 00');
  await form.getByLabel('Město').fill('Město');
  await form.getByLabel('Kontaktní osoba').fill('Recepce');
  await form.getByLabel('Telefon').fill('+420 600 000 000');
  await form.getByLabel('E-mail').fill('recepce@hotel.test');
}

test('keyboard only: type a name without diacritics, arrows, Enter chooses; Escape goes back', async ({
  page,
}) => {
  const form = await openForm(page);
  const country = form.getByRole('combobox', { name: 'Země' });
  await country.focus();
  await page.keyboard.type('nemec');
  await expect(country).toHaveAttribute('aria-expanded', 'true');
  const list = page.getByRole('listbox');
  await expect(list.getByRole('option')).toHaveText(['Německo (DE)']);
  await page.keyboard.press('Enter'); // chooses — never submits the form
  await expect(page).toHaveURL(/\/hotels\/new$/);
  await expect(country).toHaveValue('Německo (DE)');
  await expect(country).toHaveAttribute('data-value', 'DE');
  await expect(country).toHaveAttribute('aria-expanded', 'false');

  // Typing something else and Escape: back to the chosen country, value unchanged.
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('rak');
  await expect(list.getByRole('option').first()).toHaveText('Rakousko (AT)');
  await page.keyboard.press('Escape');
  await expect(country).toHaveValue('Německo (DE)');
  await expect(country).toHaveAttribute('data-value', 'DE');

  // By ISO code with arrows: "s" lists SK first among the codes; ArrowDown moves on.
  await country.fill('');
  await page.keyboard.type('s');
  const first = await list.getByRole('option').first().textContent();
  await page.keyboard.press('ArrowDown');
  await expect(country).toHaveAttribute(
    'aria-activedescendant',
    (await list.getByRole('option').nth(1).getAttribute('id'))!,
  );
  await page.keyboard.press('Enter');
  const chosen = await country.getAttribute('data-value');
  expect(chosen).toMatch(/^[A-Z]{2}$/);
  expect(await country.inputValue()).not.toBe(first);

  // No match: an empty list with a message, the value is kept.
  await country.fill('xyzzy');
  await expect(list).toContainText('Žádná země neodpovídá');
  await page.keyboard.press('Escape');
  await expect(country).toHaveAttribute('data-value', chosen!);
});

test('a Czech and a foreign hotel: the stored value is the ISO code, shown in the detail', async ({
  page,
}) => {
  for (const [query, code, name] of [
    ['Česko', 'CZ', 'Hotel Země CZ (E2E)'],
    ['švéd', 'SE', 'Hotel Země SE (E2E)'],
  ] as const) {
    const form = await openForm(page);
    await fillRest(form, name);
    const country = form.getByRole('combobox', { name: 'Země' });
    await country.click();
    await page.keyboard.type(query);
    await page.keyboard.press('Enter');
    await expect(country).toHaveAttribute('data-value', code);
    const posted = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/api/admin/hotels'),
    );
    await form.getByRole('button', { name: 'Založit hotel' }).click();
    expect((await posted).postDataJSON().countryCode).toBe(code);
    await expect(page).toHaveURL(/\/hotels\/HT-\d{6}$/);
    await expect(page.getByTestId('hotel-address')).toContainText(code);
  }
});

test('changing the country changes nothing else: the site and every other field stay; no order', async ({
  page,
}) => {
  const form = await openForm(page);
  await fillRest(form, 'Hotel Změna země (E2E)');
  const site = form.getByLabel('Obsluhující provozovna');
  const siteValue = await site.inputValue();
  const before = await form
    .locator('input:not([role=combobox]), select')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  const country = form.getByRole('combobox', { name: 'Země' });
  for (const query of ['nemec', 'rakou', 'polsk']) {
    await country.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type(query);
    await page.keyboard.press('Enter');
  }
  await expect(country).toHaveAttribute('data-value', 'PL');
  expect(await site.inputValue()).toBe(siteValue);
  expect(
    await form
      .locator('input:not([role=combobox]), select')
      .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)),
  ).toEqual(before);
  const posted = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().endsWith('/api/admin/hotels'),
  );
  await form.getByRole('button', { name: 'Založit hotel' }).click();
  const body = (await posted).postDataJSON();
  expect(body.countryCode).toBe('PL');
  expect(body.fulfillmentSiteId).toBe(siteValue);
  await expect(page.getByTestId('hotel-site')).toContainText('CZ-PREROV-01'); // never derived
  await expect(page.getByTestId('hotel-orders')).toContainText('zatím nemá žádnou objednávku');
});

test('an exact ISO code typed by hand is accepted on leaving the field ("cz" → CZ)', async ({
  page,
}) => {
  const form = await openForm(page);
  const country = form.getByRole('combobox', { name: 'Země' });
  await country.fill('cz');
  await form.getByLabel('Kontaktní osoba').focus();
  await expect(country).toHaveAttribute('data-value', 'CZ');
  await expect(country).toHaveValue('Česko (CZ)');
});
