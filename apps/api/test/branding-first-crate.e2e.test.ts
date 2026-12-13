import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import {
  labelingSession,
  labelScan,
  loadCrate,
  registerCrate,
  setContext,
} from './support/labeling-fixtures.js';
import {
  crateFactory,
  createHotel,
  createOrder,
  scanCrate,
  type MadeCrate,
} from './support/order-fixtures.js';
import { deliver, pickUp, RETURN_ENV, returnsApi, shipCrates } from './support/return-fixtures.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

type Factory = Awaited<ReturnType<typeof crateFactory>>;

/**
 * EVIDENCE (P0 branding audit, Codex 2026-12-09) — documents today's behaviour, changes nothing.
 * Two approved label designs of ONE product stand for the custom labels of two fictitious hotel
 * groups ("group A" and "group B"; no new entity, no duplicated product). A design belongs to the
 * product (ProductLabelApproval), never to a customer, and an order line pins its design with its
 * FIRST crate (orders.service.ts, LINE_VERSION_MISMATCH only from the second crate on). So:
 *  1. a group-A hotel's order accepts a first crate with group B's valid label;
 *  2. the line is then pinned to B: a crate with A's own label is refused for the rest of it;
 *  3. retention: that bottle, delivered, returned and washed, keeps its binding (no automatic
 *     change of brand); the station places it again ONLY under its own design (BINDING_MISMATCH
 *     otherwise — an invariant main already has), so it can go back to any hotel again only by 1.
 * Synthetic data only, the FAKE carrier.
 */
describe.skipIf(!hasDatabase)('branding: the first crate pins the label design (evidence)', () => {
  let t: TestApp;
  let factory: Factory;
  let api: ReturnType<typeof returnsApi>;
  const http = () => request(t.app.getHttpServer());
  const wash = (url: string) =>
    http()
      .post('/api/admin/returns/after-wash')
      .send({ requestId: randomUUID(), scannedValue: url });
  const binding = (bottleId: string) =>
    t.prisma.bottleProductBinding.findUniqueOrThrow({ where: { bottleId } });

  let designB = '';
  let designA = '';
  let crateB: MadeCrate;
  let crateA: MadeCrate;
  let hotelA = '';

  beforeAll(async () => {
    t = await createTestApp(RETURN_ENV);
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    factory = await crateFactory(t, { capacity: 2 });
    api = returnsApi(t);
    // Group B's design first, then group A's (both approved for the same product).
    crateB = await factory.make();
    designB = factory.designVersion();
    await factory.refill();
    designA = factory.designVersion();
    crateA = await factory.make();
    hotelA = (await createHotel(t, { name: 'AYVO Demo Hotels – Praha (fiktivní skupina A)' })).code;
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await t?.close();
  });

  it('two approved designs of one product; the approval names the product, never a customer', async () => {
    expect(designA).not.toBe(designB);
    const product = await t.prisma.product.findFirstOrThrow({
      where: { code: factory.kit.productCode },
    });
    const approvals = await t.prisma.productLabelApproval.findMany({
      where: { productId: product.id },
    });
    expect(approvals.map((a) => a.labelTemplateVersionId).sort()).toEqual(
      expect.arrayContaining([designA, designB].sort()),
    );
    for (const a of approvals) expect(Object.keys(a)).not.toContain('hotelId');
    for (const a of approvals) expect(Object.keys(a)).not.toContain('customerId');
  });

  it("GAP: a group-A hotel's first crate may carry group B's valid label; the line is then pinned to B", async () => {
    const order = await createOrder(t, hotelA, [
      { productCode: factory.kit.productCode, crates: 2 },
    ]);
    const first = await scanCrate(t, order.code, crateB.crateUrl);
    expect(first.status, JSON.stringify(first.body)).toBe(200); // accepted: nothing ties B to the hotel
    const line = await t.prisma.orderLine.findFirstOrThrow({
      where: { order: { code: order.code } },
    });
    expect(line.labelTemplateVersionId).toBe(designB);
    // Group A's own label is now refused for the rest of this line.
    const second = await scanCrate(t, order.code, crateA.crateUrl);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('LINE_VERSION_MISMATCH');
  });

  it('retention: delivered, returned and washed, the bottle keeps its design (no automatic change of brand)', async () => {
    // A third approved design of the product ("group B", a later series), delivered to group A.
    await factory.refill();
    const designShipped = factory.designVersion();
    const shipped = await factory.make();
    const order = await shipCrates(t, hotelA, factory.kit.productCode, [shipped]);
    await pickUp(t, order);
    await deliver(t, order);
    const receipt = await api.open();
    await api.scanCrate(receipt.code, shipped.crateUrl).expect(200);
    for (const url of shipped.bottleUrls)
      await api.scanBottle(receipt.code, url, 'GOOD').expect(200);
    for (const url of shipped.bottleUrls) expect((await wash(url)).status).toBe(200);
    for (const id of shipped.bottleIds) {
      expect((await t.prisma.bottle.findUniqueOrThrow({ where: { id } })).status).toBe(
        'READY_FOR_REUSE',
      );
      expect((await binding(id)).labelTemplateVersionId).toBe(designShipped); // kept, never changed
    }
    // The next circulation: the ordinary station with ANOTHER approved design of the product.
    await factory.refill();
    const station = await factory.openStation({ withLot: false });
    const placed = await labelScan(t, station.sessionId, shipped.bottleUrls[0]!);
    // INVARIANT (already in main): a washed bottle goes back only under its own design.
    expect(placed.status, JSON.stringify(placed.body)).toBe(409);
    expect(placed.body.code).toBe('BINDING_MISMATCH');
    // Under its own design it is placed again (REUSE: no new label, nothing consumed).
    const ls = await labelingSession(t);
    const ctx = await setContext(t, ls, {
      productCode: factory.kit.productCode,
      labelTemplateVersionId: designShipped,
      sourceLotId: null,
    });
    expect(ctx.status, JSON.stringify(ctx.body)).toBe(200);
    const crateUrl = await registerCrate(t, factory.kit.crateTypeCode);
    expect((await loadCrate(t, ls, crateUrl)).status).toBe(200);
    const again = await labelScan(t, ls, shipped.bottleUrls[0]!);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.outcome).toBe('PLACED');
    expect((await binding(shipped.bottleIds[0]!)).labelTemplateVersionId).toBe(designShipped);
  });
});
