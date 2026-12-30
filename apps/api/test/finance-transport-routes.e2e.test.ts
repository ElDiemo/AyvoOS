import { randomUUID } from 'node:crypto';
import { financeResultSchema, type FinanceTransportDetail, type TransportRoute } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { crateFactory, createHotel } from './support/order-fixtures.js';
import { deliver, pickUp, RETURN_ENV, returnsApi, shipCrates } from './support/return-fixtures.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Dopravní trasy (ADR 0051) against the real core: two fictitious hotels shipped and
 * delivered by the FAKE test carrier, one crate returned. Per direction the hotel's exception goes
 * first, else the zone default (site + country + postal range); no route, several routes or an
 * exception's rate for another site stay visibly unpriced. A later exception or version never
 * reprices an earlier answer. Test files share the database: only this file's own shipments and
 * receipt are asserted. Synthetic data, TEST rates only.
 */
describe.skipIf(!hasDatabase)('Finance → Dopravní trasy: the rate of a movement', () => {
  let f: FinanceTestApp;
  const month = pragueDay().slice(0, 7);
  const from = `${month}-01`;
  const refs = { a: '', b: '', back: '' };
  const hotels = { a: { id: '', code: '' }, b: { id: '', code: '' } };

  const rate = async (o: Record<string, unknown>) => {
    const res = await f.post('/api/admin/finance/transport-rates').send({
      requestId: randomUUID(),
      carrier: 'PPL',
      service: `E2E trasa ${randomUUID().slice(0, 4)}`,
      siteCode: 'CZ-PREROV-01',
      countryCode: 'CZ',
      postalFrom: null,
      postalTo: null,
      direction: 'OUTBOUND',
      model: 'PER_CRATE',
      palletUnit: null,
      ...o,
      version: {
        effectiveFrom: from,
        // A synthetic quote in this run's own database (never a shared price list).
        source: 'QUOTE',
        cratePrice: null,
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
  const route = (o: Record<string, unknown>) =>
    f.post('/api/admin/finance/transport-routes').send({
      requestId: randomUUID(),
      scope: 'ZONE',
      direction: 'OUTBOUND',
      siteCode: 'CZ-PREROV-01',
      countryCode: 'CZ',
      postalFrom: '75000',
      postalTo: '75099',
      hotelId: null,
      ...o,
      version: { effectiveFrom: from, reason: 'výchozí trasa (e2e)', ...(o.version as object) },
    });
  const created = async (o: Record<string, unknown>) => {
    const res = await route(o);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as TransportRoute;
  };
  const details = async (asOf?: Date) => {
    const q = asOf ? `&asOf=${encodeURIComponent(asOf.toISOString())}` : '';
    const res = await f.get(`/api/admin/finance/result?month=${month}${q}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = financeResultSchema.parse(res.body);
    const of = (ref: string, direction: string) =>
      r.transport.find((d) => d.ref === ref && d.direction === direction)!;
    return {
      r,
      a: of(refs.a, 'OUTBOUND'),
      b: of(refs.b, 'OUTBOUND'),
      back: of(refs.back, 'RETURN'),
    } as {
      r: typeof r;
      a: FinanceTransportDetail;
      b: FinanceTransportDetail;
      back: FinanceTransportDetail;
    };
  };

  beforeAll(async () => {
    f = await createFinanceTestApp({ coreEnv: RETURN_ENV });
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    const factory = await crateFactory(f.core, { capacity: 2 });
    for (const key of ['a', 'b'] as const) {
      const h = await createHotel(f.core, {
        name: `Hotel trasa ${key} ${randomUUID().slice(0, 4)}`,
      });
      hotels[key] = { id: h.id, code: h.code };
      const crate = await factory.make();
      const shipped = await shipCrates(f.core, h.code, factory.kit.productCode, [crate]);
      await pickUp(f.core, shipped);
      await deliver(f.core, shipped);
      refs[key] = (
        await f.core.prisma.shipment.findUniqueOrThrow({
          where: { id: shipped.shipmentId },
          select: { code: true },
        })
      ).code;
      if (key === 'a') {
        const api = returnsApi(f.core);
        const receipt = await api.open(h.code);
        expect((await api.scanCrate(receipt.code, crate.crateUrl)).status).toBe(200);
        refs.back = receipt.code;
      }
    }
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await f?.close();
  });

  it('no route yet: each movement NO_ROUTE, the direction line unpriced (null, never 0)', async () => {
    const { r, a, back } = await details();
    expect(a).toMatchObject({ status: 'NO_ROUTE', amount: null, crates: 1, zone: 'CZ 750 02' });
    expect(back).toMatchObject({ status: 'NO_ROUTE', amount: null, crates: 1 });
    const out = r.lines.find((l) => l.kind === 'TRANSPORT' && l.key === 'OUTBOUND')!;
    expect(out).toMatchObject({ amount: null, status: 'MISSING_RATE' });
  });

  it('zone default per direction, then the hotel exception first; an earlier asOf keeps the old answer', async () => {
    const outRate = await rate({ version: { cratePrice: '150' } });
    const backRate = await rate({ direction: 'RETURN', version: { cratePrice: '90' } });
    const zoneOut = await created({ version: { rateCode: outRate } });
    await created({ direction: 'RETURN', version: { rateCode: backRate } });
    let d = await details();
    expect(d.a).toMatchObject({
      status: 'OK',
      routeSource: 'ZONE',
      routeCode: zoneOut.code,
      rateCode: outRate,
      amount: '150.00',
      test: false,
    });
    expect(d.b).toMatchObject({ status: 'OK', routeSource: 'ZONE', amount: '150.00' });
    // A scanned return is no proof of a paid transport: only an explicit estimate, the RETURN line
    // keeps the crates and stays NOT_AVAILABLE (the month incomplete).
    expect(d.back).toMatchObject({
      status: 'UNCONFIRMED_RETURN',
      rateCode: backRate,
      amount: null,
      estimate: '90.00',
    });
    const ret = d.r.lines.find((l) => l.kind === 'TRANSPORT' && l.key === 'RETURN')!;
    expect(ret).toMatchObject({ amount: null, status: 'NOT_AVAILABLE' });
    expect(Number(ret.quantity)).toBeGreaterThanOrEqual(1);
    expect(d.r.complete).toBe(false);

    const beforeException = new Date();
    await new Promise((r) => setTimeout(r, 20));
    const special = await rate({ carrier: 'GEIS', version: { cratePrice: '250' } });
    const exception = await created({
      scope: 'HOTEL',
      siteCode: null,
      countryCode: null,
      postalFrom: null,
      postalTo: null,
      hotelId: hotels.b.id,
      version: { rateCode: special, reason: 'hotel B jinou službou (e2e)' },
    });
    expect(exception).toMatchObject({ scope: 'HOTEL', hotelCode: hotels.b.code });
    d = await details();
    expect(d.b).toMatchObject({
      status: 'OK',
      routeSource: 'HOTEL',
      routeCode: exception.code,
      rateCode: special,
      amount: '250.00',
    });
    expect(d.a).toMatchObject({ routeSource: 'ZONE', amount: '150.00' }); // A unaffected
    // The month as known before the exception: B still by the zone default.
    expect((await details(beforeException)).b).toMatchObject({
      routeSource: 'ZONE',
      amount: '150.00',
    });

    // A new version of the exception from next month: this month stays priced as before.
    const next = new Date(`${from}T12:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const v = await f.post(`/api/admin/finance/transport-routes/${exception.code}/versions`).send({
      requestId: randomUUID(),
      expectedRevision: exception.history[0]!.revision,
      version: {
        effectiveFrom: next.toISOString().slice(0, 10),
        rateCode: outRate,
        reason: 'od příštího měsíce výchozí (e2e)',
      },
    });
    expect(v.status, JSON.stringify(v.body)).toBe(201);
    expect((await details()).b).toMatchObject({ rateCode: special, amount: '250.00' });
  });

  it("an exception's rate for another site is RATE_ELSEWHERE — never a silent fall-back to the zone", async () => {
    const elsewhere = await rate({
      siteCode: 'E2E-DE',
      direction: 'RETURN',
      version: { cratePrice: '70' },
    });
    await created({
      scope: 'HOTEL',
      direction: 'RETURN',
      siteCode: null,
      countryCode: null,
      postalFrom: null,
      postalTo: null,
      hotelId: hotels.a.id,
      version: { rateCode: elsewhere },
    });
    expect((await details()).back).toMatchObject({
      status: 'RATE_ELSEWHERE',
      routeSource: 'HOTEL',
      rateCode: elsewhere,
      amount: null,
    });
  });

  it('refusals: wrong direction, another zone, a duplicate key, an unknown hotel', async () => {
    const back = await rate({ direction: 'RETURN', version: { cratePrice: '1' } });
    const sk = await rate({ countryCode: 'SK', version: { cratePrice: '1' } });
    const out = await rate({ version: { cratePrice: '1' } });
    const refused = async (o: Record<string, unknown>, status: number, code: string) => {
      const res = await route(o);
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      expect(res.body.code).toBe(code);
    };
    await refused(
      { postalFrom: '76000', postalTo: '76099', version: { rateCode: back } },
      422,
      'TRANSPORT_ROUTE_INVALID',
    );
    await refused(
      { postalFrom: '76000', postalTo: '76099', version: { rateCode: sk } },
      422,
      'TRANSPORT_ROUTE_INVALID',
    );
    await refused({ version: { rateCode: out } }, 409, 'TRANSPORT_ROUTE_EXISTS');
    await refused(
      {
        scope: 'HOTEL',
        siteCode: null,
        countryCode: null,
        postalFrom: null,
        postalTo: null,
        hotelId: randomUUID(),
        version: { rateCode: out },
      },
      422,
      'TRANSPORT_ROUTE_INVALID',
    );
  });

  it('two zone ranges that both cover the postal code: AMBIGUOUS, unpriced', async () => {
    const out = await rate({ version: { cratePrice: '160' } });
    await created({ postalFrom: '75000', postalTo: '75049', version: { rateCode: out } });
    expect((await details()).a).toMatchObject({ status: 'AMBIGUOUS', amount: null });
    // B keeps its hotel exception.
    expect((await details()).b).toMatchObject({ routeSource: 'HOTEL', amount: '250.00' });
  });

  it('a TEST rate next to a live one in the same month: only an estimate apart, never in a line or total', async () => {
    // Hotel A's exception now points to a TEST rate of its own zone.
    const testHere = await rate({ version: { cratePrice: '999', source: 'TEST' } });
    await created({
      scope: 'HOTEL',
      siteCode: null,
      countryCode: null,
      postalFrom: null,
      postalTo: null,
      hotelId: hotels.a.id,
      version: { rateCode: testHere },
    });
    const d = await details();
    expect(d.a).toMatchObject({
      status: 'TEST_RATE',
      test: true,
      amount: null,
      estimate: '999.00',
    });
    expect(d.b).toMatchObject({ status: 'OK', amount: '250.00' }); // the live one stays priced
    const out = d.r.lines.find((l) => l.kind === 'TRANSPORT' && l.key === 'OUTBOUND')!;
    expect(out).toMatchObject({ amount: null, status: 'MISSING_RATE' });
    // 999 is nowhere in the economics.
    expect(JSON.stringify(d.r.totals)).not.toContain('999');
  });
});
