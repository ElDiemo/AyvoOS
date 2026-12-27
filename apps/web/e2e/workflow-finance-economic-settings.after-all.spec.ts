import { expect, test, type Page } from '@playwright/test';

/**
 * Finance → Nastavení → Ekonomika (ADR 0052 rev. 3, P0b) through the real UI and API: the settings
 * are set once (a programme in the editor, one value in its form, the rest by the same API route),
 * then Kalkulace nabídky computes an offer from zero without any import — the programme preselected,
 * the values read by itself — a change in the settings reprices it, and two writes of the same
 * version are not both saved. Fictional values only. Runs after every other spec (project
 * "after-all"): it records company-wide values in force today, which the others expect empty.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const OUT = 'test-results/economic-settings';
const VALUES: Record<string, string> = {
  bottleMl: '330',
  residualPercent: '10',
  fillLossPercent: '2',
  crateCapacity: '24',
  crateRoundsInCirculation: '2',
  setsInCirculation: '2',
  labourPerExchangeCzk: '15',
  washingTechPerExchangeCzk: '5',
  damagePerExchangeCzk: '2',
  otherOpsPerRoomMonthCzk: '10',
  inboundFreightPerRoomMonthCzk: '12.5',
  hotelFixedMonthCzk: '5000',
  bottleCzk: '20',
  pumpCzk: '9',
  labelCzk: '2',
  holderCzk: '500',
  brandingPerHotelCzk: '0',
  installationPerRoomCzk: '0',
  paybackMonths: '24',
  targetMarginPercent: '30',
  commercialReservePercent: '0',
  commissionPercent: '0',
  priceStep: '0.10',
  fxCzkPerEur: '24.5',
};
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(new Date());

async function setByApi(page: Page, key: string, value: string) {
  const res = await page.request.post('/api/admin/finance/economic-settings/versions', {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      requestId: crypto.randomUUID(),
      key,
      value,
      costRateSubject: null,
      status: key === 'fxCzkPerEur' ? 'ESTIMATED' : 'CONFIRMED',
      effectiveFrom: today(),
      source: 'fiktivní hodnota e2e',
      note: null,
      expectedRevision: null,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
}

test('set once → an offer from zero → change → recomputed; one of two writes wins', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await page.goto('/finance/settings/economics');
  await expect(page.getByTestId('economics-missing')).toHaveText(
    'Nevyplněné parametry: 27. První z nich: Objem lahve',
  );
  await expect(page.getByTestId('economics-programs')).toContainText(
    'Zatím není nastavený žádný program.',
  );
  await expect(page.getByTestId('economics-overhead')).toContainText('Nákladových sazbách');
  await page.screenshot({ path: `${OUT}-empty-1280.png`, fullPage: true });

  // A programme in the editor: one recipe fills two positions (one fill price).
  await page.getByRole('button', { name: 'Nový program' }).click();
  const editor = page.getByTestId('program-editor');
  await editor.getByLabel('Kód programu').fill('FIKT');
  await editor.getByLabel('Název programu').fill('Fiktivní program');
  await editor.getByRole('button', { name: 'Přidat recepturu' }).click();
  await editor.getByLabel('Receptura 1', { exact: true }).fill('R1');
  await editor.getByLabel('Název receptury 1').fill('Fiktivní receptura');
  await editor.getByLabel('Cena 1', { exact: true }).fill('30');
  await editor.getByLabel('za litrů 1').fill('5');
  await editor.getByLabel('Stav Receptura 1').selectOption('CONFIRMED');
  for (const [i, [key, plan]] of [
    ['SOAP', '8'],
    ['SHOWER', '10'],
  ].entries()) {
    const n = i + 1;
    await editor.getByRole('button', { name: 'Přidat pozici' }).click();
    await editor.getByLabel(`Kód pozice ${n}`).fill(key!);
    await editor.getByLabel(`Produkt ${n}`).fill(`Fiktivní ${key}`);
    await editor.getByLabel(`Receptura pozice ${n}`).selectOption('R1');
    for (const s of ['Nízká', 'Střední', 'Plán', 'Vysoká'])
      await editor.getByLabel(`${s} (ml) pozice ${n}`).fill(plan!);
    await editor.getByLabel(`Stav pozice ${n}`).selectOption('CONFIRMED');
  }
  await editor.getByLabel('Zdroj programu').fill('fiktivní program e2e');
  await editor.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('program-FIKT')).toContainText(
    'Fiktivní program (FIKT) · 1 receptura · 2 pozice',
  );

  // The rest by the same API route; one value in its own form.
  for (const [k, v] of Object.entries(VALUES)) await setByApi(page, k, v);
  // The central overhead stays Nákladové sazby's: an item of its own (never assumed from others).
  const overhead = await page.request.post('/api/admin/finance/cost-rates', {
    headers: { Origin: new URL(page.url()).origin },
    data: {
      requestId: crypto.randomUUID(),
      kind: 'OVERHEAD_MONTH',
      subjectKey: 'OH-E2E-EKONOMIKA',
      subjectName: 'Fiktivní režie e2e',
      amount: '20000',
      effectiveFrom: today(),
      reason: 'fiktivní režie e2e',
      expectedRevision: null,
    },
  });
  expect(overhead.status(), await overhead.text()).toBe(201);
  await page.reload();
  const crate = page.getByTestId('setting-crateCzk');
  await crate.getByRole('button', { name: 'Změnit: Vratná přepravka' }).click();
  await page.getByLabel('Hodnota: Vratná přepravka').fill('250');
  await page.getByLabel('Stav: Vratná přepravka').selectOption('CONFIRMED');
  await page.getByLabel('Zdroj: Vratná přepravka').fill('fiktivní ceník e2e');
  await page.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('setting-crateCzk-value')).toHaveText('250 Kč/ks');
  const holders = page.getByTestId('setting-holdersPerRoom');
  await holders.getByRole('button', { name: 'Změnit: Držáků na pokoj (výchozí)' }).click();
  await page.getByLabel('Hodnota: Držáků na pokoj (výchozí)').fill('1');
  await page.getByLabel('Zdroj: Držáků na pokoj (výchozí)').fill('fiktivní výchozí e2e');
  await page.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('setting-holdersPerRoom-value')).toHaveText('1 ks/pokoj');
  // Only the SEK rate stays missing (an EUR offer needs none).
  // Only what is not filled in (the SEK rate) — no claim that an EUR offer is incomplete.
  await expect(page.getByTestId('economics-missing')).toHaveText(
    'Nevyplněné parametry: 1. První z nich: Kurz CZK/SEK',
  );
  await expect(page.getByTestId('economics-missing')).not.toContainText('neúplná');
  await expect(page.getByTestId('setting-holdersPerRoom')).toContainText('odhad');
  await page.screenshot({ path: `${OUT}-set-1280.png`, fullPage: true });

  // An offer from zero, no import: the programme preselected, the settings read by the API.
  const offer = await browser.newPage({ storageState: 'e2e/.auth/admin.json' });
  await offer.goto('/finance/offer-quote');
  await expect(offer.getByLabel('Produktový program', { exact: true })).toHaveValue('FIKT');
  await offer.getByLabel('Země 1').selectOption('SE');
  await offer.getByLabel('Pokojů 1').fill('100');
  await offer.getByLabel('Závozů měsíčně 1').selectOption('1');
  await offer.getByRole('button', { name: 'Detail 1', exact: true }).click();
  await offer.getByLabel('Obsazenost % 1').fill('70');
  await offer.getByLabel('Hostů na pokoj 1').fill('1,5');
  await offer.getByLabel('Vlastní cena', { exact: true }).check();
  await offer.getByLabel('Vlastní cena za pokoj a měsíc').fill('25');
  // Transport is the offer's own (no route here): typed, so the result stays "orientační".
  await offer.getByTestId('offer-advanced').locator(':scope > summary').click();
  await offer.getByTestId('offer-group-transport').locator(':scope > summary').click();
  await offer.getByLabel('Expedice 1', { exact: true }).fill('4000');
  await offer.getByLabel('Svoz 1', { exact: true }).fill('2000');
  await offer.getByTestId('offer-group-equipment').locator(':scope > summary').click();
  await expect(offer.getByLabel('Držáků na pokoj', { exact: true })).toHaveAttribute(
    'placeholder',
    'z nastavení: 1 ks/pokoj',
  );
  const sent = offer.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
  await offer.getByRole('button', { name: 'Spočítat' }).click();
  const body = (await sent).postDataJSON() as {
    programCode: string | null;
    estimates: { program: unknown; holdersPerRoom: unknown };
  };
  expect(body.programCode).toBe('FIKT');
  expect(body.estimates.program).toBeNull();
  expect(body.estimates.holdersPerRoom).toBeNull();
  const result = offer.getByTestId('offer-result');
  await expect(result.getByTestId('offer-trust')).toContainText('Orientační kalkulace');
  await expect(result.getByTestId('offer-price')).toContainText(/25,00/);
  await expect(result.getByTestId('offer-margin')).toContainText('%');
  const investment = async () =>
    Number(
      (await result.getByTestId('offer-investment').textContent())!
        .replace(/[^\d,]/g, '')
        .replace(',', '.'),
    );
  const one = await investment();
  await offer.screenshot({ path: `${OUT}-offer-1280.png`, fullPage: true });

  // A change in the settings reprices the same offer: 4 more holders × 100 rooms × 500 Kč.
  await page.reload();
  await page
    .getByTestId('setting-holdersPerRoom')
    .getByRole('button', { name: 'Změnit: Držáků na pokoj (výchozí)' })
    .click();
  await page.getByLabel('Hodnota: Držáků na pokoj (výchozí)').fill('5');
  await page.getByLabel('Zdroj: Držáků na pokoj (výchozí)').fill('fiktivní změna e2e');
  await page.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('setting-holdersPerRoom-value')).toHaveText('5 ks/pokoj');
  await offer.getByRole('button', { name: 'Spočítat' }).click();
  await expect(result.getByTestId('offer-investment')).not.toHaveText(String(one));
  await expect.poll(investment).toBeCloseTo(one + 200_000, 2);

  // Two people change the same value from the same page state: one wins, the other is told.
  const other = await browser.newPage({ storageState: 'e2e/.auth/admin.json' });
  await other.goto('/finance/settings/economics');
  await page.reload();
  for (const [p, v] of [
    [page, '260'],
    [other, '270'],
  ] as const) {
    await p
      .getByTestId('setting-crateCzk')
      .getByRole('button', { name: 'Změnit: Vratná přepravka' })
      .click();
    await p.getByLabel('Hodnota: Vratná přepravka').fill(v);
    await p.getByLabel('Zdroj: Vratná přepravka').fill('souběh e2e');
  }
  await page.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('setting-crateCzk-value')).toHaveText('260 Kč/ks');
  await other.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(other.getByTestId('setting-form-crateCzk').getByRole('alert')).toContainText(
    'Mezitím někdo uložil jinou verzi',
  );
  // No second send of the stale typing: only closing and opening again loads the new version.
  await expect(other.getByRole('button', { name: 'Uložit novou verzi' })).toBeDisabled();
  await other.getByRole('button', { name: 'Zrušit' }).click();
  await other
    .getByTestId('setting-crateCzk')
    .getByRole('button', { name: 'Změnit: Vratná přepravka' })
    .click();
  await expect(other.getByLabel('Hodnota: Vratná přepravka')).toHaveValue('260');
  await other.getByRole('button', { name: 'Zrušit' }).click();
  await other.reload();
  await expect(other.getByTestId('setting-crateCzk-value')).toHaveText('260 Kč/ks');

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({ path: `${OUT}-set-${width}.png`, fullPage: true });
  }
  await other.close();
  await offer.close();
});

const programBody = (
  code: string,
  price: string,
  expectedRevision: number | null,
  day = today(),
) => ({
  requestId: crypto.randomUUID(),
  program: {
    code,
    label: `Program ${code}`,
    recipes: [
      {
        ref: 'R1',
        label: 'Fiktivní receptura',
        catalogProductCode: null,
        price: {
          amount: price,
          currency: 'EUR',
          perLitres: '5',
          source: 'fiktivní',
          status: 'CONFIRMED',
        },
      },
    ],
    products: [
      {
        key: 'SOAP',
        label: 'Fiktivní SOAP',
        recipeRef: 'R1',
        normsMl: { LOW: '8', MID: '8', PLAN: '8', HIGH: '8' },
        normsSource: 'fiktivní',
        normsStatus: 'CONFIRMED',
      },
    ],
  },
  effectiveFrom: day,
  source: 'fiktivní program e2e',
  note: null,
  expectedRevision,
});

type StoredProgram = {
  effectiveFrom: string;
  revision: number;
  program: {
    recipes: { price: { amount: string; source: string; status: string } | null }[];
    products: {
      key: string;
      normsMl: Record<string, string>;
      normsSource: string;
      normsStatus: string;
    }[];
  };
};
type ProgramRow = { code: string; current: StoredProgram | null; history: StoredProgram[] };
const overview = async (page: Page) => {
  const res = await page.request.get('/api/admin/finance/economic-settings');
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { programs: ProgramRow[] }).programs;
};
const fikt = (programs: ProgramRow[]) => programs.find((p) => p.code === 'FIKT')!;

const offerHotel = {
  name: 'Fiktivní hotel',
  countryCode: 'SE',
  count: 1,
  rooms: 100,
  occupancyPercent: '70',
  guestsPerOccupiedRoom: '1.5',
  operatingDays: 365,
  deliveriesPerMonth: 1,
  returnsPerMonth: 1,
  transportOutboundEstimate: { value: '4000', source: 'fiktivní', status: 'ESTIMATED' },
  transportReturnEstimate: { value: '2000', source: 'fiktivní', status: 'ESTIMATED' },
};
const offerBody = (extra: object) => ({
  currency: 'EUR',
  pricing: { mode: 'MANUAL', manualPricePerRoomMonth: '25.00' },
  hotels: [offerHotel],
  ...extra,
});

test('a stale programme editor never overwrites another change; reopening loads the version in force', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await page.goto('/finance/settings/economics');
  const program = page.getByTestId('program-FIKT');
  // Tab A: the editor open with the programme as it was.
  await program.getByRole('button', { name: 'Nová verze programu' }).click();
  const editor = page.getByTestId('program-editor');
  await expect(editor.getByLabel('Cena 1', { exact: true })).toHaveValue('30');
  await editor.getByLabel('Zdroj programu').fill('rozepsáno v kartě A');
  // Tab B: a new price of the same programme for the same day.
  const b = await browser.newPage({ storageState: 'e2e/.auth/admin.json' });
  await b.goto('/finance/settings/economics');
  await b.getByTestId('program-FIKT').getByRole('button', { name: 'Nová verze programu' }).click();
  await b.getByLabel('Cena 1', { exact: true }).fill('35');
  await b.getByLabel('Zdroj programu').fill('změna z karty B');
  await b.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(b.getByTestId('program-FIKT')).toContainText('35 EUR / 5 l');
  // Tab A saves another setting (the page refreshes) — then its old programme typing.
  await page
    .getByTestId('setting-crateCzk')
    .getByRole('button', { name: 'Změnit: Vratná přepravka' })
    .click();
  await page.getByLabel('Hodnota: Vratná přepravka').fill('265');
  await page.getByLabel('Zdroj: Vratná přepravka').fill('karta A');
  await page
    .getByTestId('setting-form-crateCzk')
    .getByRole('button', { name: 'Uložit novou verzi' })
    .click();
  await expect(page.getByTestId('setting-crateCzk-value')).toHaveText('265 Kč/ks');
  await editor.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(editor.getByRole('alert')).toContainText('Mezitím někdo uložil jinou verzi');
  await expect(editor.getByRole('button', { name: 'Uložit novou verzi' })).toBeDisabled();
  await expect(page.getByTestId('program-FIKT')).toContainText('35 EUR / 5 l');
  // The saved version: only the changed price has the new source and no old confirmation; the
  // untouched norms keep theirs — in the stored version and in the calculation.
  let now = fikt(await overview(page));
  expect(now.current!.program.recipes[0]!.price).toMatchObject({
    source: 'změna z karty B',
    status: 'ESTIMATED',
  });
  for (const x of now.current!.program.products)
    expect(x).toMatchObject({ normsSource: 'fiktivní program e2e', normsStatus: 'CONFIRMED' });
  const preview = await page.request.post('/api/admin/finance/offer-quote/preview', {
    headers: { Origin: new URL(page.url()).origin },
    data: offerBody({ programCode: 'FIKT' }),
  });
  const calc = await preview.text();
  expect(preview.ok(), calc).toBe(true);
  expect(calc).toContain('35 EUR/5 l, změna z karty B');
  expect(calc).toContain('fiktivní program e2e');

  // Closing and opening again loads B's version (35, norm 8). Tomorrow (no version yet) starts
  // from it: 40 and norm 12; opening again still shows today's version (the later one waits).
  await editor.getByRole('button', { name: 'Zrušit' }).click();
  await program.getByRole('button', { name: 'Nová verze programu' }).click();
  const price = editor.getByLabel('Cena 1', { exact: true });
  const plan1 = editor.getByLabel('Plán (ml) pozice 1');
  await expect(price).toHaveValue('35');
  await expect(plan1).toHaveValue('8');
  const tomorrow = new Date(`${today()}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day = tomorrow.toISOString().slice(0, 10);
  await editor.getByLabel('Platí od').fill(day);
  await expect(editor.getByTestId('program-template')).toContainText(`od ${today()}`);
  await price.fill('40');
  for (const s of ['Nízká', 'Střední', 'Plán', 'Vysoká'])
    await editor.getByLabel(`${s} (ml) pozice 1`).fill('12');
  await editor.getByLabel('Zdroj programu').fill('budoucí cena');
  await editor.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(program).toContainText('35 EUR / 5 l');

  // Correcting tomorrow's price: typed into today's version first, then the day — nothing is
  // replaced or sent silently; only loading tomorrow's version (its newest revision) goes on.
  await program.getByRole('button', { name: 'Nová verze programu' }).click();
  await expect(price).toHaveValue('35');
  await price.fill('41');
  await editor.getByLabel('Platí od').fill(day);
  const other = editor.getByTestId('program-template-changed');
  await expect(other).toBeVisible();
  await expect(price).toHaveValue('41');
  await expect(editor.getByRole('button', { name: 'Uložit novou verzi' })).toBeDisabled();
  await other.getByRole('button', { name: `Načíst verzi platnou k ${day}` }).click();
  await expect(price).toHaveValue('40');
  await expect(plan1).toHaveValue('12');
  await expect(editor.getByTestId('program-template')).toContainText(`od ${day}`);
  await price.fill('41');
  await editor.getByLabel('Zdroj programu').fill('oprava budoucí ceny');
  await editor.getByRole('button', { name: 'Uložit novou verzi' }).click();
  await expect(page.getByTestId('program-editor')).toHaveCount(0);

  // Stored: tomorrow's correction keeps norm 12 (and its own sources); today and history stay.
  now = fikt(await overview(page));
  const later = now.history
    .filter((v) => v.effectiveFrom === day)
    .sort((x, y) => y.revision - x.revision);
  expect(later).toHaveLength(2);
  const fix = later[0]!.program;
  expect(Number(fix.recipes[0]!.price!.amount)).toBe(41);
  expect(fix.recipes[0]!.price!.source).toBe('oprava budoucí ceny');
  expect(Number(later[1]!.program.recipes[0]!.price!.amount)).toBe(40);
  const [soap, shower] = fix.products;
  expect(Number(soap!.normsMl.PLAN)).toBe(12);
  expect(soap).toMatchObject({ normsSource: 'budoucí cena', normsStatus: 'ESTIMATED' });
  expect(Number(shower!.normsMl.PLAN)).toBe(10);
  expect(shower).toMatchObject({ normsSource: 'fiktivní program e2e', normsStatus: 'CONFIRMED' });
  expect(Number(now.current!.program.recipes[0]!.price!.amount)).toBe(35);
  expect(Number(now.current!.program.products[0]!.normsMl.PLAN)).toBe(8);
  const todays = now.history
    .filter((v) => v.effectiveFrom === today())
    .map((v) => Number(v.program.recipes[0]!.price!.amount));
  expect(todays).toEqual(expect.arrayContaining([30, 35]));
  await b.close();
});

test('an import takes its own settings programme; an unknown one changes nothing; a typed one wins', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/finance/settings/economics');
  const res = await page.request.post('/api/admin/finance/economic-settings/programs', {
    headers: { Origin: new URL(page.url()).origin },
    data: programBody('FIKTB', '90', null),
  });
  expect(res.status(), await res.text()).toBe(201);
  const json = (extra: object) => JSON.stringify(offerBody(extra));

  await page.goto('/finance/offer-quote');
  const select = page.getByLabel('Produktový program', { exact: true });
  // Two programmes in force: none is chosen silently.
  await expect(select).toHaveValue('');
  await select.selectOption('FIKT');
  await page.getByTestId('offer-advanced').locator(':scope > summary').click();
  await page.getByTestId('offer-group-import').locator(':scope > summary').click();
  const load = async (text: string) => {
    await page.getByLabel('Import celé kalkulace (JSON)').fill(text);
    await page.getByRole('button', { name: 'Načíst', exact: true }).click();
  };
  const compute = async () => {
    const sent = page.waitForRequest((r) => r.url().includes('/offer-quote/preview'));
    await page.getByRole('button', { name: 'Spočítat' }).click();
    const body = (await sent).postDataJSON() as {
      programCode?: string;
      estimates?: { program?: { code: string } | null };
    };
    await expect(page.getByTestId('offer-result').getByTestId('offer-margin')).toContainText('%');
    return body;
  };
  await load(json({ programCode: 'FIKT' }));
  const a = await compute();
  expect(a.programCode).toBe('FIKT');
  const marginA = await page.getByTestId('offer-result').getByTestId('offer-margin').textContent();

  // Import B only through programCode: the form, the request and the price are B's.
  await load(json({ programCode: 'FIKTB' }));
  await expect(select).toHaveValue('FIKTB');
  const bBody = await compute();
  expect(bBody.programCode).toBe('FIKTB');
  await expect(page.getByTestId('offer-result').getByTestId('offer-margin')).not.toHaveText(
    marginA!,
  );

  // An unknown programme: the whole import is refused, B stays.
  await load(json({ programCode: 'NEEXISTUJE' }));
  await expect(page.getByTestId('offer-form').getByRole('alert')).toContainText(
    'program NEEXISTUJE v Nastavení ekonomiky k dnešku neplatí',
  );
  await expect(select).toHaveValue('FIKTB');

  // An unknown settings code next to a typed programme: the typed one wins (the contract), the
  // import is taken and the ignored code is not kept in the choice.
  await load(
    json({
      programCode: 'NEEXISTUJE',
      estimates: { program: programBody('SIM', '10', null).program },
    }),
  );
  await expect(page.getByText('program NEEXISTUJE v Nastavení ekonomiky')).toHaveCount(0);
  const sim = await compute();
  expect(sim.programCode).toBeUndefined();
  expect(sim.estimates?.program?.code).toBe('SIM');
  const group = page.getByTestId('offer-group-program');
  if (!(await group.evaluate((d) => (d as HTMLDetailsElement).open)))
    await group.locator(':scope > summary').click();
  await page.getByLabel('Kód programu', { exact: true }).fill('');
  await expect(select).toHaveValue('');

  // Right after, with SIM's positions still typed: choosing B explicitly computes exactly B —
  // nothing of SIM sent, the price the same as B's from a clean import of the same inputs.
  const left = page.getByTestId('offer-program-typed-left');
  await expect(left).toContainText('nemají kód programu. Vyplňte ho');
  // Nothing chosen yet: the typed rows without a code are still an incomplete programme, refused
  // before anything is sent.
  let posted = 0;
  const count = (r: { url: () => string }) => {
    if (r.url().includes('/offer-quote/preview')) posted++;
  };
  page.on('request', count);
  await page.getByRole('button', { name: 'Spočítat' }).click();
  await expect(page.getByTestId('offer-form').getByRole('alert').first()).toContainText(
    'Zkontrolujte vstupy',
  );
  page.off('request', count);
  expect(posted).toBe(0);
  await select.selectOption('FIKTB');
  await expect(left).toContainText('nepoužijí – počítá se s programem');
  const quoted = page.waitForResponse((r) => r.url().includes('/offer-quote/preview'));
  const chosen = await compute();
  expect(chosen.programCode).toBe('FIKTB');
  expect(chosen.estimates?.program ?? null).toBeNull();
  const uiQuote = (await (await quoted).json()) as Record<string, unknown>;
  const clean = await page.request.post('/api/admin/finance/offer-quote/preview', {
    headers: { Origin: new URL(page.url()).origin },
    data: bBody,
  });
  expect(clean.status(), await clean.text()).toBe(200);
  const cleanQuote = (await clean.json()) as Record<string, unknown>;
  expect(cleanQuote.economics).toBeTruthy();
  for (const k of ['economics', 'breakEvenPricePerRoomMonth', 'totals', 'comparison'])
    expect(uiQuote[k], k).toEqual(cleanQuote[k]);

  // No programme in the import: never A or B silently — the step asks for one.
  await load(json({}));
  await expect(select).toHaveValue('');
  await expect(page.getByTestId('offer-next')).toContainText(/Další krok:\s*Program a produkty/);

  // A typed (simulation) programme wins over a settings one in the same import.
  await load(
    json({
      programCode: 'FIKTB',
      estimates: { program: programBody('SIM', '10', null).program },
    }),
  );
  const typed = await compute();
  expect(typed.programCode).toBeUndefined();
  expect(typed.estimates?.program?.code).toBe('SIM');
});
