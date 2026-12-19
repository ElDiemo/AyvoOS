import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finance → Kalkulace nabídky (doc 072) through the real UI and API, typed into the ordinary
 * fields (no JSON): the anonymized Stockholm reference — three hotels, Signature with recipe
 * #10423 used by two positions, EUR — first incomplete, then indicative with labelled test
 * estimates; an impossible input is refused before computing; 25 EUR compared side by side; the
 * scenario switch recomputes; an edited input clears the result. Nothing stored.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

type Est = { value: string; source: string; status: string };
type Ref = {
  hotels: { name: string; rooms: number; historicalUnitsPerYear: number }[];
  estimates: Record<string, Est> & {
    program: {
      code: string;
      label: string;
      recipes: {
        ref: string;
        label: string;
        price: { amount: string; perLitres: string; source: string };
      }[];
      products: {
        key: string;
        label: string;
        recipeRef: string;
        normsMl: Record<'LOW' | 'MID' | 'PLAN' | 'HIGH', string>;
        normsSource: string;
      }[];
    };
  };
};
const ref = JSON.parse(
  readFileSync(
    new URL('../../api/test/fixtures/offer-reference-stockholm.json', import.meta.url),
    'utf8',
  ),
) as Ref;
const LABEL: Record<string, string> = {
  bottleMl: 'Objem lahve (ml)',
  residualPercent: 'Nevyužitelný zbytek (%)',
  fillLossPercent: 'Ztráty při plnění (%)',
  labourPerExchangeCzk: 'Práce na výměnu (Kč)',
  washingTechPerExchangeCzk: 'Mytí – technologie bez práce (Kč/výměna)',
  damagePerExchangeCzk: 'Poškození a ztráty (Kč/výměna)',
  otherOpsPerRoomMonthCzk: 'Ostatní provoz (Kč/pokoj/měsíc)',
  inboundFreightPerRoomMonthCzk: 'Příchozí doprava (Kč/pokoj/měsíc)',
  hotelFixedMonthCzk: 'Fixní režie hotelu (Kč/měsíc)',
  centralOverheadMonthCzk: 'Centrální režie bez rezervy (Kč/měsíc)',
  commercialReservePercent: 'Obchodní rezerva (% z obratu)',
  commissionPercent: 'Provize (% z obratu)',
  fxCzkPerEur: 'Kurz CZK/EUR',
  bottleCzk: 'Vratná lahev (Kč)',
  pumpCzk: 'Pumpička (Kč)',
  labelCzk: 'Etiketa (Kč)',
  crateCzk: 'Vratná přepravka (Kč)',
  holderCzk: 'Držák (Kč)',
  setsInCirculation: 'Sad lahví v oběhu',
  paybackMonths: 'Horizont návratnosti (měsíce)',
};

async function fillReference(page: Page) {
  for (let i = 0; i < ref.hotels.length; i++) {
    if (i > 0) await page.getByRole('button', { name: 'Přidat hotel' }).click();
    const h = ref.hotels[i]!;
    const n = i + 1;
    await page.getByLabel(`Hotel / skupina ${n}`).fill(h.name);
    await page.getByLabel(`Země ${n}`).selectOption('SE');
    await page.getByLabel(`Město ${n}`).fill('Stockholm');
    await page.getByLabel(`Pokojů na hotel ${n}`).fill(String(h.rooms));
    await page.getByLabel(`Obsazenost % ${n}`).fill('72,2');
    await page.getByLabel(`Hostů na pokoj ${n}`).fill('1,5');
    await page.getByLabel(`Historicky ks/rok ${n}`).fill(String(h.historicalUnitsPerYear));
  }
  await page.getByLabel('Měna nabídky', { exact: true }).selectOption('EUR');
  await page.getByLabel('Cena', { exact: true }).first().selectOption('MANUAL');
  await page.getByLabel('Vlastní cena za pokoj a měsíc').fill('28,90');
  await page.getByLabel('Porovnat ceny (oddělené čárkou)').fill('25.00');

  await page.getByText('Pokročilé: parametry simulace a import').click();
  const p = ref.estimates.program;
  await page.getByLabel('Kód programu').fill(p.code);
  await page.getByLabel('Název programu').fill(p.label);
  for (let i = 0; i < p.recipes.length; i++) {
    if (i > 0) await page.getByRole('button', { name: 'Přidat recepturu' }).click();
    const r = p.recipes[i]!;
    const n = i + 1;
    const rr = (name: string) => page.getByLabel(`${name} (receptura ${n})`, { exact: true });
    await rr('Receptura').fill(r.ref);
    await rr('Název').fill(r.label);
    await rr('Cena').fill(r.price.amount);
    await rr('za litrů').fill(r.price.perLitres);
    await rr('Zdroj').fill(r.price.source);
    await rr('Stav').selectOption('CONFIRMED');
  }
  for (let i = 0; i < p.products.length; i++) {
    if (i > 0) await page.getByRole('button', { name: 'Přidat pozici' }).click();
    const x = p.products[i]!;
    const n = i + 1;
    const pp = (name: string) => page.getByLabel(`${name} (pozice ${n})`, { exact: true });
    await pp('Kód pozice').fill(x.key);
    await pp('Produkt').fill(x.label);
    await pp('Receptura').fill(x.recipeRef);
    for (const s of ['LOW', 'MID', 'PLAN', 'HIGH'] as const) {
      const name = { LOW: 'Nízká', MID: 'Střední', PLAN: 'Plán', HIGH: 'Vysoká' }[s];
      await pp(name).fill(x.normsMl[s]);
    }
    await pp('Zdroj').fill(x.normsSource);
  }
  for (const [key, label] of Object.entries(LABEL)) {
    const e = ref.estimates[key]!;
    await page.getByLabel(label, { exact: true }).fill(e.value);
    await page.getByLabel(`Zdroj ${label}`).fill(e.source);
    await page.getByLabel(`Stav ${label}`).selectOption(e.status);
  }
}

async function completeWithTestEstimates(page: Page) {
  const set = async (label: string, value: string, source: string) => {
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(`Zdroj ${label}`).fill(source);
  };
  await set('Kapacita přepravky (lahví)', '24', 'příklad ze zadání: přepravka po 24');
  await set('Přepravek v oběhu na expedici (×)', '2', 'předpoklad: u hotelu a v oběhu');
  await set('Držáků na pokoj', '1', 'předpoklad: jeden držák na koupelnu');
  await set('Branding na hotel (Kč)', '0', 'nezadáno – vědomá nula pro test');
  await set('Instalace na pokoj (Kč)', '0', 'nezadáno – vědomá nula pro test');
  for (let n = 1; n <= 3; n++) {
    await page.getByLabel(`Expedice ${n}`, { exact: true }).fill('5000');
    await page.getByLabel(`Zdroj Expedice ${n}`).fill('syntetický odhad pro test, ne tarif');
    await page.getByLabel(`Svoz ${n}`, { exact: true }).fill('3000');
    await page.getByLabel(`Zdroj Svoz ${n}`).fill('syntetický odhad pro test, ne tarif');
  }
}

test('Stockholm reference typed into the form: incomplete, then indicative; checks and scenarios', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/finance');
  await page.getByRole('link', { name: 'Kalkulace nabídky' }).first().click();
  await expect(page).toHaveURL(/\/finance\/offer-quote$/);
  await fillReference(page);

  // An impossible input is refused before anything is computed.
  await page.getByLabel('Obsazenost % 1').fill('101');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(page.getByTestId('offer-form').getByRole('alert')).toContainText('Obsazenost');
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
  await page.getByLabel('Obsazenost % 1').fill('72,2');

  // As given: tariff-independent figures, incomplete without capacity, holders and transport.
  await page.getByRole('button', { name: 'Spočítat' }).click();
  const result = page.getByTestId('offer-result');
  await expect(result.getByTestId('offer-trust')).toContainText('Neúplná kalkulace');
  await expect(result.getByTestId('offer-revenue')).toContainText(/35\s113,50/);
  await expect(result.getByTestId('offer-revenue')).toContainText(/421\s362,00/);
  await expect(result.getByTestId('offer-warnings')).toContainText('Historická spotřeba');

  // With labelled test estimates: indicative economics at 28.90 EUR, 25.00 EUR alongside.
  await completeWithTestEstimates(page);
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-trust')).toContainText('Orientační kalkulace');
  await expect(result.getByTestId('offer-price')).toContainText(/28,90/);
  await expect(result.getByTestId('offer-result-month')).toContainText(/380\s339,00/);
  await expect(result.getByTestId('offer-margin')).toContainText('44,21 %');
  await expect(result.getByTestId('offer-comparison')).toContainText(/264\s245,75/);
  await expect(result.getByTestId('offer-hotel-results')).toContainText('Obchodní rezerva');
  await page.screenshot({ path: 'test-results/offer-quote-form-stockholm.png', fullPage: true });

  // Switching the scenario recomputes the same inputs.
  await page.getByLabel('Vysoká', { exact: true }).check();
  await expect(result.getByTestId('offer-trust')).toContainText('Vysoká');
  await expect(result.getByTestId('offer-margin')).not.toContainText('44,21 %');

  // A changed input never leaves the previous result on screen as current.
  await page.getByLabel('Pokojů na hotel 1').fill('460');
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
});
