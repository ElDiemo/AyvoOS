import { expect, test } from '@playwright/test';
import { printedBottles } from './dispatch-setup';
import { filledCrate, labelledCrate, labelingSetup, lotIdOf, receiveStock } from './labeling-setup';

/**
 * Finance → Výsledek AYVO (ADR 0050 §5): the month, three main figures, one completeness line and
 * one short "Doplnit" group — a link to the exact missing rate; transport per direction (ADR 0051);
 * an incomplete result never shows a margin as a number; the breakdown below.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

/** A product of its own, filled this month through the API: its fill has no rate — a sure "Doplnit". */
let product = '';
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const request = context.request;
  const printed = await printedBottles(request, `vysledek-${Date.now()}`, 2);
  const kit = await labelingSetup(request, {
    versionId: printed.versionId,
    capacity: 2,
    productName: 'Mýdlo pro Výsledek (E2E)',
  });
  product = kit.productCode;
  const bottleLot = (await receiveStock(request, 'NEW_BOTTLE', '2'))!;
  const liquidLot = await lotIdOf(
    request,
    kit.liquidCode,
    (await receiveStock(request, kit.liquidCode, '1000'))!,
  );
  await receiveStock(request, kit.pumpCode, '2');
  const crate = await labelledCrate(request, kit, {
    versionId: printed.versionId,
    bottleLotCode: bottleLot,
    urls: printed.urls,
  });
  await filledCrate(request, crate, { liquidLotId: liquidLot, bottleUrls: printed.urls });
  await context.close();
});

test('Výsledek AYVO: three figures, completeness, "Doplnit" with links; transport by direction', async ({
  page,
}) => {
  await page.goto('/finance/result');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Výsledek AYVO');
  const totals = page.getByTestId('result-totals');
  await expect(totals.locator(':scope > div')).toHaveCount(3);
  await expect(page.getByTestId('result-revenue')).toContainText('Výnos bez DPH');
  // Incomplete (the product above has no rate): costs and the operating result are never a number.
  await expect(page.getByTestId('result-costs')).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('result-costs')).toContainText('dílčí součet');
  await expect(page.getByTestId('result-operating')).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('result-operating')).not.toContainText('%');
  await expect(page.getByTestId('result-status')).toContainText('Neúplné – chybí');
  const fill = page.getByTestId('result-fill');
  // Transport by direction from the core's movements (ADR 0051), never the old placeholder.
  await expect(fill.locator('[data-testid=result-fill-item][data-key=TRANSPORT]')).toHaveCount(0);
  const breakdown = page.getByTestId('result-DIRECT');
  await expect(breakdown).toContainText('Doprava tam (předáno dopravci)');
  await expect(breakdown).toContainText('Svoz zpět – bez dokladu přepravy');
  // The product filled above has no rate: its "Doplnit" link — a real click, the URL checked.
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .slice(0, 7);
  const item = fill.locator(`[data-testid=result-fill-item][data-key="${product}"]`);
  await expect(item).toContainText('Zadat sazbu');
  await item.getByRole('link').click();
  await expect(page).toHaveURL(/\/finance\/settings\/cost-rates\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/finance/settings/cost-rates');
  expect(url.searchParams.get('month')).toBe(month);
  expect(url.searchParams.get('rate')).toBe(`FILL_LITRE:${product}`);
  expect(url.hash).toBe(`#rate-FILL_LITRE-${product}`);
  const row = page.locator(`[id="rate-FILL_LITRE-${product}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByTestId('cost-rate-cover-hint')).toBeVisible();
  await expect(row.getByTestId('cost-rate-form')).toBeVisible(); // opened for this row only
  await expect(page.getByTestId('cost-rate-cover-hint')).toHaveCount(1);
  await page.goBack();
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
