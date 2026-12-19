import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finance → Kalkulace nabídky (doc 072) through the real UI and API: the anonymized Stockholm
 * reference (three hotels, Signature, EUR) loaded by the whole-calculation import — incomplete
 * without capacity, holders and transport, then indicative with labelled test estimates; the
 * scenario switch recomputes the same inputs; an edited input clears the result. Nothing stored.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

type Json = Record<string, unknown> & {
  hotels: Record<string, unknown>[];
  estimates: Record<string, unknown>;
};
const reference = JSON.parse(
  readFileSync(
    new URL('../../api/test/fixtures/offer-reference-stockholm.json', import.meta.url),
    'utf8',
  ),
) as Json;
const T = (value: string, source: string) => ({ value, source, status: 'ESTIMATED' });
const complete: Json = {
  ...reference,
  hotels: reference.hotels.map((h) => ({
    ...h,
    transportOutboundEstimate: T('5000', 'syntetický odhad expedice pro test, ne tarif'),
    transportReturnEstimate: T('3000', 'syntetický odhad svozu pro test, ne tarif'),
  })),
  estimates: {
    ...reference.estimates,
    crateCapacity: T('24', 'příklad ze zadání: přepravka po 24 lahvích'),
    crateRoundsInCirculation: T('2', 'předpoklad: přepravky u hotelu a v oběhu'),
    holdersPerRoom: T('1', 'předpoklad: jeden držák na koupelnu'),
    brandingPerHotelCzk: T('0', 'nezadáno – vědomá nula pro test'),
    installationPerRoomCzk: T('0', 'nezadáno – vědomá nula pro test'),
  },
};

async function load(page: Page, data: Json) {
  await page.getByText('Pokročilé: parametry simulace a import').click();
  await page.getByLabel('Import celé kalkulace (JSON)').fill(JSON.stringify(data));
  await page.getByRole('button', { name: 'Načíst' }).click();
  await expect(page.getByLabel('Hotel / skupina 1')).toHaveValue(
    'Referenční hotel A (anonymizováno)',
  );
  await expect(page.getByLabel('Pokojů na hotel 3')).toHaveValue('342');
}

test('Stockholm reference: incomplete, then indicative economics; scenarios switch', async ({
  page,
}) => {
  await page.goto('/finance');
  await page.getByRole('link', { name: 'Kalkulace nabídky' }).first().click();
  await expect(page).toHaveURL(/\/finance\/offer-quote$/);

  // The reference as given: tariff-independent figures, no economics without the missing inputs.
  await load(page, reference);
  await page.getByRole('button', { name: 'Spočítat' }).click();
  const result = page.getByTestId('offer-result');
  await expect(result.getByTestId('offer-trust')).toContainText('Neúplná kalkulace');
  await expect(result.getByTestId('offer-revenue')).toContainText(/35\s113,50/);
  await expect(result.getByTestId('offer-revenue')).toContainText(/421\s362,00/);
  await expect(result.getByTestId('offer-params')).toContainText('Kapacita přepravky');
  await expect(result.getByTestId('offer-warnings')).toContainText('Historická spotřeba');

  // With labelled test estimates: the complete economics at 28.90 EUR (indicative).
  await page.reload();
  await load(page, complete);
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-trust')).toContainText('Orientační kalkulace');
  await expect(result.getByTestId('offer-price')).toContainText(/28,90/);
  await expect(result.getByTestId('offer-result-month')).toContainText(/380\s339,00/);
  await expect(result.getByTestId('offer-margin')).toContainText('44,21 %');
  await expect(result.getByTestId('offer-hotel-results')).toContainText('Obchodní rezerva');
  await expect(result.getByTestId('offer-comparison')).toContainText('Vysoká');
  await page.screenshot({ path: 'test-results/offer-quote-stockholm.png', fullPage: true });

  // Switching the scenario recomputes the same inputs (no form re-entry).
  await page.getByLabel('Vysoká').check();
  await expect(result.getByTestId('offer-trust')).toContainText('Vysoká');
  await expect(result.getByTestId('offer-margin')).not.toContainText('44,21 %');

  // A changed input never leaves the previous result on screen as current.
  await page.getByLabel('Pokojů na hotel 1').fill('460');
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
});
