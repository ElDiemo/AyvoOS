import { expect, test } from '@playwright/test';

/**
 * Finance → Výsledek AYVO (ADR 0050 §5): the month, three main figures, one completeness line and
 * one short "Doplnit" group — a link to the exact missing rate, transport as not available without
 * a link; an incomplete result never shows a margin as a number; the breakdown below.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

test('Výsledek AYVO: three figures, completeness, "Doplnit" with links; transport without a link', async ({
  page,
}) => {
  await page.goto('/finance/result');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Výsledek AYVO');
  const totals = page.getByTestId('result-totals');
  await expect(totals.locator(':scope > div')).toHaveCount(3);
  await expect(page.getByTestId('result-revenue')).toContainText('Výnos bez DPH');
  // Incomplete (transport has no rates): costs and the operating result are never a number.
  await expect(page.getByTestId('result-costs')).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('result-costs')).toContainText('dílčí součet');
  await expect(page.getByTestId('result-operating')).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('result-operating')).not.toContainText('%');
  await expect(page.getByTestId('result-status')).toContainText('Neúplné – chybí');
  const fill = page.getByTestId('result-fill');
  const transport = fill.locator('[data-testid=result-fill-item][data-key=TRANSPORT]');
  await expect(transport).toContainText('dopravní sazby zatím nejsou k dispozici');
  await expect(transport.getByRole('link')).toHaveCount(0);
  // A missing rate (if this month measured anything) links to its exact row.
  const rateLink = fill.getByRole('link').first();
  if ((await fill.getByRole('link').count()) > 0) {
    const href = (await rateLink.getAttribute('href'))!;
    expect(href).toMatch(
      /^\/finance\/settings\/cost-rates#rate-(FILL_LITRE|COMPONENT_PIECE|PROCESSING_PIECE)-/,
    );
    await rateLink.click();
    await expect(page).toHaveURL(/\/finance\/settings\/cost-rates#rate-/);
    await expect(page.locator(`[id="${href.split('#')[1]}"]`)).toBeVisible();
    await page.goBack();
  }
  await expect(page.getByTestId('result-breakdown')).toContainText('Rozpis');
  // Another month through the filter (keyboard).
  await page.getByLabel('Měsíc').fill('2001-01');
  await page.getByLabel('Měsíc').press('Enter');
  await expect(page).toHaveURL(/month=2001-01/);
  await expect(page.getByTestId('result-revenue')).toContainText('0,00 CZK');
  await expect(page.getByRole('link', { name: 'Výsledek AYVO' }).first()).toBeVisible();
});
