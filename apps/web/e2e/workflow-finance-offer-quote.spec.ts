import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Finance → Kalkulace nabídky (doc 072) through the real UI and API, typed into the ordinary
 * fields (no JSON): the anonymized Stockholm reference — three hotels, Signature with recipe
 * #10423 used by two positions, EUR — first incomplete, then indicative with labelled test
 * estimates; an impossible input is refused before computing; 25 EUR compared side by side; the
 * scenario switch recomputes; an edited input clears the result. Nothing stored.
 * The simple start (owner 2026-12-21): the basics, the next step, the SIMULACE demo, reset and
 * the page at 1280, 390 and 320 px.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

/** Opens Pokročilé and exactly the named groups of it (never closes one). */
async function openGroups(page: Page, ...keys: string[]) {
  const adv = page.getByTestId('offer-advanced');
  if ((await adv.getAttribute('open')) === null) await adv.locator(':scope > summary').click();
  for (const key of keys) {
    const g = page.getByTestId(`offer-group-${key}`);
    if ((await g.getAttribute('open')) === null) await g.locator(':scope > summary').click();
  }
}
async function openOptions(page: Page) {
  const o = page.getByTestId('offer-options');
  if ((await o.getAttribute('open')) === null) await o.locator(':scope > summary').click();
}
async function openDetail(page: Page, n: number) {
  const b = page.getByRole('button', { name: `Detail ${n}`, exact: true });
  if (await b.count()) await b.click();
}
const ALL_GROUPS = ['program', 'bottles', 'ops', 'equipment', 'commercial', 'transport'];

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
    await page.getByLabel(`Název (nepovinný) ${n}`).fill(h.name);
    await page.getByLabel(`Země ${n}`).selectOption('SE');
    await page.getByLabel(`Pokojů ${n}`).fill(String(h.rooms));
    await page.getByLabel(`Závozů měsíčně ${n}`).selectOption('1');
    await openDetail(page, n);
    await page.getByLabel(`Město ${n}`).fill('Stockholm');
    await page.getByLabel(`Obsazenost % ${n}`).fill('72,2');
    await page.getByLabel(`Hostů na pokoj ${n}`).fill('1,5');
    await page.getByLabel(`Historicky ks/rok ${n}`).fill(String(h.historicalUnitsPerYear));
  }
  await page.getByLabel('Měna nabídky', { exact: true }).selectOption('EUR');
  await page.getByLabel('Vlastní cena', { exact: true }).check();
  await page.getByLabel('Vlastní cena za pokoj a měsíc').fill('28,90');
  await openOptions(page);
  await page.getByLabel('Porovnat ceny (oddělené čárkou)').fill('25.00');

  await openGroups(page, ...ALL_GROUPS);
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
  // A synthetic test variant of doc 072's worked example, not a real crate (those hold 40, ADR 0021).
  await set('Kapacita přepravky (lahví)', '24', 'syntetická varianta testu, ne skutečná přepravka');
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

  // Labour by capacity (method B) and working capital, typed into the advanced fields.
  await page.getByLabel('Plán', { exact: true }).check();
  await openGroups(page, 'labour', 'wc');
  await page.getByLabel('Metoda práce', { exact: true }).selectOption('CAPACITY');
  const minutes: Record<string, string> = {
    'Příjem vratek': '0.2',
    'Třídění a kontrola': '0.2',
    'Obsluha mytí': '0.3',
    Plnění: '0.5',
    Kompletace: '0.3',
    Etiketování: '0.1',
    Balení: '0.2',
    Expedice: '0.2',
  };
  for (const [name, v] of Object.entries(minutes))
    await page.getByLabel(`${name} (min/výměna)`, { exact: true }).fill(v);
  const labour: Record<string, string> = {
    'Podíl majitele (%)': '100',
    'Podíl zaměstnanců (%)': '0',
    'Podíl externistů (%)': '0',
    'Hodina majitele – náhrada zaměstnancem (Kč/h)': '300',
    'Hodin na úvazek měsíčně': '160',
    'Dostupná kapacita (FTE)': '2',
  };
  for (const [name, v] of Object.entries(labour))
    await page.getByLabel(name, { exact: true }).fill(v);
  await page.getByLabel('Splatnost dodavatelů (dny)', { exact: true }).fill('30');
  await page.getByLabel('Splatnost odběratele (dny)', { exact: true }).fill('30');
  await page.getByLabel('Zásoba kosmetiky (dny)', { exact: true }).fill('30');
  await page.getByLabel('Provozní rezerva (Kč)', { exact: true }).fill('100000');
  // A typo in a share is refused before computing (no exception), then the fix computes; a Czech
  // decimal comma is accepted and summed exactly.
  await page.getByLabel('Podíl majitele (%)', { exact: true }).fill('20a');
  await page.getByLabel('Podíl zaměstnanců (%)', { exact: true }).fill('80');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(page.getByTestId('offer-form').getByRole('alert')).toContainText(
    'Zkontrolujte vstupy',
  );
  await expect(result).toHaveCount(0);
  await page.getByLabel('Podíl majitele (%)', { exact: true }).fill('100,0');
  await page.getByLabel('Podíl zaměstnanců (%)', { exact: true }).fill('0');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(page.getByTestId('offer-form').getByRole('alert')).toHaveCount(0);
  await expect(result.getByTestId('offer-labour')).toContainText('161,7');
  await expect(result.getByTestId('offer-labour')).toContainText('1,01');
  await expect(result.getByTestId('offer-labour')).toContainText('50,5 %');
  await expect(result.getByTestId('offer-operating-cash')).not.toContainText('nedostupné');
  await expect(result.getByTestId('offer-paid-costs')).not.toContainText('nedostupné');
  await expect(result.getByTestId('offer-cash-before')).not.toContainText('nedostupné');
  await expect(result.getByTestId('offer-cash-assumptions')).toContainText('ne maximum');
  await expect(result.getByTestId('offer-simulation').locator('tbody tr')).toHaveCount(12);
  await page.screenshot({ path: 'test-results/offer-quote-p1-labour.png', fullPage: true });
  // Capacity (information only): 2 FTE cover 161,7 h; 1 FTE of 160 h leaves 1,712 h to cover.
  await expect(result.getByTestId('offer-labour-hint')).toContainText('podle využitých hodin');
  await expect(result.getByTestId('offer-warnings')).not.toContainText('Kapacita práce nestačí');
  const before = await result.getByTestId('offer-margin').textContent();
  await page.getByLabel('Dostupná kapacita (FTE)', { exact: true }).fill('1');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-warnings')).toContainText(
    'Kapacita práce nestačí: potřeba 161,712 h měsíčně, dostupné celkem 160 h, chybí 1,712 h.',
  );
  await expect(result.getByTestId('offer-labour')).toContainText('101,1 %');
  await expect(result.getByTestId('offer-margin')).toHaveText(before!);
  await page.screenshot({ path: 'test-results/offer-quote-capacity-warning.png', fullPage: true });
  // The same work by one paid employee instead of the owner (simulation): paid, not owner's.
  await page.getByLabel('Podíl majitele (%)', { exact: true }).fill('0');
  await page.getByLabel('Podíl zaměstnanců (%)', { exact: true }).fill('100');
  await page.getByLabel('Hodinový náklad zaměstnance (Kč/h)', { exact: true }).fill('400');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-labour')).toContainText('64 684,64');
  await expect(result.getByTestId('offer-warnings')).toContainText('chybí 1,712 h.');
  await page.screenshot({ path: 'test-results/offer-quote-paid-employee.png', fullPage: true });

  // A changed input never leaves the previous result on screen as current.
  await page.getByLabel('Pokojů 1').fill('460');
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
});

test('a late answer, quick scenario switches, leaving stress and a bad import never mix states', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const PREVIEW = '**/api/admin/finance/offer-quote/preview';
  const isPreview = (u: string) => u.includes('/admin/finance/offer-quote/preview');
  /** Holds the next preview request until `release()` is called; later requests pass. */
  async function holdNext() {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    await page.route(
      PREVIEW,
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    return release;
  }

  await page.goto('/finance/offer-quote');
  await fillReference(page);
  await completeWithTestEstimates(page);
  await openGroups(page, 'import');
  const result = page.getByTestId('offer-result');
  const trust = result.getByTestId('offer-trust');
  const margin = result.getByTestId('offer-margin');
  const compute = page.getByRole('button', { name: 'Spočítat' });

  // Each scenario computed on its own first: the reference for the checks below.
  await compute.click();
  await expect(trust).toContainText('Plán');
  const expected: Record<string, string> = { PLAN: (await margin.textContent())! };
  for (const [s, name] of [
    ['HIGH', 'Vysoká'],
    ['LOW', 'Nízká'],
    ['PLAN', 'Plán'],
  ] as const) {
    await page.getByLabel(name, { exact: true }).check();
    await expect(trust).toContainText(name);
    expected[s] = (await margin.textContent())!;
  }
  expect(expected.HIGH).not.toBe(expected.PLAN);
  expect(expected.LOW).not.toBe(expected.PLAN);

  // A held answer arriving after the rooms changed is dropped: no result, no loading left over.
  let release = await holdNext();
  await compute.click();
  await expect(page.getByRole('button', { name: 'Počítám…' })).toBeVisible();
  await page.getByLabel('Pokojů 1').fill('460');
  await expect(result).toHaveCount(0);
  let late = page.waitForResponse((r) => isPreview(r.url()));
  release();
  await late;
  await page.waitForTimeout(500);
  await expect(result).toHaveCount(0);
  await expect(compute).toBeEnabled();
  await page.getByLabel('Pokojů 1').fill(String(ref.hotels[0]!.rooms));
  await compute.click();
  await expect(margin).toHaveText(expected.PLAN!);

  // Two scenarios quickly one after another: the first (held) answer never wins.
  release = await holdNext();
  await page.getByLabel('Vysoká', { exact: true }).check();
  await page.getByLabel('Nízká', { exact: true }).check();
  await expect(trust).toContainText('Nízká');
  await expect(margin).toHaveText(expected.LOW!);
  late = page.waitForResponse((r) => isPreview(r.url()));
  release();
  await late;
  await page.waitForTimeout(500);
  await expect(trust).toContainText('Nízká');
  await expect(margin).toHaveText(expected.LOW!);

  // From a computed stress back to a normal scenario: the very first request is that scenario.
  await page.getByLabel('Zátěžový scénář (výměny na pokoj)').check();
  await page.getByLabel('Výměn na pokoj měsíčně').fill('20');
  await compute.click();
  await expect(trust).toContainText('Zátěžový scénář');
  const first = page.waitForRequest((r) => isPreview(r.url()) && r.method() === 'POST');
  await page.getByLabel('Vysoká', { exact: true }).check();
  const sent = (await first).postDataJSON() as {
    scenario: string;
    stress: boolean;
    estimates: { stressExchangesPerRoomMonth: unknown };
  };
  expect(sent.scenario).toBe('HIGH');
  expect(sent.stress).toBe(false);
  expect(sent.estimates.stressExchangesPerRoomMonth).toBeNull();
  await expect(page.getByLabel('Výměn na pokoj měsíčně')).toHaveCount(0);
  await expect(trust).toContainText('Vysoká');
  await expect(trust).not.toContainText('Zátěžový');
  await expect(margin).toHaveText(expected.HIGH!);

  // An invalid import is refused as a whole: the form and its result stay as they were.
  await page.getByLabel('Import celé kalkulace (JSON)').fill(
    JSON.stringify({
      currency: 'EUR',
      pricing: { mode: 'MANUAL', manualPricePerRoomMonth: '20.00' },
      hotels: [
        {
          name: 'Importovaný hotel',
          countryCode: 'CZ',
          count: 1,
          rooms: 10,
          occupancyPercent: '101',
          guestsPerOccupiedRoom: '1',
          operatingDays: 365,
          deliveriesPerMonth: 1,
          returnsPerMonth: 1,
        },
      ],
      estimates: {},
    }),
  );
  await page.getByRole('button', { name: 'Načíst', exact: true }).click();
  await expect(page.getByTestId('offer-form').getByRole('alert')).toContainText(
    'JSON nelze načíst.',
  );
  await expect(page.getByLabel('Název (nepovinný) 1')).toHaveValue(ref.hotels[0]!.name);
  await expect(page.getByLabel(`Název (nepovinný) ${ref.hotels.length}`)).toBeVisible();
  await expect(trust).toContainText('Vysoká');
  await expect(margin).toHaveText(expected.HIGH!);
});

test('an import replaces labour, working capital and the simulation length; a bad one changes nothing', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const T = (value: string, source: string) => ({ value, source, status: 'ESTIMATED' });
  const steps = [
    'RECEIVING',
    'SORTING',
    'WASHING',
    'FILLING',
    'ASSEMBLY',
    'LABELLING',
    'PACKING',
    'DISPATCH',
  ];
  const base = ref as unknown as Record<string, unknown> & { estimates: Record<string, unknown> };
  const withLabour = {
    ...base,
    estimates: { ...base.estimates, crateCapacity: T('24', 'přepravka po 24 (simulace)') },
    labour: {
      method: 'CAPACITY',
      minutesPerExchange: Object.fromEntries(
        steps.map((a) => [a, T('0.25', 'norma A (simulace)')]),
      ),
      ownerSharePercent: T('0', 'simulace'),
      employeeSharePercent: T('100', 'simulace'),
      externalSharePercent: T('0', 'simulace'),
      employeeHourlyCzk: T('400', 'mzda zaměstnance A (simulace)'),
      adminMonthCzk: T('20000', 'administrativa A (simulace)'),
    },
    workingCapital: {
      supplierPaymentDays: T('60', 'splatnost dodavatele A'),
      customerPaymentDays: T('30', 'splatnost odběratele A'),
      stockDays: T('30', 'zásoba A'),
      operatingReserveCzk: T('50000', 'rezerva A'),
    },
    simulationMonths: 6,
  };
  const load = async (json: string) => {
    await page.getByLabel('Import celé kalkulace (JSON)').fill(json);
    await page.getByRole('button', { name: 'Načíst', exact: true }).click();
  };

  await page.goto('/finance/offer-quote');
  await openGroups(page, 'import', 'labour', 'wc');
  await load(JSON.stringify(withLabour));
  await expect(page.getByLabel('Metoda práce', { exact: true })).toHaveValue('CAPACITY');
  await expect(page.getByLabel('Plnění (min/výměna)', { exact: true })).toHaveValue('0.25');
  await expect(page.getByLabel('Zdroj Plnění (min/výměna)')).toHaveValue('norma A (simulace)');
  await expect(page.getByLabel('Administrativa (Kč/měsíc)', { exact: true })).toHaveValue('20000');
  await expect(page.getByLabel('Zdroj Splatnost odběratele (dny)')).toHaveValue(
    'splatnost odběratele A',
  );
  await expect(page.getByLabel('Délka simulace (měsíce, 1–36)')).toHaveValue('6');
  const sent = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await page.getByRole('button', { name: 'Spočítat' }).click();
  const body = (await sent).postDataJSON() as {
    simulationMonths: number;
    labour: { method: string; employeeHourlyCzk: { source: string } };
    workingCapital: { customerPaymentDays: { source: string } };
  };
  expect(body.simulationMonths).toBe(6);
  expect(body.labour.method).toBe('CAPACITY');
  expect(body.labour.employeeHourlyCzk.source).toBe('mzda zaměstnance A (simulace)');
  expect(body.workingCapital.customerPaymentDays.source).toBe('splatnost odběratele A');
  await expect(
    page.getByTestId('offer-result').getByTestId('offer-simulation').locator('tbody tr'),
  ).toHaveCount(6);

  // Another example without labour, working capital or a length: nothing carried over.
  await load(JSON.stringify(ref));
  await expect(page.getByTestId('offer-result')).toHaveCount(0);
  await expect(page.getByLabel('Metoda práce', { exact: true })).toHaveValue('NORMATIVE');
  await expect(page.getByLabel('Plnění (min/výměna)', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Administrativa (Kč/měsíc)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Splatnost odběratele (dny)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Zdroj Splatnost odběratele (dny)')).toHaveValue('');
  await expect(page.getByLabel('Provozní rezerva (Kč)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Délka simulace (měsíce, 1–36)')).toHaveValue('12');
  await page.getByLabel('Metoda práce', { exact: true }).selectOption('CAPACITY');
  await expect(page.getByLabel('Plnění (min/výměna)', { exact: true })).toHaveValue('');

  // A bad import (simulation length 37) changes nothing.
  await page.getByLabel('Délka simulace (měsíce, 1–36)').fill('9');
  await load(JSON.stringify({ ...withLabour, simulationMonths: 37 }));
  await expect(page.getByTestId('offer-form').getByRole('alert')).toContainText(
    'JSON nelze načíst.',
  );
  await expect(page.getByLabel('Délka simulace (měsíce, 1–36)')).toHaveValue('9');
  await expect(page.getByLabel('Plnění (min/výměna)', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Administrativa (Kč/měsíc)', { exact: true })).toHaveValue('');
});

const czkOf = async (l: ReturnType<Page['locator']>) =>
  Number((await l.textContent())!.replace(/[^\d,-]/g, '').replace(',', '.'));
const OUT = 'test-results/offer-quote-simple';

test('empty start: only the basics, each missing input named and opened where it lives', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/finance/offer-quote');
  const form = page.getByTestId('offer-form');
  // No hotel table, no technical wording; the basics and one place.
  await expect(page.getByTestId('offer-hotels').locator('table')).toHaveCount(0);
  await expect(page.getByTestId('offer-hotel-2')).toHaveCount(0);
  await expect(form).not.toContainText('API');
  await expect(page.getByLabel('Obsazenost % 1')).toHaveCount(0);
  await expect(page.getByTestId('offer-program')).toContainText(
    'Zatím nemáte připravený program. Načtěte nabídku nebo doplňte produkty.',
  );
  await expect(page.getByTestId('offer-program').locator('select')).toHaveCount(0);
  // No invented default: deliveries and country start empty.
  await expect(page.getByLabel('Závozů měsíčně 1')).toHaveValue('');
  await expect(page.getByLabel('Země 1')).toHaveValue('');
  // A clean start: one next step, the rest only on request; no JSON, the unit always shown.
  await expect(page.getByTestId('offer-next-more')).not.toHaveAttribute('open');
  await expect(page.getByText('JSON').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByTestId('offer-price-unit')).toHaveText('%');
  await page.getByLabel('Vlastní cena', { exact: true }).check();
  await expect(page.getByTestId('offer-price-unit')).toHaveText('EUR / pokoj / měsíc');
  await page.getByLabel('Cílová marže', { exact: true }).check();
  // Own work first: the computation is the primary button, the demo a secondary one.
  await expect(page.getByRole('button', { name: 'Spočítat' })).toHaveClass(/bg-stone-900/);
  await expect(page.getByRole('button', { name: 'Načíst ukázku Stockholm' })).not.toHaveClass(
    /bg-stone-900/,
  );
  await page.screenshot({ path: `${OUT}-empty-1280.png`, fullPage: true });
  await page.screenshot({ path: `${OUT}-empty-1280-viewport.png` });

  // The next step opens and focuses exactly its input.
  const next = page.getByTestId('offer-next');
  await expect(next).toContainText(/Další krok:\s*Země/);
  await page.getByTestId('offer-next-go').click();
  await expect(page.getByLabel('Země 1')).toBeFocused();
  // Computing with gaps names them and focuses the first; nothing is sent.
  let sent = 0;
  page.on('request', (r) => {
    if (r.url().includes('/offer-quote/preview')) sent++;
  });
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(form.getByRole('alert')).toContainText('Před výpočtem doplňte: Země');
  expect(sent).toBe(0);

  await page.getByLabel('Země 1').selectOption('CZ');
  await page.getByLabel('Pokojů 1').fill('40');
  await page.getByLabel('Závozů měsíčně 1').selectOption('2');
  await expect(next).toContainText(/Další krok:\s*Obsazenost % \(v detailu\)/);
  await page.getByTestId('offer-next-go').click();
  await expect(page.getByLabel('Obsazenost % 1')).toBeFocused();
  await page.getByLabel('Obsazenost % 1').fill('70');
  await page.getByLabel('Hostů na pokoj 1').fill('1,6');
  await expect(next).toContainText(/Další krok:\s*Cílová marže/);
  await page.getByTestId('offer-next-go').click();
  await expect(page.getByLabel('Cílová marže %')).toBeFocused();
  await page.getByLabel('Cílová marže %').fill('30');
  // The request to fill in ends by itself once the fields are filled.
  await expect(form.getByRole('alert')).toHaveCount(0);
  // The programme: its own group opens, no other group of Pokročilé.
  await expect(next).toContainText(/Další krok:\s*Program a produkty/);
  await page.getByTestId('offer-next-go').click();
  await expect(page.getByLabel('Kód programu')).toBeFocused();
  for (const g of [
    'bottles',
    'ops',
    'equipment',
    'commercial',
    'labour',
    'wc',
    'transport',
    'import',
  ])
    await expect(page.getByTestId(`offer-group-${g}`)).not.toHaveAttribute('open');

  // Returns follow the deliveries unless set apart in the detail.
  let body = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await page.getByRole('button', { name: 'Spočítat' }).click();
  let hotel = ((await body).postDataJSON() as { hotels: Record<string, unknown>[] }).hotels[0]!;
  expect(hotel).toMatchObject({ name: 'Hotel 1', deliveriesPerMonth: 2, returnsPerMonth: 2 });
  const result = page.getByTestId('offer-result');
  await expect(result.getByTestId('offer-trust')).toContainText('Neúplná kalkulace');
  // Incomplete: one sentence, the first step, the other reasons folded; no empty figures, no
  // formula on top; the summary is in view at once.
  const missing = result.getByTestId('offer-missing');
  await expect(missing).toContainText('Cenu zatím nelze spočítat: chybí některé vstupy.');
  await expect(missing).toContainText(/Další krok:\s*Program a produkty/);
  await expect(result.getByTestId('offer-missing-more')).not.toHaveAttribute('open');
  await expect(result.getByTestId('offer-trust').locator('..')).not.toContainText('nedostupné');
  await expect(result.getByTestId('offer-price')).toHaveCount(0);
  await expect(result).not.toContainText('Doporučená cena');
  await expect(result.getByTestId('offer-methodology')).toBeHidden();
  await expect(result.getByTestId('offer-revenue')).toHaveCount(0);
  await expect(result.getByTestId('offer-trust')).toBeInViewport();
  await expect(missing).not.toContainText('API');
  await page.screenshot({ path: `${OUT}-incomplete-1280.png`, fullPage: true });
  await page.screenshot({ path: `${OUT}-incomplete-1280-viewport.png` });
  await page.getByTestId('offer-group-program').locator(':scope > summary').click();
  await result.getByTestId('offer-missing-more').locator(':scope > summary').click();
  await missing
    .locator('li', { hasText: 'Vybavení a jeho rozpočítání' })
    .getByRole('button', { name: 'Doplnit' })
    .click();
  await expect(page.getByTestId('offer-group-equipment')).toHaveAttribute('open');
  await expect(page.getByLabel('Vratná lahev (Kč)', { exact: true })).toBeFocused();
  for (const g of ['program', 'bottles', 'ops', 'commercial'])
    await expect(page.getByTestId(`offer-group-${g}`)).not.toHaveAttribute('open');

  await openDetail(page, 1);
  await page.getByLabel('Svoz jinak než závoz 1').check();
  await page.getByLabel('Svozů měsíčně 1').selectOption('1');
  body = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await page.getByRole('button', { name: 'Spočítat' }).click();
  hotel = ((await body).postDataJSON() as { hotels: Record<string, unknown>[] }).hotels[0]!;
  expect(hotel).toMatchObject({ deliveriesPerMonth: 2, returnsPerMonth: 1 });
});

test('the Stockholm demo: one click, SIMULACE, 1 or 5 holders, edit, replace, reset', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/finance/offer-quote');
  const result = page.getByTestId('offer-result');
  const margin = result.getByTestId('offer-margin');
  const investment = result.getByTestId('offer-investment');
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  const demo = page.getByTestId('offer-demo');
  await expect(demo).toContainText('SIMULACE');
  await expect(demo).toContainText('nejde o ceník ani o nabídku');
  // Computed at once with the same submit: an indicative result, marked as a simulation.
  await expect(result.getByTestId('offer-trust')).toContainText('SIMULACE');
  await expect(result.getByTestId('offer-trust')).toContainText('Orientační kalkulace');
  await expect(result.getByTestId('offer-price')).toContainText(/25,00/);
  await expect(result.getByTestId('offer-price')).toContainText('zkušební cena ukázky, ne ceník');
  await expect(result.getByTestId('offer-warnings')).toContainText('chybí 1,712 h.');
  await expect(page.getByLabel('1 držák', { exact: true })).toBeChecked();
  await expect(page.getByTestId('offer-program')).toContainText('Ukázkový program · 5 produktů');
  const one = { margin: (await margin.textContent())!, investment: await czkOf(investment) };
  // Crates of 40 (ADR 0021): the crates of one delivery per hotel, as the calculation gives them.
  const crates = async () => {
    for (const n of [49, 44, 36])
      await expect(result.getByTestId('offer-hotel-results-section')).toContainText(
        `Beden na expedici: ${n}`,
      );
  };
  await crates();
  // The summary in view at once; details stay closed; no unavailable recommended price.
  await expect(result.getByTestId('offer-margin')).toBeInViewport();
  await expect(result.getByTestId('offer-investment')).toBeInViewport();
  await expect(result).not.toContainText('Doporučená cena');
  await expect(result).not.toContainText('nedostupné');
  await expect(result.getByTestId('offer-hotel-results-section')).not.toHaveAttribute('open');
  await page.screenshot({ path: `${OUT}-done-1280-viewport.png` });
  // A simple way back to the inputs.
  await result.getByTestId('offer-back').click();
  await expect(page.getByRole('button', { name: 'Načíst ukázku Stockholm' })).toBeInViewport();
  await expect(result.getByTestId('offer-unavailable')).toContainText('pracovní kapitál');
  await page.screenshot({ path: `${OUT}-demo-1-1280.png`, fullPage: true });
  // The same fields through the ordinary button give the same result.
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(margin).toHaveText(one.margin);

  // 5 holders: only the holders change — 4 × 1 215 rooms × 500 Kč more investment.
  await page.getByLabel('5 držáků', { exact: true }).check();
  await expect(margin).not.toHaveText(one.margin);
  await expect(margin).toBeInViewport();
  const five = { margin: (await margin.textContent())!, investment: await czkOf(investment) };
  expect(Math.round((five.investment - one.investment) * 100)).toBe(2_430_000_00);
  await openGroups(page, 'equipment');
  await expect(page.getByLabel('Držáků na pokoj', { exact: true })).toHaveValue('5');
  await openGroups(page, 'bottles');
  await expect(page.getByLabel('Kapacita přepravky (lahví)', { exact: true })).toHaveValue('40');
  await crates();
  await page.screenshot({ path: `${OUT}-demo-5-1280.png`, fullPage: true });
  test.info().annotations.push({
    type: 'demo',
    description: `1 holder: ${one.margin} / ${one.investment}; 5 holders: ${five.margin} / ${five.investment}`,
  });
  await page.getByLabel('1 držák', { exact: true }).check();
  await expect(margin).toHaveText(one.margin);
  // 1 → 5 → 1: the capacity and the crates are the demo's, unchanged by the holders.
  await expect(page.getByLabel('Kapacita přepravky (lahví)', { exact: true })).toHaveValue('40');
  await crates();

  // A target margin instead of the trial price: the recommended price is computed.
  await page.getByLabel('Cílová marže', { exact: true }).check();
  await page.getByLabel('Cílová marže %').fill('30');
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-price')).not.toContainText(/25,00/);
  await expect(margin).toContainText(/3\d,\d\d %$/);
  // After an edit the demo stays an estimate, labelled as such.
  await expect(demo).toContainText('Upravená vymyšlená ukázka');
  await expect(demo).not.toContainText('25 EUR');
  await expect(result.getByTestId('offer-trust')).toContainText('Orientační kalkulace');
  await page.getByLabel('Vlastní cena', { exact: true }).check();
  await page.getByLabel('Vlastní cena za pokoj a měsíc').fill('25');
  await page.getByLabel('Pokojů 1').fill('500');
  await expect(result).toHaveCount(0);

  // The demo never silently replaces typed work.
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  const confirm = page.getByTestId('offer-confirm');
  await expect(confirm).toContainText('Ukázka nahradí rozepsanou kalkulaci.');
  await confirm.getByRole('button', { name: 'Ponechat' }).click();
  await expect(page.getByLabel('Pokojů 1')).toHaveValue('500');
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  await confirm.getByRole('button', { name: 'Ano, nahradit' }).click();
  await expect(page.getByLabel('Pokojů 1')).toHaveValue('459');
  await expect(margin).toHaveText(one.margin);

  // Several places: a short row each, its own detail; a new one is focused.
  await expect(page.getByTestId('offer-hotel-3')).toBeVisible();
  await page.getByRole('button', { name: 'Přidat hotel' }).click();
  await expect(page.getByLabel('Název (nepovinný) 4')).toBeFocused();
  await expect(page.getByTestId('offer-hotel-detail-4')).toHaveCount(0);
  await page.getByRole('button', { name: 'Detail 2', exact: true }).click();
  await expect(page.getByLabel('Obsazenost % 2')).toHaveValue('72.2');
  await page.getByTestId('offer-hotel-4').getByRole('button', { name: 'Odebrat' }).click();
  await expect(page.getByTestId('offer-hotel-4')).toHaveCount(0);

  // Reset: after a confirmation, an empty form without the demo or a result.
  await page.getByRole('button', { name: 'Začít znovu' }).click();
  await confirm.getByRole('button', { name: 'Ano, vymazat' }).click();
  await expect(demo).toHaveCount(0);
  await expect(result).toHaveCount(0);
  await expect(page.getByLabel('Pokojů 1')).toHaveValue('');
  await expect(page.getByTestId('offer-hotel-2')).toHaveCount(0);
  // An untouched demo is reset without a question.
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  await expect(margin).toHaveText(one.margin);
  await page.getByRole('button', { name: 'Začít znovu' }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByLabel('Pokojů 1')).toHaveValue('');
});

test('a late answer of the demo never wins over the holders chosen after it', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/finance/offer-quote');
  const margin = page.getByTestId('offer-result').getByTestId('offer-margin');
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  await page.getByLabel('5 držáků', { exact: true }).check();
  const five = (await margin.textContent())!;
  await page.getByLabel('1 držák', { exact: true }).check();
  const one = (await margin.textContent())!;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(
    '**/api/admin/finance/offer-quote/preview',
    async (route) => {
      await held;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByLabel('5 držáků', { exact: true }).check();
  await page.getByLabel('1 držák', { exact: true }).check();
  await expect(margin).toHaveText(one);
  const late = page.waitForResponse((r) => r.url().includes('/offer-quote/preview'));
  release();
  await late;
  await page.waitForTimeout(500);
  await expect(margin).toHaveText(one);
  await expect(margin).not.toHaveText(five);
  await expect(page.getByLabel('1 držák', { exact: true })).toBeChecked();
});

for (const width of [1280, 390, 320])
  test(`no sideways scrolling at ${width} px: empty, demo result, details and Pokročilé`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/finance/offer-quote');
    const fits = async (what: string) =>
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${what} at ${width} px`,
      ).toBeLessThanOrEqual(width);
    await fits('empty');
    await page.screenshot({ path: `${OUT}-empty-${width}.png`, fullPage: true });
    await page.screenshot({ path: `${OUT}-empty-${width}-viewport.png` });
    await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
    const r = page.getByTestId('offer-result');
    await expect(r.getByTestId('offer-margin')).toContainText('%');
    // The main figures are in view right after the computation, also on a phone.
    await expect(r.getByTestId('offer-price')).toBeInViewport();
    await expect(r.getByTestId('offer-margin')).toBeInViewport();
    await fits('demo result');
    await page.screenshot({ path: `${OUT}-done-${width}-viewport.png` });
    await page.screenshot({ path: `${OUT}-demo-${width}.png`, fullPage: true });
    await r.getByTestId('offer-back').click();
    // Every field of a place's row is fully inside the viewport.
    for (const l of ['Název (nepovinný) 1', 'Země 1', 'Pokojů 1', 'Závozů měsíčně 1']) {
      const b = (await page.getByLabel(l, { exact: true }).boundingBox())!;
      expect(b.x, l).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, l).toBeLessThanOrEqual(width);
    }
    for (const n of [1, 2, 3]) await openDetail(page, n);
    await openGroups(page, ...ALL_GROUPS, 'labour', 'wc', 'import');
    for (const s of ['offer-hotel-results', 'offer-labour', 'offer-params'])
      await page.getByTestId(`${s}-section`).locator(':scope > summary').click();
    await fits('all open');
    await page.screenshot({ path: `${OUT}-open-${width}.png`, fullPage: true });
  });

test('the demo holders follow the field; a currency change never re-reads the price', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/finance/offer-quote');
  const result = page.getByTestId('offer-result');
  const form = page.getByTestId('offer-form');
  await page.getByRole('button', { name: 'Načíst ukázku Stockholm' }).click();
  await expect(result.getByTestId('offer-margin')).toContainText('%');

  // Holders typed in Pokročilé: the choice shows that value, the source no longer the demo's.
  await openGroups(page, 'equipment');
  await page.getByLabel('Držáků na pokoj', { exact: true }).fill('3');
  await expect(page.getByLabel('vlastní: 3', { exact: true })).toBeChecked();
  await expect(page.getByLabel('1 držák', { exact: true })).not.toBeChecked();
  await expect(page.getByLabel('5 držáků', { exact: true })).not.toBeChecked();
  await expect(page.getByLabel('Zdroj Držáků na pokoj')).toHaveValue(
    'SIMULACE – upraveno v kalkulaci',
  );
  let sent = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await page.getByRole('button', { name: 'Spočítat' }).click();
  type Sent = {
    currency: string;
    pricing: { manualPricePerRoomMonth: string | null };
    estimates: { holdersPerRoom: { value: string; source: string } };
  };
  let body = (await sent).postDataJSON() as Sent;
  expect(body.estimates.holdersPerRoom).toMatchObject({
    value: '3',
    source: 'SIMULACE – upraveno v kalkulaci',
  });
  // Back to a demo choice: the field and its source follow.
  await page.getByLabel('5 držáků', { exact: true }).check();
  await expect(page.getByLabel('Držáků na pokoj', { exact: true })).toHaveValue('5');
  await expect(page.getByLabel('vlastní: 3', { exact: true })).toHaveCount(0);
  await expect(result.getByTestId('offer-margin')).toContainText('%');

  // EUR → CZK: 25 never becomes 25 CZK; a new price is asked for, the EUR one kept for the way back.
  await page.getByLabel('Měna nabídky', { exact: true }).selectOption('CZK');
  await expect(result).toHaveCount(0);
  await expect(page.getByLabel('Vlastní cena za pokoj a měsíc')).toHaveValue('');
  await expect(page.getByTestId('offer-price-kept')).toContainText('Ceny zadané v EUR');
  await expect(page.getByTestId('offer-next')).toContainText(/Další krok:\s*Vlastní cena/);
  // The quick holders action checks like the button: nothing is sent without a price.
  let count = 0;
  page.on('request', (r) => {
    if (r.url().includes('/offer-quote/preview')) count++;
  });
  await page.getByLabel('1 držák', { exact: true }).check();
  await expect(form.getByRole('alert')).toContainText('Před výpočtem doplňte: Vlastní cena');
  await expect(result).toHaveCount(0);
  expect(count).toBe(0);
  // Back to EUR: the typed price returns; the alert goes away by itself.
  await page.getByLabel('Měna nabídky', { exact: true }).selectOption('EUR');
  await expect(page.getByLabel('Vlastní cena za pokoj a měsíc')).toHaveValue('25.00');
  await expect(form.getByRole('alert')).toHaveCount(0);
  sent = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await page.getByLabel('5 držáků', { exact: true }).check();
  body = (await sent).postDataJSON() as Sent;
  expect(body.currency).toBe('EUR');
  expect(body.pricing.manualPricePerRoomMonth).toBe('25.00');
  expect(body.estimates.holdersPerRoom.value).toBe('5');
});
