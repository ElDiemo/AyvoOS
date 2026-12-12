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
    const row = page.locator(`[id="${href.split('#')[1]}"]`);
    await expect(row).toBeVisible();
    await expect(row.getByTestId('cost-rate-cover-hint')).toBeVisible();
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

test('a missing rate of an EARLIER month: the hint names that month, the date is not changed, the warning goes when it covers; no context on an ordinary visit', async ({
  page,
}) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());
  const d = new Date(`${today.slice(0, 7)}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  const earlier = d.toISOString().slice(0, 7); // "November" when the run is in December
  await page.goto(
    `/finance/settings/cost-rates?month=${earlier}&rate=PROCESSING_PIECE%3AFILLING#rate-PROCESSING_PIECE-FILLING`,
  );
  const row = page.locator('[id="rate-PROCESSING_PIECE-FILLING"]');
  const hint = row.getByTestId('cost-rate-cover-hint');
  await expect(hint).toContainText(
    `nejpozději 1. ${Number(earlier.slice(5))}. ${earlier.slice(0, 4)}`,
  );
  const date = row.getByLabel('Platí od');
  await expect(date).toHaveValue(today); // never changed for the user
  await expect(row.getByTestId('cost-rate-cover-warning')).toBeVisible();
  await date.fill(`${earlier}-01`);
  await expect(row.getByTestId('cost-rate-cover-warning')).toHaveCount(0);
  await row.getByLabel('Částka v CZK bez DPH').fill('2');
  await row.getByLabel('Důvod (zdroj ceny)').fill('doplnění za předchozí měsíc (e2e)');
  await row.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(row).toContainText(`od 1. ${Number(earlier.slice(5))}. ${earlier.slice(0, 4)}`);
  // An ordinary visit: no month context, no hint, the form closed.
  await page.goto('/finance/settings/cost-rates');
  await expect(page.getByTestId('cost-rate-cover-hint')).toHaveCount(0);
});
