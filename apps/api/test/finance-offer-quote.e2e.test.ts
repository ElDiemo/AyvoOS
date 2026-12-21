import { randomUUID } from 'node:crypto';
import { offerQuoteSchema, type OfferQuote, type OfferQuoteInput } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): a standalone offer calculation — no prospect,
 * hotel, contract or invoice; nothing stored. Synthetic rates and routes on the per-run database,
 * in countries no other test file uses (IS national, LI regional only), a run-unique site.
 */
const P = '/api/admin/finance/offer-quote/preview';

describe.skipIf(!hasDatabase)('Finance → Kalkulace nabídky (standalone)', () => {
  let f: FinanceTestApp;
  const today = pragueDay();
  const site = `ZZ-OQ-${randomUUID().slice(0, 6).toUpperCase()}`;
  const rate = async (o: Record<string, unknown>) => {
    const res = await f.post('/api/admin/finance/transport-rates').send({
      requestId: randomUUID(),
      carrier: 'PPL',
      service: `E2E nabídka ${randomUUID().slice(0, 4)}`,
      siteCode: site,
      countryCode: 'IS',
      postalFrom: null,
      postalTo: null,
      direction: 'OUTBOUND',
      model: 'PER_CRATE',
      palletUnit: null,
      ...o,
      version: {
        effectiveFrom: today,
        source: 'QUOTE',
        cratePrice: '150',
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
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { code: string }).code;
  };
  const route = async (o: Record<string, unknown>) => {
    const res = await f.post('/api/admin/finance/transport-routes').send({
      requestId: randomUUID(),
      scope: 'ZONE',
      direction: 'OUTBOUND',
      siteCode: site,
      countryCode: 'IS',
      postalFrom: null,
      postalTo: null,
      hotelId: null,
      ...o,
      version: { effectiveFrom: today, reason: 'e2e', ...(o.version as object) },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return (res.body as { code: string }).code;
  };
  const quote = async (o: Partial<OfferQuoteInput> = {}) => {
    const res = await f.post(P).send({
      rooms: 120,
      programCode: null,
      countryCode: 'IS',
      currency: 'CZK',
      visitsPerMonth: 2,
      siteCode: null,
      ...o,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return offerQuoteSchema.parse(res.body) as OfferQuote;
  };
  const keys = (q: OfferQuote) => q.missing.map((m) => m.key);
  const ids = { out: '', ret: '', outRoute: '', retRoute: '' };

  beforeAll(async () => {
    f = await createFinanceTestApp();
    ids.out = await rate({});
    ids.ret = await rate({ direction: 'RETURN' });
    ids.outRoute = await route({ version: { rateCode: ids.out } });
    ids.retRoute = await route({ direction: 'RETURN', version: { rateCode: ids.ret } });
    // LI: only a postal-range rate and route (a regional tariff).
    const regional = await rate({ countryCode: 'LI', postalFrom: '9490', postalTo: '9499' });
    await route({
      countryCode: 'LI',
      postalFrom: '9490',
      postalTo: '9499',
      version: { rateCode: regional },
    });
  });
  afterAll(async () => {
    await f?.close();
  });

  it('works without any prospect or hotel: the only national site is filled in, both directions', async () => {
    const before = await f.prisma.transportRoute.count();
    const q = await quote();
    expect(q.siteCode).toBe(site);
    const option = q.options.find((o) => o.siteCode === site)!;
    expect(option.directions).toEqual([
      expect.objectContaining({
        direction: 'OUTBOUND',
        status: 'OK',
        routeCode: ids.outRoute,
        rateCode: ids.out,
        model: 'PER_CRATE',
        test: false,
      }),
      expect.objectContaining({ direction: 'RETURN', status: 'OK', rateCode: ids.ret }),
    ]);
    // The transport line names its route and rate as the source; no price without the plan.
    const out = q.lines.find((l) => l.key === 'TRANSPORT:OUTBOUND')!;
    expect(out.source).toContain(ids.outRoute);
    expect(out).toMatchObject({ amount: null, status: 'MISSING' });
    // Nothing invented: no price, the missing settings listed; CZK needs no exchange rate.
    expect(q.price).toBeNull();
    expect(q.complete).toBe(false);
    expect(keys(q)).toEqual(
      expect.arrayContaining([
        'SERVICE_NORM',
        'COMMISSION_RATE',
        'TARGET_MARGIN',
        'CRATE_CAPACITY',
        'EMPTY_CRATE_WEIGHT',
      ]),
    );
    expect(keys(q)).not.toContain('FX_RATE');
    expect(await f.prisma.transportRoute.count()).toBe(before); // writes nothing
  });

  it('EUR or SEK: the exchange rate is a missing input, never 1:1', async () => {
    for (const currency of ['EUR', 'SEK'] as const) {
      const q = await quote({ currency });
      expect(q.currency).toBe(currency);
      expect(keys(q)).toContain('FX_RATE');
      expect(q.price).toBeNull();
    }
  });

  it('a regional tariff only: a precise zone is needed (no national route)', async () => {
    const q = await quote({ countryCode: 'LI' });
    expect(q.siteCode).toBeNull();
    expect(q.options.find((o) => o.siteCode === site)!.directions[0]!.status).toBe('REGIONAL_ONLY');
    expect(q.missing.find((m) => m.key === 'NO_NATIONAL_ROUTE')).toMatchObject({
      settingsHref: '/finance/settings/transport-routes',
    });
  });

  it('a documented yearly estimate gives monthly units; an unknown product stays unpriced', async () => {
    const q = await quote({
      volumeEstimates: [{ productCode: 'SYN-NEZNAMY', unitsPerYear: 6000, note: 'syntetický' }],
    });
    // Consumption and shipped units are two quantities; shipped needs the crate capacity.
    expect(q.quantities).toEqual([
      {
        productCode: 'SYN-NEZNAMY',
        consumedPerMonth: '500',
        cratesPerMonth: null,
        shippedPerMonth: null,
        source: 'Roční odhad 6000 ks ÷ 12 (syntetický)',
      },
    ]);
    expect(q.visits).toEqual([]);
    expect(q.directCostMonthCzk).toBeNull();
    expect(q.lines.find((l) => l.key === 'WASHING:SYN-NEZNAMY')!.amount).toBeNull();
    expect(keys(q)).toContain('RETURN_PROFILE');
    expect(q.lines.find((l) => l.key === 'FILL:SYN-NEZNAMY')).toMatchObject({
      amount: null,
      status: 'MISSING',
      source: 'Produkt není v katalogu.',
    });
  });

  it('validation: whole rooms, one shared frequency, supported currencies, each product once', async () => {
    const bad = (o: Record<string, unknown>) =>
      f
        .post(P)
        .send({
          rooms: 120,
          programCode: null,
          countryCode: 'IS',
          currency: 'CZK',
          visitsPerMonth: 2,
          siteCode: null,
          ...o,
        })
        .expect(400);
    await bad({ rooms: 0 });
    await bad({ visitsPerMonth: 0 });
    await bad({ currency: 'USD' });
    await bad({ pricePerRoomMonth: '100' }); // no price per room is typed
    // Settings can never come with a request (no commission, margin or rate is accepted).
    await bad({ commissionPercent: '10' });
    await bad({ targetMarginPercent: '30' });
    await bad({ fx: { currency: 'EUR', czkPerUnit: '25' } });
    await bad({ directCostMonth: '1000' });
    await bad({
      volumeEstimates: [
        { productCode: 'X', unitsPerYear: 1, note: 'a' },
        { productCode: 'X', unitsPerYear: 2, note: 'b' },
      ],
    });
  });

  it('only with finance:cost_rates_read (ADMIN): another Finance role is refused', async () => {
    const real = await createFinanceTestApp({ core: { auth: 'real' } });
    try {
      const roleCode = `FOQ_${randomUUID().slice(0, 8).toUpperCase()}`;
      await real.core.prisma.role.create({
        data: { code: roleCode, name: 'Jen fakturace (test)', description: 'test' },
      });
      await real.core.prisma.rolePermission.create({
        data: { roleCode, permissionCode: 'finance:billing_read' },
      });
      const user = await prepareInvitedUser(real.core, {
        email: `offer-quote-${randomUUID()}@ayvo.test`,
        displayName: 'Jen fakturace',
      });
      await real.core.prisma.userRole.create({
        data: { userId: user.id, roleCode, grantReason: 'test: no cost rates' },
      });
      const cookie = await sessionCookie(real.core, user.email);
      await real
        .post(P, cookie)
        .send({
          rooms: 1,
          programCode: null,
          countryCode: 'IS',
          currency: 'CZK',
          visitsPerMonth: 1,
          siteCode: null,
        })
        .expect(403);
    } finally {
      await real.close();
    }
  });
});
