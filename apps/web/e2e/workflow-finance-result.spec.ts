import { expect, test } from '@playwright/test';

/**
 * Finance → Výsledek AYVO (ADR 0050 §5): the month's result reads, every amount with its origin;
 * transport has no rates yet and is shown as not available — the result says it is incomplete.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

test('Výsledek AYVO: totals, origins and an honest "incomplete" (transport not available)', async ({
  page,
}) => {
  await page.goto('/finance/result');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Výsledek AYVO');
  await expect(page.getByTestId('result-totals')).toContainText('Provozní výsledek');
  await expect(page.getByTestId('result-flags')).toContainText('NEÚPLNÝ');
  const transport = page.locator('[data-testid=result-line][data-key=TRANSPORT]');
  await expect(transport).toContainText('Nedostupné');
  await expect(page.getByTestId('result-REVENUE')).toContainText('fakturováno');
  // Incomplete (transport has no rates): no operating result or % as a number — "Neúplné".
  for (const label of ['Provozní výsledek', 'Provozní výsledek v % výnosu', 'Příspěvek']) {
    const tile = page
      .getByTestId('result-total')
      .filter({ has: page.getByText(label, { exact: true }) });
    await expect(tile).toHaveAttribute('data-unknown', 'true');
    await expect(tile).toContainText('Neúplné');
  }
  await expect(
    page
      .getByTestId('result-total')
      .filter({ has: page.getByText('Přímé náklady', { exact: true }) }),
  ).toContainText('Dostupné částky (neúplné)');
  // Another month through the filter (keyboard).
  await page.getByLabel('Měsíc').fill('2001-01');
  await page.getByLabel('Měsíc').press('Enter');
  await expect(page).toHaveURL(/month=2001-01/);
  await expect(page.getByTestId('result-totals')).toContainText('0,00 CZK'); // revenue
  await expect(page.getByRole('link', { name: 'Výsledek AYVO' }).first()).toBeVisible();
});
