import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { offerQuoteSchema, type OfferQuote, type OfferQuoteInput } from '@ayvo/types';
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
    crateCapacity: T('24', 'příklad ze zadání: přepravka po 24 lahvích'),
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
      expect(t.source).toContain('Trasy:');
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
