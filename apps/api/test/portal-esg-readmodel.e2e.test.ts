import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { esgFigures, esgReport, esgWindows, type EsgWindow } from '../src/portal/esg-read-model.js';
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
import { invoicesCheck, operationsCheck } from './support/portal-check.js';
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
import { createTestApp, hasDatabase, type TestApp, withPrivileged } from './support/test-app.js';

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
/** 'YYYY-MM' of the month before (across a year). */
const previousMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
/** The last calendar day of a 'YYYY-MM' month, 'YYYY-MM-DD'. */
const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const pragueWall = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** The UTC instant (ISO) of a Prague wall-clock time on a day, CET or CEST. */
const pragueAt = (day: string, hhmm: string) => {
  for (const offset of [1, 2]) {
    const at = new Date(`${day}T${hhmm}:00.000Z`);
    at.setUTCHours(at.getUTCHours() - offset);
    if (pragueWall.format(at) === `${day} ${hhmm}`) return at.toISOString();
  }
  throw new Error(`no Prague time ${day} ${hhmm}`);
};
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
    const c = await api.scanCrate(r.code, crate.crateUrl);
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    for (const url of crate.bottleUrls) await api.scanBottle(r.code, url, 'GOOD').expect(200);
  }
  const fig = (w: EsgWindow, from: string, to = from, asOf?: Date) =>
    esgFigures(t.prisma, [w], { from, to }, asOf).then((x) => x[0]!.figures!);
  const portalUser = (tag: string) =>
    t.prisma.user.create({
      data: {
        email: `esg-${tag}-${randomUUID().slice(0, 8)}@ayvo.test`,
        displayName: `Portal ${tag}`,
        audience: 'PORTAL',
      },
    });
  /** Finance → core: a grant (201), its id. */
  async function issue(
    userId: string,
    payerCustomerId: string,
    hotelIds: string[],
    financeCheck: object,
  ) {
    const r = await finance('portal-grants').send({
      requestId: randomUUID(),
      userId,
      payerCustomerId,
      hotelIds,
      reason: 'synthetic portal grant',
      financeCheck,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return (r.body as { id: string }).id;
  }
  /** Washes the crate's returned bottles, places them again in the same crate and fills it. */
  async function refill(crate: MadeCrate, f: typeof factory) {
    for (const url of crate.bottleUrls) expect((await wash(url)).status).toBe(200);
    const station = await f.openStation({ withLot: false, crateUrl: crate.crateUrl });
    for (const url of crate.bottleUrls) {
      const placed = await labelScan(t, station.sessionId, url);
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
    }
    const fs = await fillingSession(t, 'HAND_SOAP');
    const loaded = await fillLoadCrate(t, fs, crate.crateUrl);
    expect(loaded.status, JSON.stringify(loaded.body)).toBe(200);
    expect((await chooseLiquidLot(t, fs, await f.receiveLiquid())).status).toBe(200);
    for (const url of crate.bottleUrls) {
      const filled = await fillScan(t, fs, url);
      expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    }
    const done = await finishCrate(t, fs);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
  }
  /** Ship these crates to the hotel in one order and deliver them now. */
  async function deliverNow(
    hotelCode: string,
    crates: MadeCrate[],
    product = factory.kit.productCode,
  ) {
    const o = await shipCrates(t, hotelCode, product, crates);
    await pickUp(t, o);
    await deliverAt(o, new Date().toISOString());
  }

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
    // Reused bottles: c1's second circulation (FILLED anchored to REUSE_READY); the other four are
    // first fills (anchored to LABEL_APPLIED).
    expect(dec.reuse).toEqual({
      occurrences: 2,
      litres: '0.66',
      litresOccurrences: 2,
      firstFill: 4,
      undocumented: 0,
    });

    const nov = await fig(w, '2026-11');
    expect(nov.delivered).toEqual({ crates: 1, occurrences: 2 });
    expect(nov.deliveredLiquid.litres).toBe('0.66');
    expect(nov.cohortReturnedSoFar).toEqual({ returned: 2, delivered: 2 });
    expect(nov.completedCyclesInPeriod).toBe(0); // returned later, not in November
    expect(nov.reuse).toEqual({
      occurrences: 0, // documented first fills only: a true 0
      litres: '0',
      litresOccurrences: 0,
      firstFill: 2,
      undocumented: 0,
    });

    // Completed in the month of the return scans (now): c1 and c2, 4 SORTED — whatever cohort.
    const now = await fig(w, pragueToday().slice(0, 7));
    expect(now.completedCyclesInPeriod).toBe(4);

    // asOf before the return scans: those SORTED do not exist yet for the report.
    const beforeReturns = new Date(T_DEC_2);
    beforeReturns.setUTCHours(beforeReturns.getUTCHours() + 1);
    const novThen = await fig(w, '2026-11', '2026-11', beforeReturns);
    expect(novThen.cohortReturnedSoFar).toEqual({ returned: 0, delivered: 2 });
    // A window that ended before the returns (a fence or a payer change): delivered inside it, so
    // counted as delivered — but the later SORTED is not this payer's, neither returned nor completed.
    const ended: EsgWindow = { ...w, window: { from: ALL!.from, to: beforeReturns } };
    const novEnded = await fig(ended, '2026-11');
    expect(novEnded.delivered.occurrences).toBe(2);
    expect(novEnded.cohortReturnedSoFar).toEqual({ returned: 0, delivered: 2 });
    const nowEnded = await fig(ended, pragueToday().slice(0, 7));
    expect(nowEnded.completedCyclesInPeriod).toBe(0);
  });

  it('Prague months across both DST changes: the local day of the delivery decides', async () => {
    const hotel = await createHotel(t, { name: 'Hotel ESG letní čas (syntetický)' });
    const w: EsgWindow = { hotelId: hotel.id, name: hotel.name, window: ALL };
    const crates = [
      await factory.make(),
      await factory.make(),
      await factory.make(),
      await factory.make(),
    ];
    const o = await shipCrates(t, hotel.code, factory.kit.productCode, crates);
    await pickUp(t, o);
    // CEST (+2): 31. 3. 21:30 UTC = 23:30 March; 22:30 UTC = 1. 4. 00:30 April.
    await deliverAt(o, '2026-03-31T21:30:00.000Z', [o.numbers[0]!]);
    await deliverAt(o, '2026-03-31T22:30:00.000Z', [o.numbers[1]!]);
    // CET (+1) after 25. 10.: 31. 10. 22:30 UTC = 23:30 October; 23:30 UTC = 1. 11. 00:30 November.
    await deliverAt(o, '2026-10-31T22:30:00.000Z', [o.numbers[2]!]);
    await deliverAt(o, '2026-10-31T23:30:00.000Z', [o.numbers[3]!]);
    for (const m of ['2026-03', '2026-04', '2026-10', '2026-11'])
      expect((await fig(w, m)).delivered, m).toEqual({ crates: 1, occurrences: 2 });
    expect((await fig(w, '2026-03', '2026-11')).delivered).toEqual({ crates: 4, occurrences: 8 });
  });

  it('a filled bottle repacked into another crate: delivered, but its litres are not documented there', async () => {
    const hotel = await createHotel(t, { name: 'Hotel ESG přebalení (syntetický)' });
    const w: EsgWindow = { hotelId: hotel.id, name: hotel.name, window: ALL };
    // Its own kit: one product, label design and recipe version for both crates (the shared
    // factory's later refills may carry another snapshot).
    const own = await crateFactory(t, { capacity: 2 });
    // X: one filled + one empty bottle; Y: its filled bottle is taken out (its FILL stays in Y).
    const x = await own.make('FILLING');
    const y = await own.make('FILLING');
    const code = async (id: string) =>
      (await t.prisma.bottle.findUniqueOrThrow({ where: { id } })).code;
    const emptyInX = await code(x.bottleIds[1]!);
    const filledFromY = await code(y.bottleIds[0]!);
    for (const [crate, action, bottle] of [
      [x.crateCode, 'remove-bottle', emptyInX],
      [y.crateCode, 'remove-bottle', filledFromY],
      [x.crateCode, 'add-bottle', filledFromY], // REPACKED: a FILL correction across cycles
    ] as const) {
      const r = await correctCrate(t, crate, action, { bottle });
      expect(r.status, `${action} ${JSON.stringify(r.body)}`).toBe(200);
    }
    const fs = await fillingSession(t, 'HAND_SOAP');
    expect((await fillLoadCrate(t, fs, x.crateUrl)).status).toBe(200);
    expect((await chooseLiquidLot(t, fs, await own.receiveLiquid())).status).toBe(200);
    const done = await finishCrate(t, fs);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const o = await shipCrates(t, hotel.code, own.kit.productCode, [x]);
    await pickUp(t, o);
    await deliverAt(o, T_DEC_2);
    const dec = await fig(w, '2026-12');
    expect(dec.delivered).toEqual({ crates: 1, occurrences: 2 });
    // Only the bottle filled in X's own cycle is documented; the repacked one is coverage.
    expect(dec.deliveredLiquid).toEqual({
      litres: '0.33',
      occurrences: 1,
      unconverted: [],
      withoutFillLedger: 1,
    });
    // The repacked bottle has no FILLED in X's cycle: not documented, never guessed as reused —
    // and, with no documented reuse, never a 0 either: its reuse can be neither confirmed nor
    // ruled out, so the count and the litres are not available (review P2), coverage kept.
    expect(dec.reuse).toEqual({
      occurrences: null,
      litres: null,
      litresOccurrences: 0,
      firstFill: 1,
      undocumented: 1,
    });
  });

  it('month helpers: the month before across a year, the last day, Prague wall-clock times', () => {
    expect(previousMonth('2027-01')).toBe('2026-12'); // the turn of a year
    expect(previousMonth('2026-12')).toBe('2026-11'); // an ordinary month
    expect(previousMonth('2026-03')).toBe('2026-02');
    expect(lastDay('2026-12')).toBe('2026-12-31');
    expect(lastDay('2026-11')).toBe('2026-11-30');
    expect(lastDay('2028-02')).toBe('2028-02-29');
    // The instants of the original fixed times: CET (+1) in winter, CEST (+2) in summer.
    expect(pragueAt(lastDay('2026-11'), '23:30')).toBe(T_NOV);
    expect(pragueAt('2026-12-01', '00:30')).toBe(T_DEC);
    expect(pragueAt('2026-12-01', '11:00')).toBe(T_DEC_2);
    expect(pragueAt(lastDay('2026-12'), '23:30')).toBe('2026-12-31T22:30:00.000Z');
    expect(pragueAt('2026-03-31', '23:30')).toBe('2026-03-31T21:30:00.000Z');
  });

  it('reused bottles: refilled but not delivered counts nothing; a SORTED is no delivery; delivered again in another month', async () => {
    const hotel = await createHotel(t, { name: 'Hotel ESG opakované použití (syntetický)' });
    const w: EsgWindow = { hotelId: hotel.id, name: hotel.name, window: ALL };
    const own = await crateFactory(t, { capacity: 2 });
    const crate = await own.make();
    // The months follow the real return scan (Europe/Prague), never the calendar the test was
    // written in: the first fill is delivered at 23:30 on the last day of the month before it.
    const firstMonth = previousMonth(pragueToday().slice(0, 7));
    const o1 = await shipCrates(t, hotel.code, own.kit.productCode, [crate]);
    await pickUp(t, o1);
    await deliverAt(o1, pragueAt(lastDay(firstMonth), '23:30')); // the first fill
    await returnBottles(crate); // SORTED now: a completed cycle, not a delivery
    const sorted = await t.prisma.bottleEvent.findMany({
      where: { bottleId: { in: crate.bottleIds }, type: 'SORTED' },
      select: { occurredAt: true },
    });
    expect(sorted).toHaveLength(2);
    // The two bottles are scanned separately: at a month's end the scans may fall on both sides
    // of Prague midnight, so the return window runs from the earliest to the latest SORTED month.
    const sortedMs = sorted.map((e) => e.occurredAt.getTime());
    const firstSortedMonth = pragueToday(new Date(Math.min(...sortedMs))).slice(0, 7);
    const lastSortedMonth = pragueToday(new Date(Math.max(...sortedMs))).slice(0, 7);
    // Normally the next month; a run across midnight at a month's end may be one more.
    expect(firstSortedMonth > firstMonth).toBe(true);
    await refill(crate, own);
    // Washed, placed and filled again, not delivered yet: no reused delivery anywhere.
    const before = await fig(w, firstMonth, lastSortedMonth);
    expect(before.reuse).toMatchObject({ occurrences: 0, firstFill: 2 });
    expect(before.completedCyclesInPeriod).toBe(2);
    expect(before.delivered.occurrences).toBe(2);
    // The return months alone: both completed cycles are there, the first fill's delivery is not.
    const returns = await fig(w, firstSortedMonth, lastSortedMonth);
    expect(returns.completedCyclesInPeriod).toBe(2);
    expect(returns.delivered.occurrences).toBe(0);
    // Delivered again after the refill and the pick-up, now, in its own month: the same two
    // physical bottles, two reused occurrences.
    const o2 = await shipCrates(t, hotel.code, own.kit.productCode, [crate]);
    await pickUp(t, o2);
    const secondAt = new Date();
    const secondMonth = pragueToday(secondAt).slice(0, 7);
    expect(secondMonth >= lastSortedMonth).toBe(true);
    await deliverAt(o2, secondAt.toISOString());
    expect((await fig(w, secondMonth)).reuse).toEqual({
      occurrences: 2,
      litres: '0.66',
      litresOccurrences: 2,
      firstFill: 0,
      undocumented: 0,
    });
    expect((await fig(w, firstMonth)).reuse).toMatchObject({ occurrences: 0, firstFill: 2 });
    // One delivered allocation × bottle: the months together (to the last one) count each
    // occurrence once.
    expect((await fig(w, firstMonth, secondMonth)).reuse).toMatchObject({
      occurrences: 2,
      firstFill: 2,
    });
  });

  it('reused bottles across payers: a bottle first delivered under A, reused under B, counts for B only from its own delivery; nothing of A is shown', async () => {
    const hotel = await createHotel(t, { name: 'ESG Opakované lahve plátci (syntetický)' });
    const u = await portalUser('reuse-payers');
    const [payerA, payerB] = [randomUUID(), randomUUID()];
    const gA = await issue(u.id, payerA, [hotel.id], operationsCheck([hotel.id], { revision: 1 }));
    const own = await crateFactory(t, { capacity: 2 });
    const crate = await own.make();
    await deliverNow(hotel.code, [crate], own.kit.productCode);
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
    const gB = await issue(u.id, payerB, [hotel.id], operationsCheck([hotel.id], { revision: 2 }));
    await returnBottles(crate);
    await refill(crate, own);
    const month = pragueToday().slice(0, 7);
    const asB = async () =>
      (await esgReport(t.prisma, u.id, { grantId: gB, from: month, to: month }))!;
    expect((await asB()).total.figures!.reuse.occurrences).toBe(0); // A's first fill is not B's
    await deliverNow(hotel.code, [crate], own.kit.productCode);
    const b = await asB();
    expect(b.total.figures!.reuse).toEqual({
      occurrences: 2,
      litres: '0.66',
      litresOccurrences: 2,
      firstFill: 0,
      undocumented: 0,
    });
    expect(b.total.figures!.delivered.occurrences).toBe(2);
    // The answer names no earlier hotel, payer, bottle or event.
    const text = JSON.stringify(b);
    for (const id of [payerA, gA, ...crate.bottleIds]) expect(text).not.toContain(id);
    // A (fenced): no figures at all.
    const a = (await esgReport(t.prisma, u.id, { grantId: gA, from: month, to: month }))!;
    expect(a.hotels[0]!.figures).toBeNull();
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
    expect(asA.figures!.delivered.occurrences).toBe(2);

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
    expect(asAafter.status).toBe('NOT_OPERATIONAL');
    expect(asAafter.figures).toBeNull(); // not available — never zeros
    // B: only from B's grant on — A's delivery is not B's history.
    const underB = (await esgWindows(t.prisma, user.id, gB))!;
    const asB = (await esgFigures(t.prisma, underB, { from: '2026-01', to: '2030-12' }))[0]!
      .figures!;
    expect(asB.delivered.occurrences).toBe(0);
    expect(asB.excluded).toEqual([]); // A's delivery is not B's — not even counted as excluded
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
    )[0]!.figures!;
    expect(asB2.delivered.occurrences).toBe(2);
    expect(asB2.excluded).toEqual([]);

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
  it('one named grant: each hotel and the sum of the grant; a foreign grant is never combined', async () => {
    const [h1, h2, h3, h4] = [
      await createHotel(t, { name: 'ESG Grant A – hotel 1 (syntetický)' }),
      await createHotel(t, { name: 'ESG Grant A – hotel 2 (syntetický)' }),
      await createHotel(t, { name: 'ESG Grant A – hotel 3 jen faktury (syntetický)' }),
      await createHotel(t, { name: 'ESG Grant B – cizí hotel (syntetický)' }),
    ];
    const [u, v] = [await portalUser('a'), await portalUser('b')];
    const [payerA, payerB] = [randomUUID(), randomUUID()];
    // Grant A: hotels 1 and 2 with OPERATIONS, hotel 3 INVOICES only. Grant B: payer B, hotel 4.
    const ops = operationsCheck([h1.id, h2.id]);
    const mixed = {
      ...ops,
      hotels: [...ops.hotels, ...invoicesCheck([h3.id]).hotels].sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
    };
    const gA = await issue(u.id, payerA, [h1.id, h2.id, h3.id], mixed);
    const gB = await issue(v.id, payerB, [h4.id], operationsCheck([h4.id]));

    // Deliveries (capacity 2): hotel 1 one crate, hotel 2 two crates, hotel 3 one, hotel 4 one.
    const c1 = await factory.make();
    await deliverNow(h1.code, [c1]);
    await deliverNow(h2.code, [await factory.make(), await factory.make()]);
    await deliverNow(h3.code, [await factory.make()]);
    await deliverNow(h4.code, [await factory.make()]);
    await returnBottles(c1); // hotel 1's crate is back: 2 SORTED

    const month = pragueToday().slice(0, 7);
    const rA = (await esgReport(t.prisma, u.id, { grantId: gA, from: month, to: month }))!;
    const byName = [...rA.hotels].sort((a, b) => a.name.localeCompare(b.name));
    expect(
      byName.map((h) => [
        h.status,
        h.figures!.delivered,
        h.figures!.deliveredLiquid.litres,
        h.figures!.completedCyclesInPeriod,
      ]),
    ).toEqual([
      ['INCLUDED', { crates: 1, occurrences: 2 }, '0.66', 2],
      ['INCLUDED', { crates: 2, occurrences: 4 }, '1.32', 0],
    ]);
    // INVOICES only: not part of ESG at all — not listed, no name, not counted anywhere.
    expect(rA.hotels.map((h) => h.hotelId)).not.toContain(h3.id);
    expect(JSON.stringify(rA)).not.toContain(h3.name);
    expect(rA.total).toEqual({
      hotels: { included: 2, notOperational: 0 },
      figures: {
        delivered: { crates: 3, occurrences: 6 },
        deliveredLiquid: { litres: '1.98', occurrences: 6, unconverted: [], withoutFillLedger: 0 },
        reuse: {
          occurrences: 0,
          litres: '0',
          litresOccurrences: 0,
          firstFill: 6,
          undocumented: 0,
        },
        completedCyclesInPeriod: 2,
        cohortReturnedSoFar: { returned: 2, delivered: 6 },
        excluded: [],
      },
    });
    expect(rA.hotels.map((h) => h.hotelId)).not.toContain(h4.id);
    expect(rA.unavailable.map((x) => x.metric)).toEqual([
      'consumption',
      'plasticSaved',
      'co2e',
      'returnRate',
    ]);

    // Grant B sees only its own hotel; the grants are never combined, either way round.
    const rB = (await esgReport(t.prisma, v.id, { grantId: gB, from: month, to: month }))!;
    expect(rB.hotels.map((h) => h.hotelId)).toEqual([h4.id]);
    expect(rB.total.figures!.delivered).toEqual({ crates: 1, occurrences: 2 });
    expect(await esgReport(t.prisma, u.id, { grantId: gB, from: month, to: month })).toBeNull();
    expect(await esgReport(t.prisma, v.id, { grantId: gA, from: month, to: month })).toBeNull();
    // A revoked grant is nothing.
    const revoked = await http()
      .post(`/api/admin/identity/portal-grants/${gB}/revoke`)
      .send({ reason: 'Konec testu (syntetický)' });
    expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
    expect(await esgReport(t.prisma, v.id, { grantId: gB, from: month, to: month })).toBeNull();
  });

  it('a fence resolution opens only what follows it; history before it stays unreleased, counted', async () => {
    const hotel = await createHotel(t, { name: 'ESG Plot a obnova (syntetický)' });
    const u = await portalUser('fence');
    const payer = randomUUID();
    const g1 = await issue(u.id, payer, [hotel.id], operationsCheck([hotel.id], { revision: 1 }));
    await deliverNow(hotel.code, [await factory.make()]); // under g1, before the fence

    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const fenced = await finance('portal-fences').send({
      requestId: randomUUID(),
      payerCustomerId: payer,
      hotelId: hotel.id,
      endsOn: yesterday,
      termsRevision: 2,
      reason: 'Plot (syntetický)',
    });
    expect(fenced.status, JSON.stringify(fenced.body)).toBe(200);
    expect((await esgWindows(t.prisma, u.id, g1))![0]!.window).toBeNull();

    // The restore in r3 resolves the fence; the grant checked in r1 stays closed until re-checked.
    const resolved = await finance('portal-fence-resolutions').send({
      kind: 'RESTORE',
      restoreRequestId: randomUUID(),
      payerCustomerId: payer,
      hotelId: hotel.id,
      restoreRevision: 3,
      fenceIds: [(fenced.body as { id: string }).id],
    });
    expect(resolved.status, JSON.stringify(resolved.body)).toBe(200);
    expect((await esgWindows(t.prisma, u.id, g1))![0]!.window).toBeNull();
    const replaced = await finance(`portal-grants/${g1}/replace`).send({
      requestId: randomUUID(),
      payerCustomerId: payer,
      hotelIds: [hotel.id],
      reason: 'Nové ověření po obnově (syntetické)',
      financeCheck: operationsCheck([hotel.id], { revision: 3 }),
    });
    expect(replaced.status, JSON.stringify(replaced.body)).toBe(201);
    const g2 = (replaced.body as { id: string }).id;

    // The window starts at the resolution, not at g1: the earlier delivery is not released.
    const [w] = (await esgWindows(t.prisma, u.id, g2))!;
    const resolution = await t.prisma.portalOperationalFenceResolution.findFirstOrThrow({
      where: { fenceId: (fenced.body as { id: string }).id },
    });
    expect(w!.window!.from.toISOString()).toBe(resolution.createdAt.toISOString());
    const month = pragueToday().slice(0, 7);
    const before = (await esgReport(t.prisma, u.id, { grantId: g2, from: month, to: month }))!;
    expect(before.total.figures!.delivered.occurrences).toBe(0);
    // Nothing before the resolution is read: not delivered, not counted as excluded either.
    expect(before.total.figures!.excluded).toEqual([]);
    // A delivery after the resolution is this payer's again.
    await deliverNow(hotel.code, [await factory.make()]);
    const after = (await esgReport(t.prisma, u.id, { grantId: g2, from: month, to: month }))!;
    expect(after.total.figures!.delivered.occurrences).toBe(2);
    expect(after.total.figures!.excluded).toEqual([]);
  });

  it('isolation (Codex review of 2a944506): earlier history never changes the new payer’s answer; exceptions inside its window still count', async () => {
    const hotel = await createHotel(t, { name: 'ESG Izolace plátců (syntetický)' });
    const u = await portalUser('isolation');
    const [payerA, payerB] = [randomUUID(), randomUUID()];
    // Payer A's history: a crate delivered under A.
    await issue(u.id, payerA, [hotel.id], operationsCheck([hotel.id], { revision: 1 }));
    const a1 = await factory.make();
    await deliverNow(hotel.code, [a1]);
    // The hotel moves to payer B.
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
    const gB = await issue(u.id, payerB, [hotel.id], operationsCheck([hotel.id], { revision: 2 }));
    // B's own crate, delivered inside B's window.
    await deliverNow(hotel.code, [await factory.make()]);

    // B's answer at a fixed moment (summary, exclusions, coverage — the whole hotel figure).
    const asOf = new Date(Date.now() + 300_000);
    const month = pragueToday().slice(0, 7);
    const answer = async () => {
      const windows = (await esgWindows(t.prisma, u.id, gB, asOf))!;
      return esgFigures(t.prisma, windows, { from: month, to: month }, asOf);
    };
    const first = await answer();
    expect(first[0]!.figures!.delivered.occurrences).toBe(2);
    expect(first[0]!.figures!.excluded).toEqual([]);

    // Earlier records change: A's bottles are returned and sorted now, and another crate shows a
    // delivery dated before B's window (the carrier's own event time).
    await returnBottles(a1);
    const late = await shipCrates(t, hotel.code, factory.kit.productCode, [await factory.make()]);
    await pickUp(t, late);
    await deliverAt(late, new Date(Date.now() - 2 * 86_400_000).toISOString());
    // B's answer is byte for byte the same: nothing of A's history is read.
    expect(await answer()).toEqual(first);

    // Inside B's window an exception still counts. The official steps never let a SORTED come
    // before its delivery (a return of an undelivered crate is refused), so the anomaly is a
    // simulated carrier correction of the delivery time — a test fixture, privileged, synthetic:
    // the delivery now dated a minute after the bottles were sorted back → AMBIGUOUS.
    const odd = await factory.make();
    const shipped = await shipCrates(t, hotel.code, factory.kit.productCode, [odd]);
    await pickUp(t, shipped);
    await deliverAt(shipped, new Date().toISOString());
    await returnBottles(odd);
    await withPrivileged((db) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
        await tx.$executeRaw`
          UPDATE "shipment_parcel_progress" SET "delivered_at" = now() + interval '1 minute'
           WHERE "parcel_id" IN (SELECT "id" FROM "shipment_parcels"
                                  WHERE "shipment_id" = ${shipped.shipmentId}::uuid)`;
      }),
    );
    const third = (await answer())[0]!.figures!;
    expect(third.excluded).toEqual([{ reason: 'AMBIGUOUS', occurrences: 2 }]);
    expect(third.delivered.occurrences).toBe(2); // still only B's unambiguous crate
  });
});
