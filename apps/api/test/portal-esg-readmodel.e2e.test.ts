import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { esgFigures, esgWindows, type EsgWindow } from '../src/portal/esg-read-model.js';
import { pragueToday } from '../src/portal-grants/portal-fences.service.js';
import {
  chooseLiquidLot,
  correctCrate,
  fillingSession,
  fillLoadCrate,
  fillScan,
  finishCrate,
  labelScan,
} from './support/labeling-fixtures.js';
import { crateFactory, createHotel, type MadeCrate } from './support/order-fixtures.js';
import { operationsCheck } from './support/portal-check.js';
import {
  DELIVERED,
  look,
  pickUp,
  RETURN_ENV,
  returnsApi,
  shipCrates,
  type ShippedOrder,
} from './support/return-fixtures.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * DRAFT for review (handover PORTAL-AUDIT-ESG-20261207 §4, Codex review of 7. 12.): the ESG read
 * model on synthetic data, real database, FAKE carrier. Not routed; nothing here is shown to a
 * portal user yet.
 *  - unit = one bottle in one delivered allocation (a second circulation is a new occurrence);
 *  - delivered by the carrier's event on the crate's OWN parcel (a partial delivery counts only
 *    the delivered crates), Prague month bounds;
 *  - litres from the FILL ledger of that occurrence (a filled bottle taken out of its crate is
 *    never counted), exact ml → l only;
 *  - SORTED completed in a period apart from the delivered cohort's "returned so far";
 *  - scope: exactly one active grant of the user; history before the payer's grant chain began,
 *    or of a fenced payer, is not released.
 */
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
/** 30. 11. 2026 23:30 UTC = 1. 12. 00:30 in Prague (December); 22:30 UTC = 23:30 (November). */
const T_DEC = '2026-11-30T23:30:00.000Z';
const T_NOV = '2026-11-30T22:30:00.000Z';
const T_DEC_2 = '2026-12-01T10:00:00.000Z';
const ALL: EsgWindow['window'] = {
  from: new Date('2000-01-01T00:00:00Z'),
  to: new Date('2100-01-01T00:00:00Z'),
};

describe.skipIf(!hasDatabase)('portal ESG read model (draft)', () => {
  let t: TestApp;
  let fa: TestApp;
  let admin: string;
  let adminId: string;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  let api: ReturnType<typeof returnsApi>;
  const financeToken = randomBytes(32).toString('base64url');
  const http = () => request(t.app.getHttpServer());
  const finance = (path: string) =>
    request(fa.app.getHttpServer())
      .post(`/api/internal/v1/finance/${path}`)
      .set('Authorization', `Bearer ${financeToken}`)
      .set('x-ayvo-session', admin.replace(/^ayvo_session=/, ''));
  const wash = (url: string) =>
    http()
      .post('/api/admin/returns/after-wash')
      .send({ requestId: randomUUID(), scannedValue: url });

  /** The carrier delivers only these crates' parcels, at `at` (the event's own time). */
  async function deliverAt(shipped: ShippedOrder, at: string, parcels = shipped.numbers) {
    for (const n of parcels) testCarrierControl.track(n, { statusId: DELIVERED, at });
    await look(t, shipped.shipmentId);
  }
  async function returnBottles(crate: MadeCrate) {
    const r = await api.open();
    await api.scanCrate(r.code, crate.crateUrl).expect(200);
    for (const url of crate.bottleUrls) await api.scanBottle(r.code, url, 'GOOD').expect(200);
  }
  const fig = (w: EsgWindow, from: string, to = from) =>
    esgFigures(t.prisma, [w], { from, to }).then((x) => x[0]!);

  beforeAll(async () => {
    t = await createTestApp({ ...RETURN_ENV, FINANCE_SERVICE_TOKEN_SHA256: sha(financeToken) });
    fa = await createTestApp(
      { FINANCE_SERVICE_TOKEN_SHA256: sha(financeToken) },
      {},
      { auth: 'real' },
    );
    const a = await prepareInvitedUser(fa, {
      email: `esg-admin-${randomUUID().slice(0, 8)}@ayvo.test`,
      displayName: 'Admin',
    });
    adminId = a.id;
    await fa.prisma.userRole.create({
      data: { userId: a.id, roleCode: 'ADMIN', grantReason: 'ESG read model test' },
    });
    admin = await sessionCookie(fa, a.email);
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    factory = await crateFactory(t, { capacity: 2 });
    api = returnsApi(t);
  });
  afterAll(async () => {
    testCarrierControl.reset();
    if (adminId)
      await t.prisma.userRole.updateMany({
        where: { userId: adminId, roleCode: 'ADMIN', revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'end of test' },
      });
    await t?.close();
    await fa?.close();
  });

  it('occurrences, own parcel, Prague months, FILL ledger, completed vs cohort, second circulation', async () => {
    const hotel = await createHotel(t, { name: 'Hotel ESG (syntetický)' });
    const w: EsgWindow = { hotelId: hotel.id, name: hotel.name, window: ALL };
    // A filled bottle taken out of its crate: its FILL stays in the ledger, never in a delivery.
    const loose = await factory.make('FILLING');
    const looseCode = (
      await t.prisma.bottle.findUniqueOrThrow({ where: { id: loose.bottleIds[0]! } })
    ).code;
    expect(
      (await correctCrate(t, loose.crateCode, 'remove-bottle', { bottle: looseCode })).status,
    ).toBe(200);

    // O1: c1 delivered 1. 12. 00:30 Prague, c2 30. 11. 23:30 Prague.
    const [c1, c2] = [await factory.make(), await factory.make()];
    const o1 = await shipCrates(t, hotel.code, factory.kit.productCode, [c1, c2]);
    await pickUp(t, o1);
    await deliverAt(o1, T_DEC, [o1.numbers[0]!]);
    await deliverAt(o1, T_NOV, [o1.numbers[1]!]);
    // O2: a partial delivery — only c3's parcel; c4 stays with the carrier.
    const [c3, c4] = [await factory.make(), await factory.make()];
    const o2 = await shipCrates(t, hotel.code, factory.kit.productCode, [c3, c4]);
    await pickUp(t, o2);
    await deliverAt(o2, T_DEC_2, [o2.numbers[0]!]);
    expect((await t.prisma.order.findUniqueOrThrow({ where: { code: o2.order } })).status).not.toBe(
      'DELIVERED',
    );

    // c1 and c2 come back (SORTED now); c1's bottles are washed, refilled in the same crate and
    // delivered again in December: the same two bottles, two new occurrences.
    await returnBottles(c1);
    await returnBottles(c2);
    for (const url of c1.bottleUrls) expect((await wash(url)).status).toBe(200);
    const station = await factory.openStation({ withLot: false, crateUrl: c1.crateUrl });
    for (const url of c1.bottleUrls)
      expect((await labelScan(t, station.sessionId, url)).status).toBe(200);
    const fs = await fillingSession(t, 'HAND_SOAP');
    expect((await fillLoadCrate(t, fs, c1.crateUrl)).status).toBe(200);
    expect((await chooseLiquidLot(t, fs, await factory.receiveLiquid())).status).toBe(200);
    for (const url of c1.bottleUrls) expect((await fillScan(t, fs, url)).status).toBe(200);
    expect((await finishCrate(t, fs)).status).toBe(200);
    const o3 = await shipCrates(t, hotel.code, factory.kit.productCode, [c1]);
    await pickUp(t, o3);
    await deliverAt(o3, T_DEC_2);

    const dec = await fig(w, '2026-12');
    // c1 (1st), c3, c1 (2nd circulation): 3 allocations, 6 occurrences — c4 not delivered.
    expect(dec.delivered).toEqual({ crates: 3, occurrences: 6 });
    expect(dec.deliveredLiquid).toEqual({
      litres: '1.98', // 6 × 330 ml from the ledger; the loose bottle's FILL never counted
      occurrences: 6,
      unconverted: [],
      withoutFillLedger: 0,
    });
    // The December cohort: only c1's first circulation is back so far — never a rate.
    expect(dec.cohortReturnedSoFar).toEqual({ returned: 2, delivered: 6 });
    expect(dec.excluded).toEqual([]);

    const nov = await fig(w, '2026-11');
    expect(nov.delivered).toEqual({ crates: 1, occurrences: 2 });
    expect(nov.deliveredLiquid.litres).toBe('0.66');
    expect(nov.cohortReturnedSoFar).toEqual({ returned: 2, delivered: 2 });
    expect(nov.completedCyclesInPeriod).toBe(0); // returned later, not in November

    // Completed in the month of the return scans (now): c1 and c2, 4 SORTED — whatever cohort.
    const now = await fig(w, pragueToday().slice(0, 7));
    expect(now.completedCyclesInPeriod).toBe(4);
  });

  it('scope: exactly one grant of the user; a payer change of the same hotel releases no history across payers', async () => {
    const hotel = await createHotel(t, { name: 'Hotel Převod ESG (syntetický)' });
    const user = await t.prisma.user.create({
      data: {
        email: `esg-portal-${randomUUID().slice(0, 8)}@ayvo.test`,
        displayName: 'Portal ESG',
        audience: 'PORTAL',
      },
    });
    const [payerA, payerB] = [randomUUID(), randomUUID()];
    const grant = async (payer: string, revision: number) => {
      const r = await finance('portal-grants').send({
        requestId: randomUUID(),
        userId: user.id,
        payerCustomerId: payer,
        hotelIds: [hotel.id],
        reason: 'synthetic portal grant',
        financeCheck: operationsCheck([hotel.id], { revision }),
      });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return (r.body as { id: string }).id;
    };
    // Payer A's grant; a crate delivered under A.
    const gA = await grant(payerA, 1);
    const a1 = await factory.make();
    const oa = await shipCrates(t, hotel.code, factory.kit.productCode, [a1]);
    await pickUp(t, oa);
    await deliverAt(oa, new Date().toISOString());
    const underA = (await esgWindows(t.prisma, user.id, gA))!;
    expect(underA.map((h) => h.window !== null)).toEqual([true]);
    const asA = (await esgFigures(t.prisma, underA, { from: '2026-01', to: '2030-12' }))[0]!;
    expect(asA.delivered.occurrences).toBe(2);

    // The hotel moves to payer B: Finance fences A (last day yesterday), B's grant for the same
    // user and the same hotel.id.
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const fenced = await finance('portal-fences').send({
      requestId: randomUUID(),
      payerCustomerId: payerA,
      hotelId: hotel.id,
      endsOn: yesterday,
      termsRevision: 2,
      reason: 'Převod hotelu (syntetický)',
    });
    expect(fenced.status, JSON.stringify(fenced.body)).toBe(200);
    const gB = await grant(payerB, 2);

    // A: the hotel is no longer operational — nothing released, not even A's own history.
    const afterA = (await esgWindows(t.prisma, user.id, gA))!;
    expect(afterA[0]!.window).toBeNull();
    const asAafter = (await esgFigures(t.prisma, afterA, { from: '2026-01', to: '2030-12' }))[0]!;
    expect(asAafter.delivered.occurrences).toBe(0);
    // B: only from B's grant on — A's delivery is not B's history.
    const underB = (await esgWindows(t.prisma, user.id, gB))!;
    const asB = (await esgFigures(t.prisma, underB, { from: '2026-01', to: '2030-12' }))[0]!;
    expect(asB.delivered.occurrences).toBe(0);
    expect(asB.excluded).toEqual([{ reason: 'BEFORE_ACCESS_WINDOW', occurrences: 2 }]);
    // A crate delivered after B's grant is B's.
    const b1 = await factory.make();
    const ob = await shipCrates(t, hotel.code, factory.kit.productCode, [b1]);
    await pickUp(t, ob);
    await deliverAt(ob, new Date().toISOString());
    const asB2 = (
      await esgFigures(t.prisma, (await esgWindows(t.prisma, user.id, gB))!, {
        from: '2026-01',
        to: '2030-12',
      })
    )[0]!;
    expect(asB2.delivered.occurrences).toBe(2);
    expect(asB2.excluded).toEqual([{ reason: 'BEFORE_ACCESS_WINDOW', occurrences: 2 }]);

    // Exactly the named grant of this user: another user's grant id is nothing.
    const other = await t.prisma.user.create({
      data: {
        email: `esg-other-${randomUUID().slice(0, 8)}@ayvo.test`,
        displayName: 'Other',
        audience: 'PORTAL',
      },
    });
    expect(await esgWindows(t.prisma, other.id, gB)).toBeNull();
  });
});
