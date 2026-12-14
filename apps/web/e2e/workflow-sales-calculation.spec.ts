import { randomUUID } from 'node:crypto';
import { expect, test, type APIResponse, type Page } from '@playwright/test';

/**
 * Obchod → Akvizice → Interní kalkulace (first cut): a fictitious prospect, Finance's default price
 * list (CZK, this run's own version) and zone default routes (synthetic rates, own database).
 * Revenue from the price list, every input with its origin, missing inputs as "Chybí" and no
 * contribution until complete; a manual price; nothing is created — no hotel, no contract.
 */
test.use({ storageState: 'e2e/.auth/admin.json', timezoneId: 'Europe/Prague' });

const month = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
})
  .format(new Date())
  .slice(0, 7);
const tag = randomUUID().slice(0, 4);
let prospect = '';

async function json<T>(res: APIResponse): Promise<T> {
  expect(res.status(), await res.text()).toBeLessThan(300);
  return (await res.json()) as T;
}

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newContext({ storageState: 'e2e/.auth/admin.json' });
  const r = admin.request;
  const prices = await json<{ revision: number; currency: string; effectiveFrom: string }[]>(
    await r.get('/api/admin/finance/billing/price-list'),
  );
  const seen = prices
    .filter((p) => p.currency === 'CZK' && p.effectiveFrom === month)
    .sort((a, b) => b.revision - a.revision)[0];
  await json(
    await r.post('/api/admin/finance/billing/price-list', {
      data: {
        requestId: randomUUID(),
        expectedRevision: seen?.revision ?? null,
        currency: 'CZK',
        pricePerRoomMonth: '95.50',
        effectiveFrom: month,
        reason: 'Výchozí cena (syntetická, e2e kalkulace)',
      },
    }),
  );
  const rate = async (
    direction: 'OUTBOUND' | 'RETURN',
    price: string,
    zone: [string, string] = ['79000', '79099'],
    surcharges: { label: string; kind: string; value: string }[] = [],
  ) =>
    (
      await json<{ code: string }>(
        await r.post('/api/admin/finance/transport-rates', {
          data: {
            requestId: randomUUID(),
            carrier: 'PPL',
            service: `E2E kalkulace ${direction} ${tag}`,
            siteCode: 'CZ-PREROV-01',
            countryCode: 'CZ',
            postalFrom: zone[0],
            postalTo: zone[1],
            direction,
            model: 'PER_CRATE',
            palletUnit: null,
            version: {
              effectiveFrom: `${month}-01`,
              source: 'QUOTE',
              cratePrice: price,
              cratesPerPallet: null,
              palletTareKg: null,
              palletLengthMm: null,
              palletWidthMm: null,
              palletHeightMm: null,
              stackable: null,
              volumetricKgPerM3: null,
              minChargeableKg: null,
              chargeableStepKg: null,
              bands: [],
              surcharges,
              reason: 'syntetická sazba (e2e)',
            },
          },
        }),
      )
    ).code;
  for (const [direction, price] of [
    ['OUTBOUND', '150'],
    ['RETURN', '60'],
  ] as const)
    await json(
      await r.post('/api/admin/finance/transport-routes', {
        data: {
          requestId: randomUUID(),
          scope: 'ZONE',
          direction,
          siteCode: 'CZ-PREROV-01',
          countryCode: 'CZ',
          postalFrom: '79000',
          postalTo: '79099',
          hotelId: null,
          version: {
            effectiveFrom: `${month}-01`,
            rateCode: await rate(direction, price),
            reason: 'výchozí trasa (e2e)',
          },
        },
      }),
    );
  // A second zone (791xx): both directions with a fixed fee per shipment (Dodání 100 Kč, Svoz
  // 50 Kč), each billed apart by its own rate.
  for (const [direction, code] of [
    [
      'OUTBOUND',
      await rate(
        'OUTBOUND',
        '150',
        ['79100', '79199'],
        [{ label: 'Poplatek za zásilku', kind: 'PER_SHIPMENT', value: '100' }],
      ),
    ],
    [
      'RETURN',
      await rate(
        'RETURN',
        '60',
        ['79100', '79199'],
        [{ label: 'Poplatek za svoz', kind: 'PER_SHIPMENT', value: '50' }],
      ),
    ],
  ] as const)
    await json(
      await r.post('/api/admin/finance/transport-routes', {
        data: {
          requestId: randomUUID(),
          scope: 'ZONE',
          direction,
          siteCode: 'CZ-PREROV-01',
          countryCode: 'CZ',
          postalFrom: '79100',
          postalTo: '79199',
          hotelId: null,
          version: {
            effectiveFrom: `${month}-01`,
            rateCode: code,
            reason: 'zóna s poplatkem (e2e)',
          },
        },
      }),
    );
  prospect = (
    await json<{ code: string }>(
      await r.post('/api/admin/sales/prospects', {
        data: {
          requestId: randomUUID(),
          name: `Hotel Kalkulace ${tag}`,
          countryCode: 'CZ',
          city: 'Jeseník',
          addressLine1: null,
          addressLine2: null,
          postalCode: '790 01',
          roomsEstimate: 120,
          accommodationType: null,
          website: null,
          source: null,
          priority: null,
          note: null,
          ownerId: null,
          contact: null,
          acknowledgeDuplicates: true,
        },
      }),
    )
  ).code;
  await admin.close();
});

const line = (page: Page, key: string) => page.locator(`[data-testid=calc-line][data-key=${key}]`);

test('Interní kalkulace: price list revenue, origins, "Chybí" until complete, then contribution in CZK and %', async ({
  page,
}) => {
  const hotelsBefore = (await json<unknown[]>(await page.request.get('/api/admin/hotels'))).length;
  await page.goto(`/sales/prospects/${prospect}`);
  await page
    .getByTestId('prospect-calculation')
    .getByRole('link', { name: 'Interní kalkulace' })
    .click();
  await expect(page).toHaveURL(new RegExp(`/sales/prospects/${prospect}/calculation$`));

  // The first preview from the prospect's own data: revenue from the price list, the rest missing.
  await expect(line(page, 'REVENUE')).toHaveAttribute('data-origin', 'DEFAULT_PRICE_LIST');
  await expect(line(page, 'REVENUE')).toContainText('120 pokojů × 95,50 CZK');
  await expect(line(page, 'REVENUE')).toContainText('11 460,00');
  await expect(line(page, 'DIRECT')).toContainText('Chybí');
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('Chybí');
  await expect(page.getByTestId('calc-contribution')).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('calc-incomplete')).toContainText('Neúplné');

  // Estimates in: direct costs, crates there and back (zone default route), commission.
  const form = page.getByTestId('calc-inputs');
  await form.getByLabel('Přímé náklady za měsíc, Kč (ruční odhad)').fill('4200,50');
  await form.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await form.getByLabel('Beden za měsíc – dodání (odhad)').fill('6');
  await form.getByLabel('Beden za měsíc – svoz (odhad)').fill('5');
  await form.getByLabel('Provize, % z obratu').fill('10');
  await form.getByRole('button', { name: 'Spočítat' }).click();
  await expect(line(page, 'DIRECT')).toHaveAttribute('data-origin', 'MANUAL_ESTIMATE');
  await expect(line(page, 'TRANSPORT_OUT')).toHaveAttribute('data-origin', 'ROUTE_RATE');
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('900,00');
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('300,00');
  await expect(line(page, 'COMMISSION')).toContainText('1 146,00');
  await expect(page.getByTestId('calc-costs')).toContainText('6 546,50');
  await expect(page.getByTestId('calc-contribution')).toContainText('4 913,50');
  await expect(page.getByTestId('calc-contribution')).toContainText('42,88 %');
  await expect(page.getByTestId('calc-incomplete')).toHaveCount(0);

  // A manual price beats the price list; a typo is refused, nothing computed from it.
  await form.getByLabel('Cena za pokoj a měsíc (prázdné = výchozí ceník)').fill('100');
  await form.getByRole('button', { name: 'Spočítat' }).click();
  await expect(line(page, 'REVENUE')).toHaveAttribute('data-origin', 'MANUAL');
  await expect(line(page, 'REVENUE')).toContainText('12 000,00');
  await form.getByLabel('Přímé náklady za měsíc, Kč (ruční odhad)').fill('12abc');
  await form.getByRole('button', { name: 'Spočítat' }).click();
  await expect(form.getByRole('alert')).toContainText('Zkontrolujte čísla');
  // The result on screen belongs to the previous inputs: marked as such, never read as current.
  await expect(page.getByTestId('calc-result')).toHaveAttribute('data-stale', 'true');
  await expect(page.getByTestId('calc-stale')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Předchozí výsledek' })).toBeVisible();

  // Nothing was created: no hotel (and contracts stay as they are — no call touches them).
  expect((await json<unknown[]>(await page.request.get('/api/admin/hotels'))).length).toBe(
    hotelsBefore,
  );
});

test('Interní kalkulace: desktop and phone widths without horizontal scroll', async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/sales/prospects/${prospect}/calculation`);
    await expect(page.getByTestId('calc-result')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `horizontal scroll at ${width}px`).toBeLessThanOrEqual(0);
    if (process.env.AYVO_SHOTS)
      await page.screenshot({
        path: `${process.env.AYVO_SHOTS}/calc-${width}.png`,
        fullPage: true,
      });
  }
});

test('Interní kalkulace: whole numbers only, a manual price 0, the previous result marked', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/sales/prospects/${prospect}/calculation`);
  const form = page.getByTestId('calc-inputs');
  const compute = form.getByRole('button', { name: 'Spočítat' });
  await expect(page.getByTestId('calc-result')).toBeVisible();

  // Every input complete, then the result is current.
  await form.getByLabel('Přímé náklady za měsíc, Kč (ruční odhad)').fill('4200,50');
  await form.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await form.getByLabel('Beden za měsíc – dodání (odhad)').fill('6');
  await form.getByLabel('Beden za měsíc – svoz (odhad)').fill('5');
  await form.getByLabel('Provize, % z obratu').fill('10');
  await compute.click();
  await expect(page.getByTestId('calc-contribution')).toContainText('42,88 %');
  await expect(page.getByTestId('calc-result')).not.toHaveAttribute('data-stale', 'true');

  // Whole numbers typed in full: 2.5 and 2abc are refused (never rounded or cut to 2), as is
  // a room count of 0; the shown result is marked as the previous one meanwhile.
  for (const [label, value] of [
    ['Beden za měsíc – dodání (odhad)', '2.5'],
    ['Beden za měsíc – dodání (odhad)', '2abc'],
    ['Beden za měsíc – svoz (odhad)', '-1'],
    ['Pokoje', '0'],
  ] as const) {
    await form.getByLabel(label).fill(value);
    await compute.click();
    await expect(form.getByRole('alert')).toContainText('celá čísla');
    await expect(page.getByTestId('calc-result')).toHaveAttribute('data-stale', 'true');
    await expect(page.getByTestId('calc-contribution')).toContainText('42,88 %'); // the old one, dimmed
  }
  await form.getByLabel('Pokoje').fill('120');
  await form.getByLabel('Beden za měsíc – dodání (odhad)').fill('6');
  await form.getByLabel('Beden za měsíc – svoz (odhad)').fill('5');

  // A manual price 0 is legal: the contribution in Kč, no percentage of a zero revenue.
  await form.getByLabel('Cena za pokoj a měsíc (prázdné = výchozí ceník)').fill('0');
  await compute.click();
  await expect(line(page, 'REVENUE')).toContainText('0,00');
  await expect(page.getByTestId('calc-contribution')).toContainText('−5 400,50');
  await expect(page.getByTestId('calc-contribution')).toContainText('% nelze (obrat 0)');
  await expect(page.getByTestId('calc-result')).not.toHaveAttribute('data-stale', 'true');
  await expect(form.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Interní kalkulace: visits per month — return with the delivery, a separate return, a missing count, one trip price', async ({
  page,
}) => {
  await page.goto(`/sales/prospects/${prospect}/calculation`);
  const form = page.getByTestId('calc-inputs');
  const compute = form.getByRole('button', { name: 'Spočítat' });
  const contribution = page.getByTestId('calc-contribution');
  await expect(page.getByTestId('calc-result')).toBeVisible();
  await form.getByLabel('Přímé náklady za měsíc, Kč (ruční odhad)').fill('4200,50');
  await form.getByLabel('Provozovna').selectOption('CZ-PREROV-01');
  await form.getByLabel('PSČ').fill('791 01');
  await form.getByLabel('Beden za měsíc – dodání (odhad)').fill('6');
  await form.getByLabel('Beden za měsíc – svoz (odhad)').fill('5');
  await form.getByLabel('Provize, % z obratu').fill('10');
  const mode = form.getByRole('combobox', { name: /^Svoz/ });
  await expect(mode).toHaveValue('WITH_DELIVERY'); // the default
  await expect(form.getByLabel('Počet samostatných svozů za měsíc (odhad)')).toHaveCount(0);
  await expect(form).toContainText('Sdílí se jen počet');

  // No count: both fee directions "Chybí počet zásilek", no contribution.
  await compute.click();
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('Chybí počet zásilek');
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('Chybí počet zásilek');
  await expect(contribution).toHaveAttribute('data-unknown', 'true');

  // Svoz při dodání: one count for both, each direction its own rate and fee — a monthly estimate.
  await form.getByLabel('Počet návštěv za měsíc (odhad)').fill('2');
  await compute.click();
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('1 100,00'); // 6 × 150 + 2 × 100
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('400,00'); // 5 × 60 + 2 × 50
  for (const key of ['TRANSPORT_OUT', 'TRANSPORT_RETURN'])
    await expect(line(page, key)).toHaveAttribute('data-monthly-estimate', 'true');
  await expect(line(page, 'TRANSPORT_OUT')).toContainText(
    'měsíční odhad – není fakturovaná částka',
  );
  await expect(contribution).toContainText('4 613,50');
  await expect(contribution).toContainText('40,26 %');
  if (process.env.AYVO_SHOTS)
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({
        path: `${process.env.AYVO_SHOTS}/calc-visits-${width}.png`,
        fullPage: true,
      });
    }

  // More visits than crates back while sharing the count: the return says to choose a separate one.
  await form.getByLabel('Počet návštěv za měsíc (odhad)').fill('6');
  await compute.click();
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('Počet neodpovídá bednám');
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('zvolte samostatný svoz');
  await expect(contribution).toHaveAttribute('data-unknown', 'true');

  // Samostatný svoz: its own count; missing → the return is missing; 1 → 5 × 60 + 50.
  await form.getByLabel('Počet návštěv za měsíc (odhad)').fill('2');
  await mode.selectOption('SEPARATE');
  const separate = form.getByLabel('Počet samostatných svozů za měsíc (odhad)');
  await compute.click();
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('Chybí počet zásilek');
  await separate.fill('1');
  await compute.click();
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('350,00');
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('1 100,00');
  await expect(contribution).toContainText('40,69 %');
  await separate.fill('2.5');
  await compute.click();
  await expect(form.getByRole('alert')).toContainText('celá čísla');

  // One price for the whole trip (or unknown whether the return is in it): never a complete
  // result from two rates — the return unpriced, the hint says not to enter the price twice.
  await mode.selectOption('WITH_DELIVERY_JOINT_PRICE');
  await expect(form).toContainText('nepatří do obou směrů');
  await compute.click();
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('Společná cena cesty');
  await expect(line(page, 'TRANSPORT_RETURN')).not.toContainText('350,00');
  await expect(contribution).toHaveAttribute('data-unknown', 'true');
  await expect(page.getByTestId('calc-incomplete')).toContainText('Neúplné');

  // No crates back: the return is 0 whatever the mode or the shared count.
  await mode.selectOption('WITH_DELIVERY');
  await form.getByLabel('Beden za měsíc – svoz (odhad)').fill('0');
  await compute.click();
  await expect(line(page, 'TRANSPORT_RETURN')).toContainText('0,00');
  await expect(line(page, 'TRANSPORT_OUT')).toContainText('1 100,00');
  await expect(page.getByTestId('calc-result')).not.toHaveAttribute('data-stale', 'true');
});
