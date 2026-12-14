import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

/**
 * Finance → Nastavení → Nákladové sazby (ADR 0050): a new active product of the catalogue is listed
 * at once as "Chybí cena"; an ADMIN records a rate with the keyboard and it applies from its day.
 * Synthetic data only.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

test('a new product is "Chybí cena" until a rate is recorded; the rate shows with its day and history', async ({
  page,
}) => {
  const code = `P-E2E-CR-${randomUUID().slice(0, 6).toUpperCase()}`;
  const made = await page.request.post('/api/admin/catalog/products', {
    data: {
      requestId: randomUUID(),
      code,
      name: `Mýdlo nákladové sazby ${code} (fiktivní)`,
      categoryCode: 'HAND_SOAP',
      nominalQuantity: '330',
      nominalUnitCode: 'ml',
      reason: 'e2e nákladové sazby',
    },
  });
  expect(made.status(), await made.text()).toBe(201);

  await page.goto('/finance/settings/cost-rates');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nákladové sazby');
  const row = page.locator(`[data-testid=cost-rate-row][data-subject="${code}"]`);
  await expect(row).toContainText('Chybí cena');
  await expect(page.getByTestId('cost-rates-missing')).toContainText('nikdy nepočítá jako nula');

  await row.getByText('Zadat novou sazbu').click();
  const form = row.getByTestId('cost-rate-form');
  await form.getByLabel('Částka v CZK bez DPH').fill('12,3456');
  await form.getByLabel('Důvod (zdroj ceny)').fill('nabídka dodavatele (fiktivní)');
  await form.getByLabel('Důvod (zdroj ceny)').press('Enter');
  await expect(row).toContainText('Platí');
  await expect(row).toContainText('12,3456 CZK za litr');
  await expect(row).not.toContainText('Chybí cena');
  await expect(row.getByText('Historie (1)')).toBeVisible();

  // A wrong amount is refused in the form, nothing sent (the section stays open after saving).
  if (!(await form.isVisible())) await row.getByText('Zadat novou sazbu').click();
  await form.getByLabel('Částka v CZK bez DPH').fill('1,23456');
  await form.getByLabel('Důvod (zdroj ceny)').fill('chyba');
  await form.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(form.getByRole('alert')).toContainText('nejvýše 4 desetinnými místy');
  await expect(row.getByText('Historie (1)')).toBeVisible();

  // Overhead: a named item (rent) in one block, the firm's monthly sum shown once.
  const overhead = page.getByTestId('cost-rates-OVERHEAD_MONTH');
  await overhead.getByText('Přidat položku režie').click();
  const item = overhead.getByTestId('overhead-new');
  const name = `Nájem E2E ${randomUUID().slice(0, 4)}`;
  await item.getByLabel('Název položky (např. Nájem, Účetní)').fill(name);
  await item.getByLabel('Částka v CZK bez DPH').fill('60000');
  await item.getByLabel('Důvod (zdroj ceny)').fill('nájemní smlouva (fiktivní)');
  await item.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(overhead.locator('[data-testid=cost-rate-row]', { hasText: name })).toContainText(
    '60 000,00 CZK za měsíc',
  );
  await expect(page.getByTestId('overhead-total')).toContainText('Režie AYVO celkem');

  // Navigation: the view is in Finance → Nastavení.
  await expect(page.getByRole('link', { name: 'Nákladové sazby' }).first()).toBeVisible();
});
