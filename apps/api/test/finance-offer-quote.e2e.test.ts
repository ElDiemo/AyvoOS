import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { offerQuoteSchema, type OfferQuote, type OfferQuoteInput } from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Kalkulace nabídky, the economic model (doc 072) through the real API on the per-run
 * database: the anonymized Stockholm reference (tariff-independent control values), a complete
 * variant with explicit test estimates, identical hotels with their own logistics, the group
 * price and its loss warning, route-priced transport and the trust states. Synthetic and
 * reference values only — nothing written to shared data, no final prices for a customer.
 */
const P = '/api/admin/finance/offer-quote/preview';
const reference = JSON.parse(
  readFileSync(new URL('./fixtures/offer-reference-stockholm.json', import.meta.url), 'utf8'),
) as OfferQuoteInput;
const T = (value: string, source: string) => ({ value, source, status: 'ESTIMATED' as const });
/** Explicit test estimates (labelled), never a real tariff or price. */
const complete = (o: Partial<OfferQuoteInput> = {}): OfferQuoteInput => ({
  ...reference,
  hotels: reference.hotels.map((h) => ({
    ...h,
    transportOutboundEstimate: T('5000', 'syntetický odhad expedice pro test, ne tarif'),
    transportReturnEstimate: T('3000', 'syntetický odhad svozu pro test, ne tarif'),
  })),
  estimates: {
    ...reference.estimates,
    // A synthetic variant of doc 072's worked example, not a real crate (those hold 40, ADR 0021).
    crateCapacity: T('24', 'syntetická varianta testu, ne skutečná přepravka'),
    crateRoundsInCirculation: T('2', 'předpoklad: přepravky u hotelu a v oběhu (mytí, cesta)'),
    holdersPerRoom: T('1', 'předpoklad: jeden držák na koupelnu (otevřená otázka)'),
    brandingPerHotelCzk: T('0', 'nezadáno v referenci – vědomá nula pro test'),
    installationPerRoomCzk: T('0', 'nezadáno v referenci – vědomá nula pro test'),
  },
  ...o,
});

describe.skipIf(!hasDatabase)('Finance → Kalkulace nabídky: economic model (doc 072)', () => {
  let f: FinanceTestApp;
  const quote = async (body: OfferQuoteInput) => {
    const res = await f.post(P).send(body);
    expect(res.status, JSON.stringify(res.body).slice(0, 500)).toBe(200);
    return offerQuoteSchema.parse(res.body) as OfferQuote;
  };

  /** A synthetic per-crate rate and zone route (run-unique site) for the transport tests. */
  const route = async (
    site: string,
    country: string,
    direction: 'OUTBOUND' | 'RETURN',
    price: string,
    postal: [string, string] | null = null,
  ) => {
    const today = pragueDay();
    const rate = await f.post('/api/admin/finance/transport-rates').send({
      requestId: randomUUID(),
      carrier: 'PPL',
      service: `E2E nabídka ${direction} ${randomUUID().slice(0, 4)}`,
      siteCode: site,
      countryCode: country,
      postalFrom: postal?.[0] ?? null,
      postalTo: postal?.[1] ?? null,
      direction,
      model: 'PER_CRATE',
      palletUnit: null,
      version: {
        effectiveFrom: today,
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
        surcharges: [],
        reason: 'syntetická sazba (e2e)',
      },
    });
    expect(rate.status, JSON.stringify(rate.body)).toBe(201);
    const r = await f.post('/api/admin/finance/transport-routes').send({
      requestId: randomUUID(),
      scope: 'ZONE',
      direction,
      siteCode: site,
      countryCode: country,
      postalFrom: postal?.[0] ?? null,
      postalTo: postal?.[1] ?? null,
      hotelId: null,
      version: {
        effectiveFrom: today,
        rateCode: (rate.body as { code: string }).code,
        reason: 'e2e',
      },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const noTransport = {
    transportOutboundEstimate: null,
    transportReturnEstimate: null,
    transportJointEstimate: null,
  };
  beforeAll(async () => {
    f = await createFinanceTestApp();
  });
  afterAll(async () => {
    await f?.close();
  });

  it('Stockholm reference: tariff-independent control values; incomplete without capacity, holders and transport', async () => {
    const q = await quote(reference);
    expect(q.roomsTotal).toBe(1215);
    const guestNights = q.hotels.reduce((s, h) => s + Number(h.guestNightsYear), 0);
    expect(guestNights.toFixed(3)).toBe('480283.425');
    expect(q.totals.usedLitresYear).toBe('17290.203');
    expect(q.totals.exchangesMonth).toBe('4851.348');
    expect(q.totals.purchasedLitresMonth).toBe('1633.617');
    expect(q.totals.revenueMonth).toBe('35113.50');
    expect(q.totals.revenueYear).toBe('421362.00');
    // Nothing invented: the missing inputs make it incomplete, without economics.
    expect(q.trust).toBe('INCOMPLETE');
    expect(q.economics).toBeNull();
    const missing = q.params.filter((p) => p.status === 'MISSING').map((p) => p.key);
    expect(missing).toEqual(
      expect.arrayContaining(['crateCapacity', 'holdersPerRoom', 'brandingPerHotelCzk']),
    );
    expect(q.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_OUTBOUND')!.amount).toBeNull();
    // Historical units are shown only.
    expect(q.hotels.map((h) => h.historicalUnitsPerYear)).toEqual([19000, 16000, 6000]);
    expect(q.warnings.join(' ')).toContain('Historická spotřeba je jen zobrazená');
  });

  it('complete variant at 28.90 EUR: every cost traceable, central overhead once, indicative', async () => {
    const q = await quote(complete());
    expect(q.trust).toBe('INDICATIVE');
    expect(q.hotels.map((h) => h.directMonthCzk)).toEqual(['160669.20', '146226.14', '123046.41']);
    expect(q.hotels.map((h) => h.cratesPerDelivery)).toEqual([78, 72, 59]);
    expect(q.central.filter((l) => l.key === 'CENTRAL')).toHaveLength(1);
    expect(q.central[0]!.amount).toBe('50000.00');
    expect(q.totals).toMatchObject({
      directMonthCzk: '429941.75',
      costsExclCommissionMonthCzk: '479941.75',
      investmentCzk: '1679105.01',
    });
    expect(q.economics).toMatchObject({
      pricePerRoomMonth: '28.90',
      pricePerRoomDay: '0.95',
      revenueMonth: '35113.50',
      revenueMonthCzk: '860280.75',
      resultAfterOverheadMonthCzk: '380339.00',
      economicMarginPercent: '44.21',
    });
    expect(q.breakEvenPricePerRoomMonth).toBe('16.13');
    // Each line names its calculation and source.
    const soap = q.hotels[0]!.lines.find((l) => l.key === 'COSMETICS:SOAP')!;
    expect(soap.source).toContain('referenční nabídka CAHM');
    expect(soap.estimated).toBe(true);
    // Prices × scenarios side by side.
    expect(q.comparison.map((c) => c.scenario)).toEqual(['LOW', 'MID', 'PLAN', 'HIGH']);
    const low = q.comparison.find((c) => c.scenario === 'LOW')!;
    const high = q.comparison.find((c) => c.scenario === 'HIGH')!;
    expect(Number(low.resultMonthCzk)).toBeGreaterThan(Number(high.resultMonthCzk));
  });

  it('recommended price by the economic margin: rounded up to the step, everything from it', async () => {
    const q = await quote(
      complete({
        pricing: {
          mode: 'TARGET',
          method: 'ECONOMIC',
          manualPricePerRoomMonth: null,
          comparePrices: ['28.90'],
        },
        estimates: {
          ...complete().estimates,
          targetMarginPercent: T('33', 'požadovaná marže pro test'),
          priceStep: T('0.10', 'cenový krok EUR pro test'),
        },
      }),
    );
    expect(q.recommendedPricePerRoomMonth).toBe('24.10');
    expect(q.economics!.pricePerRoomMonth).toBe('24.10');
    expect(Number(q.economics!.economicMarginPercent)).toBeGreaterThanOrEqual(33);
    expect(q.methodology).toContain('ekonomická marže');
    expect(q.comparison.map((c) => c.pricePerRoomMonth)).toContain('28.90');
  });

  it('5 identical hotels of 400 rooms: each its own logistics, never one 2 000-room shipment', async () => {
    const one = { ...complete().hotels[0]!, name: 'Syntetický hotel', rooms: 400 };
    const asCount = await quote(complete({ hotels: [{ ...one, count: 5 }] }));
    const asRows = await quote(
      complete({ hotels: Array.from({ length: 5 }, (_, i) => ({ ...one, name: `H${i}` })) }),
    );
    const big = await quote(complete({ hotels: [{ ...one, rooms: 2000 }] }));
    expect(asCount.totals.directMonthCzk).toBe(asRows.totals.directMonthCzk);
    expect(asCount.hotels[0]!.cratesPerDelivery).toBe(asRows.hotels[0]!.cratesPerDelivery);
    expect(asCount.hotels[0]!.cratesPerDelivery! * 5).toBeGreaterThanOrEqual(
      big.hotels[0]!.cratesPerDelivery!,
    );
    // Five hotels carry five hotel fixed costs and five transports; one 2 000-room hotel one.
    expect(Number(asCount.totals.directMonthCzk)).toBeGreaterThan(
      Number(big.totals.directMonthCzk),
    );
    expect(asCount.roomsTotal).toBe(2000);
  });

  it('a group price from total costs and rooms; a loss-making hotel is flagged', async () => {
    const base = complete().hotels[0]!;
    const q = await quote(
      complete({
        pricing: {
          mode: 'MANUAL',
          method: 'ECONOMIC',
          manualPricePerRoomMonth: '20.00',
          comparePrices: [],
        },
        hotels: [
          { ...base, name: 'Velký hotel', rooms: 800 },
          { ...base, name: 'Malý hotel', rooms: 20 },
        ],
      }),
    );
    expect(q.hotels[1]!.atGroupPrice!.loss).toBe(true);
    expect(q.warnings.join(' ')).toContain('„Malý hotel“ je při společné ceně ztrátový');
    expect(q.hotels[0]!.atGroupPrice!.loss).toBe(false);
  });

  it('simulation values never make a calculation verified, even when marked confirmed', async () => {
    const all = complete();
    const estimates = Object.fromEntries(
      Object.entries(all.estimates!).map(([k, v]) =>
        k === 'program' || !v ? [k, v] : [k, { ...(v as object), status: 'CONFIRMED' }],
      ),
    );
    const program = all.estimates!.program!;
    const q = await quote({
      ...all,
      hotels: all.hotels.map((h) => ({
        ...h,
        transportOutboundEstimate: {
          ...h.transportOutboundEstimate!,
          status: 'CONFIRMED' as const,
        },
        transportReturnEstimate: { ...h.transportReturnEstimate!, status: 'CONFIRMED' as const },
      })),
      estimates: {
        ...estimates,
        program: {
          ...program,
          products: program.products.map((p) => ({ ...p, normsStatus: 'CONFIRMED' as const })),
        },
      },
    });
    expect(q.trust).toBe('INDICATIVE');
  });

  it('a national route prices the hotel its own way (per crate, both directions apart)', async () => {
    const site = `ZZ-OE-${randomUUID().slice(0, 6).toUpperCase()}`;
    const today = pragueDay();
    for (const direction of ['OUTBOUND', 'RETURN'] as const) {
      const rate = await f.post('/api/admin/finance/transport-rates').send({
        requestId: randomUUID(),
        carrier: 'PPL',
        service: `E2E ekonomika ${direction}`,
        siteCode: site,
        countryCode: 'IS',
        postalFrom: null,
        postalTo: null,
        direction,
        model: 'PER_CRATE',
        palletUnit: null,
        version: {
          effectiveFrom: today,
          source: 'QUOTE',
          cratePrice: direction === 'OUTBOUND' ? '100' : '40',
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
          surcharges: [],
          reason: 'syntetická sazba (e2e)',
        },
      });
      expect(rate.status, JSON.stringify(rate.body)).toBe(201);
      const route = await f.post('/api/admin/finance/transport-routes').send({
        requestId: randomUUID(),
        scope: 'ZONE',
        direction,
        siteCode: site,
        countryCode: 'IS',
        postalFrom: null,
        postalTo: null,
        hotelId: null,
        version: {
          effectiveFrom: today,
          rateCode: (rate.body as { code: string }).code,
          reason: 'e2e',
        },
      });
      expect(route.status, JSON.stringify(route.body)).toBe(201);
    }
    const h = {
      ...complete().hotels[0]!,
      countryCode: 'IS',
      siteCode: site,
      transportOutboundEstimate: null,
      transportReturnEstimate: null,
    };
    const q = await quote(complete({ hotels: [h] }));
    for (const key of ['TRANSPORT_OUTBOUND', 'TRANSPORT_RETURN']) {
      const t = q.hotels[0]!.lines.find((l) => l.key === key)!;
      expect(t.source).toContain('trasy: tam');
      // A route price is a planning figure (no W1 weights, returns assumed): never verified.
      expect(t.source).toContain('plánovací předpoklad');
      expect(t.estimated).toBe(true);
      expect(Number(t.amount)).toBeGreaterThan(0);
    }
    expect(q.trust).not.toBe('VERIFIED');
  });

  it('one written price for the whole trip counts once; never together with the directions', async () => {
    const h = complete().hotels[0]!;
    const joint = {
      ...h,
      transportOutboundEstimate: null,
      transportReturnEstimate: null,
      transportJointEstimate: T('8000', 'syntetická cena celé cesty pro test'),
    };
    const q = await quote(complete({ hotels: [joint] }));
    const transport = q.hotels[0]!.lines.filter((l) => l.group === 'TRANSPORT');
    expect(transport.map((l) => [l.key, l.amount])).toEqual([['TRANSPORT_JOINT', '8000.00']]);
    await f
      .post(P)
      .send(complete({ hotels: [{ ...joint, transportOutboundEstimate: T('1', 'x') }] }))
      .expect(400);
  });

  it('one recipe price for two positions (#10423 soap and shower gel): one change reprices both', async () => {
    const base = await quote(complete());
    const recipes = complete().estimates!.program!.recipes.map((r) =>
      r.ref === '#10423' ? { ...r, price: { ...r.price!, amount: '39.3802' } } : r,
    );
    const doubled = await quote(
      complete({
        estimates: {
          ...complete().estimates,
          program: { ...complete().estimates!.program!, recipes },
        },
      }),
    );
    const amount = (q: OfferQuote, key: string) =>
      Number(q.hotels[0]!.lines.find((l) => l.key === key)!.amount);
    for (const key of ['COSMETICS:SOAP', 'COSMETICS:SHOWER'])
      expect(amount(doubled, key)).toBeCloseTo(amount(base, key) * 2, 1);
    expect(amount(doubled, 'COSMETICS:SHAMPOO')).toBe(amount(base, 'COSMETICS:SHAMPOO'));
  });

  it('central overhead apart from the commercial reserve; crates in circulation are a documented input', async () => {
    const q = await quote(complete());
    expect(q.central.map((l) => l.key)).toEqual(['CENTRAL', 'RESERVE']);
    expect(q.central[1]!.amount).toBe('0.00');
    const noRounds = await quote(
      complete({ estimates: { ...complete().estimates, crateRoundsInCirculation: null } }),
    );
    expect(noRounds.totals.investmentCzk).toBeNull();
    expect(noRounds.trust).toBe('INCOMPLETE');
  });

  it('the primary price is never a comparison price; a manual price has revenue without the costs', async () => {
    const target = await quote({
      ...reference,
      pricing: {
        mode: 'TARGET',
        method: 'ECONOMIC',
        manualPricePerRoomMonth: null,
        comparePrices: ['25.00'],
      },
    });
    expect(target.trust).toBe('INCOMPLETE');
    expect(target.recommendedPricePerRoomMonth).toBeNull();
    expect(target.totals.revenueMonth).toBeNull();
    expect(
      target.comparison.find((c) => c.pricePerRoomMonth === '25.00')!.resultMonthCzk,
    ).toBeNull();
    const manual = await quote({
      ...reference,
      pricing: {
        mode: 'MANUAL',
        method: 'ECONOMIC',
        manualPricePerRoomMonth: '25.00',
        comparePrices: [],
      },
    });
    expect(manual.totals.revenueMonth).toBe('30375.00'); // 1 215 × 25
    expect(manual.economics).toBeNull();
  });

  it('without a programme no false zeros: volumes and per-exchange costs unknown', async () => {
    const q = await quote({ ...reference, estimates: { ...reference.estimates, program: null } });
    expect(q.totals.usedLitresYear).toBeNull();
    expect(q.totals.exchangesMonth).toBeNull();
    expect(q.hotels[0]!.lines.find((l) => l.key === 'LABOUR')!.amount).toBeNull();
    expect(q.trust).toBe('INCOMPLETE');
  });

  it('refuses impossible inputs with a clear 400 before any calculation', async () => {
    const bad = async (o: Record<string, unknown>, estimates: Record<string, unknown> = {}) => {
      const res = await f
        .post(P)
        .send({ ...complete(), ...o, estimates: { ...complete().estimates, ...estimates } });
      expect(res.status, JSON.stringify(o) + JSON.stringify(estimates)).toBe(400);
      return JSON.stringify(res.body);
    };
    const E = (value: string) => ({ value, source: 'test', status: 'ESTIMATED' });
    expect(await bad({}, { fxCzkPerEur: E('0') })).toContain('Kurz CZK/EUR');
    expect(await bad({}, { residualPercent: E('100') })).toContain('Zbytek');
    expect(await bad({}, { fillLossPercent: E('100') })).toContain('Ztráty');
    await bad({}, { crateCapacity: E('0') });
    await bad({}, { crateCapacity: E('2.5') });
    await bad({}, { priceStep: E('0') });
    await bad({}, { priceStep: E('0.001') });
    await bad({}, { holdersPerRoom: E('1.5') });
    await bad({}, { paybackMonths: E('0') });
    const recipes = complete().estimates!.program!.recipes.map((r, i) =>
      i === 0 ? { ...r, price: { ...r.price!, perLitres: '0' } } : r,
    );
    await bad({}, { program: { ...complete().estimates!.program!, recipes } });
    await bad({ hotels: [{ ...complete().hotels[0]!, occupancyPercent: '101' }] });
    await bad({ hotels: [{ ...complete().hotels[0]!, guestsPerOccupiedRoom: '0' }] });
    await bad({
      pricing: {
        mode: 'MANUAL',
        method: 'ECONOMIC',
        manualPricePerRoomMonth: '28.905',
        comparePrices: [],
      },
    });
    // A real zero stays valid (commission 0 %).
    await quote(
      complete({ estimates: { ...complete().estimates, commissionPercent: E('0') as never } }),
    );
  });

  it('one serving site per hotel: never directions of two sites; postal ranges need the code', async () => {
    const sfx = randomUUID().slice(0, 4).toUpperCase();
    const [a, b] = [`ZZ-OA-${sfx}`, `ZZ-OB-${sfx}`];
    await route(a, 'LI', 'OUTBOUND', '100');
    await route(b, 'LI', 'RETURN', '40');
    const h = { ...complete().hotels[0]!, countryCode: 'LI', ...noTransport };
    const unchosen = await quote(complete({ hotels: [h] }));
    expect(unchosen.warnings.join(' ')).toContain('vyberte obsluhující provozovnu');
    expect(unchosen.hotels[0]!.siteCode).toBeNull();
    expect(
      unchosen.hotels[0]!.lines.filter((l) => l.group === 'TRANSPORT').every(
        (l) => l.amount === null,
      ),
    ).toBe(true);
    const chosen = await quote(complete({ hotels: [{ ...h, siteCode: a }] }));
    expect(chosen.hotels[0]!.siteCode).toBe(a);
    expect(
      chosen.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_OUTBOUND')!.amount,
    ).not.toBeNull();
    // Site A has no return route: never B's return combined with A's delivery.
    expect(chosen.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_RETURN')!.amount).toBeNull();

    const c = `ZZ-OC-${sfx}`;
    await route(c, 'MT', 'OUTBOUND', '100', ['9000', '9099']);
    await route(c, 'MT', 'RETURN', '40', ['9000', '9099']);
    const m = { ...complete().hotels[0]!, countryCode: 'MT', siteCode: c, ...noTransport };
    const noPostal = await quote(complete({ hotels: [m] }));
    expect(noPostal.warnings.join(' ')).toContain('zadejte PSČ');
    const withPostal = await quote(complete({ hotels: [{ ...m, postalCode: '9050' }] }));
    expect(
      withPostal.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_RETURN')!.amount,
    ).not.toBeNull();
  });

  it('a documented direction estimate overrides the route for the simulation (source shown)', async () => {
    const site = `ZZ-OD-${randomUUID().slice(0, 4).toUpperCase()}`;
    await route(site, 'LU', 'OUTBOUND', '100');
    await route(site, 'LU', 'RETURN', '40');
    const h = {
      ...complete().hotels[0]!,
      countryCode: 'LU',
      siteCode: site,
      ...noTransport,
      transportOutboundEstimate: T('7777', 'doložená nabídka dopravce pro test'),
    };
    const q = await quote(complete({ hotels: [h] }));
    const out = q.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_OUTBOUND')!;
    expect(out.amount).toBe('7777.00');
    expect(out.source).toContain('nahrazuje trasu');
    expect(q.hotels[0]!.lines.find((l) => l.key === 'TRANSPORT_RETURN')!.source).toContain(
      'Provozovna',
    );
  });

  it('stress: 5 bottle exchanges per room and month instead of the norms', async () => {
    const q = await quote(
      complete({
        stress: true,
        estimates: {
          ...complete().estimates,
          stressExchangesPerRoomMonth: T('5', 'zátěžový scénář ze zadání'),
        },
      }),
    );
    expect(q.stress).toBe(true);
    expect(Number(q.totals.exchangesMonth)).toBeCloseTo(5 * 1215, 3);
  });

  it('a recipe linked to a catalogue product takes its FILL_LITRE rate (system, not an estimate)', async () => {
    const sfx = randomUUID().slice(0, 6).toUpperCase();
    const made = await request(f.core.app.getHttpServer())
      .post('/api/admin/catalog/products')
      .send({
        requestId: randomUUID(),
        code: `P-OQ-${sfx}`,
        name: `Syntetické mýdlo ${sfx}`,
        categoryCode: 'HAND_SOAP',
        nominalQuantity: '330',
        nominalUnitCode: 'ml',
        reason: 'test kalkulace nabídky',
      });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const code = (made.body as { code: string }).code;
    const rate = await f.post('/api/admin/finance/cost-rates').send({
      requestId: randomUUID(),
      kind: 'FILL_LITRE',
      subjectKey: code,
      amount: '80',
      effectiveFrom: pragueDay(),
      reason: 'syntetická sazba (e2e)',
      expectedRevision: null,
    });
    expect(rate.status, JSON.stringify(rate.body)).toBe(201);
    const program = complete().estimates!.program!;
    const recipes = program.recipes.map((r) =>
      r.ref === '#10422' ? { ...r, price: null, catalogProductCode: code } : r,
    );
    const q = await quote(
      complete({ estimates: { ...complete().estimates, program: { ...program, recipes } } }),
    );
    const line = q.hotels[0]!.lines.find((l) => l.key === 'COSMETICS:SHAMPOO')!;
    expect(line.source).toContain(`sazba náplně ${code}`);
    expect(line.amount).not.toBeNull();
    expect(Array.isArray(q.notes)).toBe(true);
  });

  it('simulation 25 EUR and a 25 % economic margin side by side; holders 1 vs 5 as a sensitivity', async () => {
    const at25 = await quote(
      complete({
        pricing: {
          mode: 'MANUAL',
          method: 'ECONOMIC',
          manualPricePerRoomMonth: '28.90',
          comparePrices: ['25.00'],
        },
      }),
    );
    const row25 = at25.comparison.find(
      (c) => c.pricePerRoomMonth === '25.00' && c.scenario === 'PLAN',
    )!;
    // 1 215 × 25 × 24.50 = 744 187.50 Kč revenue − 479 941.75 Kč costs.
    expect(row25.resultMonthCzk).toBe('264245.75');
    const m25 = await quote(
      complete({
        pricing: {
          mode: 'TARGET',
          method: 'ECONOMIC',
          manualPricePerRoomMonth: null,
          comparePrices: [],
        },
        estimates: {
          ...complete().estimates,
          targetMarginPercent: T('25', 'simulace 25 % (ne schválená cena)'),
          priceStep: T('0.10', 'cenový krok EUR pro test'),
        },
      }),
    );
    expect(m25.recommendedPricePerRoomMonth).toBe('21.50');
    const five = await quote(
      complete({
        estimates: {
          ...complete().estimates,
          holdersPerRoom: T('5', 'citlivost: 5 držáků na pokoj'),
        },
      }),
    );
    // 4 more holders × 1 215 rooms × 500 Kč ÷ 24 months = 101 250 Kč a month; 2 430 000 Kč invested.
    expect(Number(five.totals.costsExclCommissionMonthCzk) - 479941.75).toBeCloseTo(101250, 2);
    expect(Number(five.totals.investmentCzk) - 1679105.01).toBeCloseTo(2430000, 2);
  });

  it('labour by capacity (method B) replaces the summary rate: hours, FTE, owner economic vs cash', async () => {
    const m = (v: string) => T(v, 'časová norma pro test (min/výměna)');
    const q = await quote({
      ...complete(),
      labour: {
        method: 'CAPACITY',
        minutesPerExchange: {
          RECEIVING: m('0.2'),
          SORTING: m('0.2'),
          WASHING: m('0.3'),
          FILLING: m('0.5'),
          ASSEMBLY: m('0.3'),
          LABELLING: m('0.1'),
          PACKING: m('0.2'),
          DISPATCH: m('0.2'),
        },
        ownerSharePercent: T('100', 'výrobu zajišťuje majitel (simulace)'),
        employeeSharePercent: T('0', 'simulace'),
        externalSharePercent: T('0', 'simulace'),
        ownerReplacementHourlyCzk: T('300', 'náhrada majitele zaměstnancem (simulace)'),
        hoursPerFte: T('160', 'úvazek pro test'),
        availableFte: T('2', 'kapacita pro test'),
      },
    });
    expect(q.params.map((p) => p.key)).not.toContain('labourPerExchangeCzk');
    // 4 851.348 exchanges × 2 min = 161.7 h; 1.01 FTE of 2 available.
    expect(q.labour).toMatchObject({
      method: 'CAPACITY',
      hoursMonth: '161.7',
      fte: '1.01',
      utilisationPercent: '50.5',
      ownerCashCzk: '0.00',
      productionEmployeeCzk: '0.00',
    });
    expect(Number(q.labour.ownerEconomicCzk)).toBeCloseTo(48513.48, 1);
    expect(q.labour.costPerBottleCzk).toBe('10.00'); // 2 min × 300 Kč/h
    // One cash basis: result + the equipment allocation + the owner's unpaid work.
    const equipment = q.hotels
      .map(
        (h, i) => Number(h.lines.find((l) => l.key === 'EQUIPMENT')!.amount) * q.hotels[i]!.count,
      )
      .reduce((t, x) => t + x, 0);
    expect(
      Number(q.operatingCashMonthCzk) - Number(q.economics!.resultAfterOverheadMonthCzk),
    ).toBeCloseTo(Number(q.labour.ownerEconomicCzk) + equipment, 1);
    expect(q.params.find((p) => p.key === 'labour.minutes')!.source).toContain(
      'Plnění 0.5 min (časová norma pro test (min/výměna))',
    );
    expect(q.hotels[0]!.lines.filter((l) => l.key === 'LABOUR')).toHaveLength(1);
  });

  const minutesAll = (o: Record<string, string> = {}) =>
    Object.fromEntries(
      (
        [
          'RECEIVING',
          'SORTING',
          'WASHING',
          'FILLING',
          'ASSEMBLY',
          'LABELLING',
          'PACKING',
          'DISPATCH',
        ] as const
      ).map((a) => [a, T(o[a] ?? '0.25', 'časová norma pro test (min/výměna)')]),
    );
  const capacity = (o: Record<string, unknown> = {}) => ({
    method: 'CAPACITY' as const,
    minutesPerExchange: minutesAll(),
    ownerSharePercent: T('0', 'simulace'),
    employeeSharePercent: T('100', 'simulace'),
    externalSharePercent: T('0', 'simulace'),
    employeeHourlyCzk: T('400', 'hodinový náklad zaměstnance (simulace)'),
    ...o,
  });

  it('method B: an unused step needs a conscious 0; a missing one makes labour incomplete', async () => {
    const only = await quote({
      ...complete(),
      labour: capacity({ minutesPerExchange: { FILLING: T('2', 'jen plnění (simulace)') } }),
    });
    expect(only.trust).toBe('INCOMPLETE');
    expect(only.recommendedPricePerRoomMonth).toBeNull();
    const minutes = only.params.find((p) => p.key === 'labour.minutes')!;
    expect(minutes.status).toBe('MISSING');
    expect(minutes.source).toContain(
      'Chybí čas (nebo vědomá 0): Příjem vratek, Třídění a kontrola',
    );
    expect(minutes.source).toContain('Plnění 2 min (jen plnění (simulace))');
    const zeros = await quote({
      ...complete(),
      labour: capacity({
        minutesPerExchange: {
          ...Object.fromEntries(
            Object.entries(minutesAll()).map(([a]) => [a, T('0', 'krok se nepoužívá – vědomá 0')]),
          ),
          FILLING: T('2', 'jen plnění (simulace)'),
        },
      }),
    });
    expect(zeros.trust).toBe('INDICATIVE');
    expect(zeros.labour.hoursMonth).toBe('161.7');
  });

  it('method B shares add up to exactly 100 % (decimal, no float)', async () => {
    const shares = (o: string, e: string, x: string) =>
      capacity({
        ownerSharePercent: T(o, 'x'),
        employeeSharePercent: T(e, 'x'),
        externalSharePercent: T(x, 'x'),
        ownerReplacementHourlyCzk: T('300', 'x'),
        externalHourlyCzk: T('500', 'x'),
      });
    await quote({ ...complete(), labour: shares('0.02', '67.82', '32.16') });
    await quote({ ...complete(), labour: shares('100', '0', '0') });
    await f
      .post(P)
      .send({ ...complete(), labour: shares('0.02', '67.82', '32.15') })
      .expect(400);
    await f
      .post(P)
      .send({ ...complete(), labour: shares('0.02', '67.82', '32.17') })
      .expect(400);
    await f
      .post(P)
      .send({ ...complete(), labour: shares('99.999', '0', '0.002') })
      .expect(400);
    // A malformed share is a clean 400 (format), never a server error from the exact sum.
    for (const bad of ['20a', '20,0', '1e2', '20.1234567'])
      await f
        .post(P)
        .send({ ...complete(), labour: shares(bad, '80', '0') })
        .expect(400);
  });

  it('normative labour reports its budget; shares must add up to 100 %', async () => {
    const q = await quote(complete());
    expect(q.labour.method).toBe('NORMATIVE');
    expect(q.labour.hoursMonth).toBeNull();
    expect(q.labour.costPerBottleCzk).toBe('15.00');
    await f
      .post(P)
      .send({
        ...complete(),
        labour: {
          method: 'CAPACITY',
          ownerSharePercent: T('50', 'x'),
          employeeSharePercent: T('30', 'x'),
          externalSharePercent: T('10', 'x'),
        },
      })
      .expect(400);
  });

  it('management and administration once for the company, apart from the central overhead', async () => {
    const q = await quote({
      ...complete(),
      labour: {
        method: 'NORMATIVE',
        managementMonthCzk: T('30000', 'odměna jednatele (simulace)'),
      },
    });
    expect(q.central.map((l) => l.key)).toEqual(['CENTRAL', 'MANAGEMENT', 'RESERVE']);
    expect(q.totals.costsExclCommissionMonthCzk).toBe('509941.75');
    expect(q.labour.managementCzk).toBe('30000.00');
  });

  const wc = (supplier = '30', customer = '30') => ({
    supplierPaymentDays: T(supplier, 'splatnost dodavatele (simulace)'),
    customerPaymentDays: T(customer, 'splatnost odběratele (simulace)'),
    stockDays: T('30', 'zásoba kosmetiky (simulace)'),
    operatingReserveCzk: T('100000', 'provozní rezerva (simulace)'),
  });
  const cosmeticsOf = (q: OfferQuote) =>
    q.hotels
      .flatMap((h) =>
        h.lines.filter((l) => l.key.startsWith('COSMETICS:')).map((l) => [l, h.count] as const),
      )
      .reduce((t, [l, n]) => t + Number(l.amount) * n, 0);

  it('cash before the first payment: equipment only as investment, owner only in economics', async () => {
    const owner = (rate: string) =>
      capacity({
        ownerSharePercent: T('50', 'x'),
        employeeSharePercent: T('50', 'x'),
        ownerReplacementHourlyCzk: T(rate, 'náhrada majitele (simulace)'),
      });
    const at = async (payback: string, rate: string) =>
      quote({
        ...complete(),
        estimates: { ...complete().estimates, paybackMonths: T(payback, 'horizont (simulace)') },
        labour: owner(rate),
        workingCapital: wc(),
      });
    const base = await at('24', '300');
    const shorter = await at('12', '300');
    const dearerOwner = await at('24', '900');
    expect(Number(shorter.totals.costsExclCommissionMonthCzk)).toBeGreaterThan(
      Number(base.totals.costsExclCommissionMonthCzk),
    );
    expect(shorter.workingCapital.cashBeforeFirstPaymentCzk).toBe(
      base.workingCapital.cashBeforeFirstPaymentCzk,
    );
    expect(shorter.paidCostsMonthCzk).toBe(base.paidCostsMonthCzk);
    expect(dearerOwner.workingCapital.cashBeforeFirstPaymentCzk).toBe(
      base.workingCapital.cashBeforeFirstPaymentCzk,
    );
    expect(dearerOwner.operatingCashMonthCzk).toBe(base.operatingCashMonthCzk);
    expect(base.workingCapital.assumptions.join(' ')).toContain('dílčí odhad, ne maximum');
  });

  it('payback at a fixed price: investment ÷ (result + equipment + owner once), rounded up to 0.1; none when cash ≤ 0', async () => {
    // The same work at the same hourly value, done by the owner (unpaid) or by one paid employee.
    const byOwner = capacity({
      ownerSharePercent: T('100', 'výrobu zajišťuje majitel (simulace)'),
      employeeSharePercent: T('0', 'simulace'),
      ownerReplacementHourlyCzk: T('300', 'náhrada majitele zaměstnancem (simulace)'),
    });
    const byEmployee = capacity({ employeeHourlyCzk: T('300', 'zaměstnanec (simulace)') });
    const at = (price: string, labour: OfferQuoteInput['labour']) =>
      quote({
        ...complete(),
        pricing: {
          mode: 'MANUAL',
          method: 'ECONOMIC',
          manualPricePerRoomMonth: price,
          comparePrices: [],
        },
        labour,
      });
    const owner = await at('28.90', byOwner);
    const employee = await at('28.90', byEmployee);
    const unpaid = Number(owner.labour.ownerEconomicCzk);
    expect(unpaid).toBeGreaterThan(0);
    // The price includes the owner's economic value: the economics are the same either way.
    expect(owner.economics).toEqual(employee.economics);
    expect(employee.labour.productionEmployeeCzk).toBe(owner.labour.ownerEconomicCzk);
    const equipment = owner.hotels
      .map((h) => Number(h.lines.find((l) => l.key === 'EQUIPMENT')!.amount) * h.count)
      .reduce((t, x) => t + x, 0);
    const result = Number(owner.economics!.resultAfterOverheadMonthCzk);
    // The owner's replacement wage is added back exactly once (not for the employee).
    expect(Number(owner.operatingCashMonthCzk)).toBeCloseTo(result + equipment + unpaid, 1);
    expect(Number(employee.operatingCashMonthCzk)).toBeCloseTo(result + equipment, 1);
    expect(Number(employee.paidCostsMonthCzk) - Number(owner.paidCostsMonthCzk)).toBeCloseTo(
      unpaid,
      1,
    );
    // Months = investment ÷ monthly operating cash, rounded UP to one decimal.
    for (const q of [owner, employee]) {
      const raw = Number(q.totals.investmentCzk) / Number(q.operatingCashMonthCzk);
      expect(q.paybackMonths).toBe((Math.ceil(raw * 10) / 10).toString());
      expect(Number(q.paybackMonths)).toBeGreaterThanOrEqual(raw);
      expect(Number(q.paybackMonths) - raw).toBeLessThan(0.1);
      expect(q.warnings.join(' ')).toContain('Návratnost je orientační');
    }
    expect(Number(owner.paybackMonths)).toBeLessThan(Number(employee.paybackMonths));

    // A price far below the costs: the cash is negative, so there is no payback at all (null,
    // no note), while the calculation itself is complete.
    const loss = await at('5.00', byOwner);
    expect(loss.trust).not.toBe('INCOMPLETE');
    expect(loss.totals.investmentCzk).not.toBeNull();
    expect(Number(loss.operatingCashMonthCzk)).toBeLessThan(0);
    expect(loss.paybackMonths).toBeNull();
    expect(loss.warnings.join(' ')).not.toContain('Návratnost je orientační');
  });

  it('capacity (method B): an informative warning from the exact hours, never a new rule', async () => {
    // One product and the stress mode make the hours exact: 4 exchanges × rooms × 2 min ÷ 60.
    // 1 215 rooms → 4 860 exchanges → 162 h a month (simulation, not a norm).
    const exact = (labour: Record<string, unknown>, o: Partial<OfferQuoteInput> = {}) =>
      quote({
        ...complete(),
        stress: true,
        estimates: {
          ...complete().estimates,
          program: {
            ...reference.estimates!.program!,
            products: reference.estimates!.program!.products.slice(0, 1),
          },
          stressExchangesPerRoomMonth: T('4', 'simulace: přesný počet výměn pro test'),
        },
        labour: capacity(labour) as OfferQuoteInput['labour'],
        ...o,
      });
    const fte = (available: string | null, perFte: string | null) => ({
      availableFte: available === null ? null : T(available, 'dostupná kapacita (simulace)'),
      hoursPerFte: perFte === null ? null : T(perFte, 'úvazek (simulace)'),
    });
    const capacityWarning = (q: OfferQuote) =>
      q.warnings.filter((w) => w.startsWith('Kapacita práce nestačí'));

    const under = await exact(fte('1.01', '162'));
    const at = await exact(fte('1', '162'));
    const over = await exact(fte('1', '161.99'));
    expect([under, at, over].map((q) => q.labour.hoursMonth)).toEqual(['162', '162', '162']);
    expect(at.labour.utilisationPercent).toBe('100');
    expect(capacityWarning(under)).toEqual([]);
    expect(capacityWarning(at)).toEqual([]);
    expect(capacityWarning(over)).toEqual([
      'Kapacita práce nestačí: potřeba 162 h měsíčně, dostupné celkem 161,99 h, chybí 0,01 h.',
    ]);
    // Just above: a positive gap below 0.001 h is never shown as "0 h" missing, and the
    // available hours are shown exactly, so they never look equal to the need.
    const barely = await exact(fte('1', '161.9999'));
    expect(capacityWarning(barely)).toEqual([
      'Kapacita práce nestačí: potřeba 162 h měsíčně, dostupné celkem 161,9999 h, chybí méně než 0,001 h.',
    ]);
    const tiny = await exact(fte('0.999999', '162'));
    expect(capacityWarning(tiny)).toEqual([
      'Kapacita práce nestačí: potřeba 162 h měsíčně, dostupné celkem 161,999838 h, chybí méně než 0,001 h.',
    ]);
    // Nothing else changes: price, trust, costs, labour, cash and payback are the same.
    // (Only the warnings, the entered capacity and the utilisation shown differ.)
    const rest = (q: OfferQuote) => ({
      ...q,
      asOf: null,
      warnings: null,
      params: null,
      labour: { ...q.labour, utilisationPercent: null },
    });
    expect(over.labour.utilisationPercent).not.toBe(under.labour.utilisationPercent);
    expect(rest(over)).toEqual(rest(under));

    // The Stockholm simulation (norms, not stress): 161.712 h of 160 h, ~1.7 h to cover.
    const stockholm = await quote({ ...complete(), labour: capacity(fte('1', '160')) });
    expect(capacityWarning(stockholm)[0]).toContain(
      'Kapacita práce nestačí: potřeba 161,712 h měsíčně, dostupné celkem 160 h, chybí 1,712 h.',
    );
    expect(capacityWarning(stockholm)[0]).not.toMatch(/úvazek navíc|druhý úvazek|doporuč/i);

    // Unknown capacity is not 0: no warning. Zero capacity: the whole need, no division by zero.
    for (const unknown of [fte(null, '160'), fte('1', null), fte(null, null)])
      expect(capacityWarning(await exact(unknown))).toEqual([]);
    const zero = await exact(fte('0', '160'));
    expect(zero.labour.utilisationPercent).toBeNull();
    expect(capacityWarning(zero)[0]).toContain(
      'Kapacita práce nestačí: potřeba 162 h měsíčně, dostupné celkem 0 h, chybí 162 h.',
    );

    // Several hotels and identical ones (× count) are summed once against the one total
    // capacity: 1 557 rooms → 207.6 h of 160 h; never one full FTE per hotel.
    const group = await exact(fte('1', '160'), {
      hotels: complete().hotels.map((h, i) => (i === 2 ? { ...h, count: 2 } : h)),
    });
    const perHotel = group.hotels
      .map((h) => {
        const l = h.lines.find((x) => x.key === 'LABOUR')!;
        return Number(/^([\d.]+) h/.exec(l.source)![1]) * h.count;
      })
      .reduce((t, x) => t + x, 0);
    expect(perHotel).toBeCloseTo(207.6, 6);
    expect(capacityWarning(group)).toEqual([
      expect.stringContaining(
        'Kapacita práce nestačí: potřeba 207,6 h měsíčně, dostupné celkem 160 h, chybí 47,6 h.',
      ),
    ]);

    // Method A has no hours: no capacity warning, whatever is entered.
    const normative = await quote({
      ...complete(),
      labour: { method: 'NORMATIVE', ...fte('0.1', '1') },
    });
    expect(normative.labour.hoursMonth).toBeNull();
    expect(capacityWarning(normative)).toEqual([]);
  });

  it('a long supplier term defers only the cosmetics: wages and other paid costs stay', async () => {
    const q = await quote({ ...complete(), labour: capacity(), workingCapital: wc('90', '30') });
    const cosmetics = cosmeticsOf(q);
    const paid = Number(q.paidCostsMonthCzk);
    expect(Number(q.labour.productionEmployeeCzk)).toBeGreaterThan(0);
    expect(Number(q.workingCapital.supplierCreditCzk)).toBeCloseTo(cosmetics, 1);
    expect(q.workingCapital.stockPaidBeforeFirstPaymentCzk).toBe('0.00');
    // investment + reserve + one month of paid costs − the cosmetics deferred by the supplier.
    expect(Number(q.workingCapital.cashBeforeFirstPaymentCzk)).toBeCloseTo(
      Number(q.totals.investmentCzk) + 100000 + paid - cosmetics,
      0,
    );
    expect(paid - cosmetics).toBeGreaterThan(Number(q.labour.productionEmployeeCzk));
  });

  it('without a programme the cosmetics stock and payables are unknown, not 0', async () => {
    const q = await quote({
      ...complete(),
      estimates: { ...complete().estimates, program: null },
      workingCapital: wc(),
    });
    expect(q.workingCapital.stockCzk).toBeNull();
    expect(q.workingCapital.payablesCzk).toBeNull();
    expect(q.workingCapital.cashBeforeFirstPaymentCzk).toBeNull();
  });

  it('working capital (partial) and the stock simulation from zero balance out', async () => {
    const q = await quote({ ...complete(), workingCapital: wc() });
    const cosmetics = cosmeticsOf(q);
    expect(Number(q.workingCapital.payablesCzk)).toBeCloseTo(cosmetics, 1);
    expect(Number(q.workingCapital.stockCzk)).toBeCloseTo(cosmetics, 1);
    // Normative labour (no owner): paid = 479 941.75 − the equipment allocation.
    const equipment = q.hotels
      .map((h) => Number(h.lines.find((l) => l.key === 'EQUIPMENT')!.amount) * h.count)
      .reduce((t, x) => t + x, 0);
    expect(Number(q.paidCostsMonthCzk)).toBeCloseTo(479941.75 - equipment, 1);
    const expected = Number(q.totals.investmentCzk) + 100000 + (479941.75 - equipment) - cosmetics;
    expect(Number(q.workingCapital.cashBeforeFirstPaymentCzk)).toBeCloseTo(expected, 0);
    expect(q.workingCapital.partial).toBe(true);
    // 12 months: delivered = consumed + the stock left; returns follow a month later.
    expect(q.simulation).toHaveLength(12);
    const delivered = q.simulation.reduce((t, m) => t + m.deliveredBottles, 0);
    const consumed = q.simulation.reduce((t, m) => t + Number(m.consumedBottles), 0);
    expect(delivered).toBeCloseTo(consumed + Number(q.simulation[11]!.stockEndBottles), 1);
    expect(q.simulation[0]!.returnedBottles).toBe('0');
    expect(q.simulation[1]!.returnedBottles).toBe(q.simulation[0]!.consumedBottles);
    expect(q.simulation.every((m) => Number(m.stockEndBottles) >= 0)).toBe(true);
  });

  it('validation and access: unknown fields and negative values refused; ADMIN finance only', async () => {
    await f
      .post(P)
      .send({ ...reference, hotels: [] })
      .expect(400);
    await f
      .post(P)
      .send({ ...reference, directCostMonth: '1000' })
      .expect(400);
    await f
      .post(P)
      .send({
        ...reference,
        estimates: {
          ...reference.estimates,
          bottleCzk: { value: '-1', source: 'x', status: 'ESTIMATED' },
        },
      })
      .expect(400);
    const real = await createFinanceTestApp({ core: { auth: 'real' } });
    try {
      const roleCode = `FOE_${randomUUID().slice(0, 8).toUpperCase()}`;
      await real.core.prisma.role.create({
        data: { code: roleCode, name: 'Jen fakturace (test)', description: 'test' },
      });
      await real.core.prisma.rolePermission.create({
        data: { roleCode, permissionCode: 'finance:billing_read' },
      });
      const user = await prepareInvitedUser(real.core, {
        email: `offer-econ-${randomUUID()}@ayvo.test`,
        displayName: 'Jen fakturace',
      });
      await real.core.prisma.userRole.create({
        data: { userId: user.id, roleCode, grantReason: 'test' },
      });
      await real
        .post(P, await sessionCookie(real.core, user.email))
        .send(reference)
        .expect(403);
    } finally {
      await real.close();
    }
  });
});
