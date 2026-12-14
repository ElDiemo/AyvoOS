import { randomUUID } from 'node:crypto';
import { transportRouteEffectiveSchema, type TransportRouteEffective } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { createHotel } from './support/order-fixtures.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Dopravní trasy, "Co platí pro hotel" (ADR 0051): per direction the hotel's exception
 * or the zone default of its serving site and address on a day — the result's own choice (its own
 * postal zone 760xx: test files share the database). The
 * core's hotel contract names the serving site. Fictitious hotels, synthetic rates (own DB).
 */
describe.skipIf(!hasDatabase)('Finance → Dopravní trasy: what applies to a hotel', () => {
  let f: FinanceTestApp;
  const today = pragueDay();
  const later = (() => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 30);
    return d.toISOString().slice(0, 10);
  })();
  const hotels = { a: '', b: '' };
  const rate = async (o: Record<string, unknown>) => {
    const res = await f.post('/api/admin/finance/transport-rates').send({
      requestId: randomUUID(),
      carrier: 'PPL',
      service: `E2E účinnost ${randomUUID().slice(0, 4)}`,
      siteCode: 'CZ-PREROV-01',
      countryCode: 'CZ',
      postalFrom: '76000',
      postalTo: '76099',
      direction: 'OUTBOUND',
      model: 'PER_CRATE',
      palletUnit: null,
      ...o,
      version: {
        effectiveFrom: today,
        source: 'QUOTE',
        cratePrice: '100',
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
        ...(o.version as object),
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
      siteCode: 'CZ-PREROV-01',
      countryCode: 'CZ',
      postalFrom: '76000',
      postalTo: '76099',
      hotelId: null,
      ...o,
      version: { effectiveFrom: today, reason: 'e2e', ...(o.version as object) },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { code: string; history: { revision: number }[] };
  };
  const effective = async (hotelId: string, day = today) => {
    const res = await f.get(
      `/api/admin/finance/transport-routes/effective?hotelId=${hotelId}&day=${day}`,
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const e: TransportRouteEffective = transportRouteEffectiveSchema.parse(res.body);
    return Object.fromEntries(e.directions.map((d) => [d.direction, d])) as unknown as Record<
      'OUTBOUND' | 'RETURN',
      TransportRouteEffective['directions'][number]
    > & { e?: TransportRouteEffective };
  };

  beforeAll(async () => {
    f = await createFinanceTestApp();
    hotels.a = (
      await createHotel(f.core, {
        name: `Hotel účinnost A ${randomUUID().slice(0, 4)}`,
        postalCode: '760 01',
      })
    ).id;
    hotels.b = (
      await createHotel(f.core, {
        name: `Hotel účinnost B ${randomUUID().slice(0, 4)}`,
        postalCode: '760 01',
      })
    ).id;
  });
  afterAll(async () => {
    await f?.close();
  });

  it('the core names the serving site; nothing set: NO_ROUTE both ways', async () => {
    const res = await f.get('/api/admin/finance/billing/hotels');
    expect(res.status).toBe(200);
    expect(
      (res.body as { id: string; fulfillmentSiteCode?: string }[]).find((h) => h.id === hotels.a),
    ).toMatchObject({ fulfillmentSiteCode: 'CZ-PREROV-01' });
    const e = await effective(hotels.a);
    expect(e.OUTBOUND).toMatchObject({ status: 'NO_ROUTE', source: null, rate: null });
    expect(e.RETURN).toMatchObject({ status: 'NO_ROUTE' });
  });

  it('a zone default, one hotel exception, the other hotel on the default; a TEST rate flagged; directions apart', async () => {
    const live = await rate({});
    const special = await rate({ carrier: 'GEIS', version: { source: 'TEST' } });
    const zone = await route({ version: { rateCode: live } });
    const exc = await route({
      scope: 'HOTEL',
      siteCode: null,
      countryCode: null,
      postalFrom: null,
      postalTo: null,
      hotelId: hotels.a,
      version: { rateCode: special },
    });
    const a = await effective(hotels.a);
    expect(a.OUTBOUND).toMatchObject({
      status: 'OK',
      source: 'HOTEL',
      routeCode: exc.code,
      rate: { code: special, carrier: 'GEIS', test: true, rateInForce: true },
    });
    expect(a.RETURN).toMatchObject({ status: 'NO_ROUTE' });
    const b = await effective(hotels.b);
    expect(b.OUTBOUND).toMatchObject({
      status: 'OK',
      source: 'ZONE',
      routeCode: zone.code,
      rate: { code: live, test: false },
    });

    // Future validity: a version of the default from a later day — today unchanged, that day new.
    const next = await rate({});
    const v = await f.post(`/api/admin/finance/transport-routes/${zone.code}/versions`).send({
      requestId: randomUUID(),
      expectedRevision: zone.history[0]!.revision,
      version: { effectiveFrom: later, rateCode: next, reason: 'nový ceník od příštího měsíce' },
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    expect((await effective(hotels.b)).OUTBOUND.rate!.code).toBe(live);
    expect((await effective(hotels.b, later)).OUTBOUND.rate!.code).toBe(next);
  });

  it('overlapping zone ranges: AMBIGUOUS with the candidates named', async () => {
    const narrow = await rate({ postalFrom: '76000', postalTo: '76049' });
    const r = await route({
      postalFrom: '76000',
      postalTo: '76049',
      version: { rateCode: narrow },
    });
    const b = await effective(hotels.b);
    expect(b.OUTBOUND.status).toBe('AMBIGUOUS');
    expect(b.OUTBOUND.candidates).toContain(r.code);
    expect(b.OUTBOUND.candidates).toHaveLength(2);
  });

  it('an unknown hotel: 404', async () => {
    expect(
      (await f.get(`/api/admin/finance/transport-routes/effective?hotelId=${randomUUID()}`)).status,
    ).toBe(404);
  });

  it('not a calendar day (31 February, 29 February of a common year, month 13): 400, never rolled over', async () => {
    for (const day of ['2026-02-31', '2027-02-29', '2026-13-01', '2026-2-1'])
      expect(
        (
          await f.get(
            `/api/admin/finance/transport-routes/effective?hotelId=${hotels.a}&day=${day}`,
          )
        ).status,
        day,
      ).toBe(400);
    // A real leap day is a day.
    expect((await effective(hotels.a, '2028-02-29')).OUTBOUND).toBeDefined();
  });
});
