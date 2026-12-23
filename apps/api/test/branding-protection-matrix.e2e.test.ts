import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import {
  crateFactory,
  createHotel,
  createOrder,
  scanCrate,
  type MadeCrate,
} from './support/order-fixtures.js';
import { pickUp, RETURN_ENV, shipCrates } from './support/return-fixtures.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

type Factory = Awaited<ReturnType<typeof crateFactory>>;

/**
 * EVIDENCE (P0 protection of customer-branded bottles, owner 2026-12-20). It follows #242 and
 * documents today's behaviour on main 3a510239. It changes nothing.
 *
 * Four approved label designs of ONE product:
 * - STD: the standard label;
 * - A: the private label of fictitious group A;
 * - A2: another revision of A;
 * - B: the private label of fictitious group B.
 * Three hotels: A, B and standard. Nothing in the data ties a design to a customer.
 *
 * Every `GAP` below is a case the proposal must turn into a server-side refusal BEFORE any write.
 * `HOLDS` marks what main already guarantees. The return → wash → refill path is covered by #242
 * test 3 and not repeated here. Synthetic data only, the FAKE carrier.
 */
describe.skipIf(!hasDatabase)('branding protection matrix (evidence, today on main)', () => {
  let t: TestApp;
  let f: Factory;
  const http = () => request(t.app.getHttpServer());
  const design: Record<'STD' | 'A' | 'A2' | 'B' | 'C', string> = {
    STD: '',
    A: '',
    A2: '',
    B: '',
    C: '',
  };
  const crates: Record<keyof typeof design, MadeCrate[]> = {
    STD: [],
    A: [],
    A2: [],
    B: [],
    C: [],
  };
  const hotel = { A: '', B: '', STD: '' };
  const line = (order: string) =>
    t.prisma.orderLine.findFirstOrThrow({ where: { order: { code: order } } });
  const order = (h: string, n = 1) =>
    createOrder(t, h, [{ productCode: f.kit.productCode, crates: n }]);

  beforeAll(async () => {
    t = await createTestApp(RETURN_ENV);
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    f = await crateFactory(t, { capacity: 2 });
    // Each refill is a new approved design of the same product (a new printed series).
    const series: [keyof typeof design, number][] = [
      ['STD', 3],
      ['A', 7],
      ['A2', 1],
      ['B', 5],
      ['C', 2], // a private label of an older open order and a prepared shipment
    ];
    for (const [key, n] of series) {
      await f.refill();
      design[key] = f.designVersion();
      for (let i = 0; i < n; i++) crates[key].push(await f.make());
    }
    hotel.A = (await createHotel(t, { name: 'Fiktivní skupina A – Praha' })).code;
    hotel.B = (await createHotel(t, { name: 'Fiktivní skupina B – Brno' })).code;
    hotel.STD = (await createHotel(t, { name: 'Standardní hotel – Olomouc' })).code;
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await t?.close();
  });

  it('no persistent requirement exists: a new line, manual or planned, names no design', async () => {
    const o = await order(hotel.A);
    expect((await line(o.code)).labelTemplateVersionId).toBeNull();
    // The only design column on an order line is the temporary pin (DB: NULL while 0 crates).
    const cols = await t.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name IN ('order_lines', 'supply_plan_rules', 'hotels')
        AND column_name LIKE '%label%' ORDER BY column_name`;
    expect(cols.map((c) => c.column_name)).toEqual(['label_template_version_id']);
  });

  it('GAP matrix: the first crate of ANY approved design is accepted for ANY hotel', async () => {
    const cases: [keyof typeof hotel, keyof typeof design][] = [
      ['A', 'B'], // another group's private label
      ['A', 'STD'], // the standard label where the customer's own is required
      ['STD', 'A'], // a private label to a standard customer
      ['B', 'A'],
      ['A', 'A'], // the intended pairs are accepted too, but for no better reason
      ['STD', 'STD'],
    ];
    for (const [h, d] of cases) {
      const o = await order(hotel[h]);
      const r = await scanCrate(t, o.code, crates[d].pop()!.crateUrl);
      expect(r.status, `${h} × ${d}: ${JSON.stringify(r.body)}`).toBe(200);
      expect((await line(o.code)).labelTemplateVersionId).toBe(design[d]);
    }
  });

  it('HOLDS within a line: another revision of the same product is refused after the first crate', async () => {
    const o = await order(hotel.A, 2);
    expect((await scanCrate(t, o.code, crates.A.pop()!.crateUrl)).status).toBe(200);
    const other = await scanCrate(t, o.code, crates.A2[0]!.crateUrl);
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('LINE_VERSION_MISMATCH');
    // GAP: on a fresh line the other revision is simply the first crate.
    const fresh = await order(hotel.A);
    expect((await scanCrate(t, fresh.code, crates.A2[0]!.crateUrl)).status).toBe(200);
  });

  it('GAP: removing the last crate clears the pin, so a wrong design can be the new first', async () => {
    const o = await order(hotel.A);
    const right = crates.A.pop()!;
    expect((await scanCrate(t, o.code, right.crateUrl)).status).toBe(200);
    await http()
      .post(`/api/admin/orders/${o.code}/crates/${right.crateCode}/remove`)
      .send({ requestId: randomUUID(), reason: 'důkaz' })
      .expect(200);
    const emptied = await line(o.code);
    expect([emptied.allocatedCrates, emptied.labelTemplateVersionId]).toEqual([0, null]);
    expect((await scanCrate(t, o.code, crates.B.pop()!.crateUrl)).status).toBe(200);
    expect((await line(o.code)).labelTemplateVersionId).toBe(design.B);
  });

  it('HOLDS under a race: one line never mixes designs — but either design may win', async () => {
    const o = await order(hotel.A, 2);
    const [a, b] = await Promise.all([
      scanCrate(t, o.code, crates.A.pop()!.crateUrl),
      scanCrate(t, o.code, crates.B.pop()!.crateUrl),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.code).toBe('LINE_VERSION_MISMATCH');
    const pinned = (await line(o.code)).labelTemplateVersionId;
    expect([design.A, design.B]).toContain(pinned); // GAP: B can win for group A
  });

  it('GAP: a revoked approval stops neither the allocation nor the preparation for dispatch', async () => {
    const product = await t.prisma.product.findFirstOrThrow({
      where: { code: f.kit.productCode },
    });
    const approval = await t.prisma.productLabelApproval.findFirstOrThrow({
      where: { productId: product.id, labelTemplateVersionId: design.B, revokedAt: null },
    });
    await http()
      .post(
        `/api/admin/catalog/products/${f.kit.productCode}/label-approvals/${approval.id}/revoke`,
      )
      .send({ requestId: randomUUID(), reason: 'důkaz: zrušené schválení' })
      .expect(200);
    const o = await order(hotel.A);
    const r = await scanCrate(t, o.code, crates.B.pop()!.crateUrl);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // The check before dispatch does not look at the design or the customer either.
    await http()
      .post(`/api/admin/orders/${o.code}/complete-and-label`)
      .send({ requestId: randomUUID(), printerId: null })
      .expect(200);
    await http()
      .post(`/api/admin/orders/${o.code}/shipment/ready`)
      .send({ requestId: randomUUID(), labelsApplied: true })
      .expect(200);
  });

  const revoke = async (key: keyof typeof design) => {
    const product = await t.prisma.product.findFirstOrThrow({
      where: { code: f.kit.productCode },
    });
    const approval = await t.prisma.productLabelApproval.findFirstOrThrow({
      where: { productId: product.id, labelTemplateVersionId: design[key], revokedAt: null },
    });
    return http()
      .post(
        `/api/admin/catalog/products/${f.kit.productCode}/label-approvals/${approval.id}/revoke`,
      )
      .send({ requestId: randomUUID(), reason: 'důkaz: zrušené schválení' });
  };

  it('GAP: an older open order and an already prepared shipment pass a revocation to hand-over', async () => {
    // Prepared for dispatch (labels printed, ready for pickup) BEFORE the revocation…
    const shipped = await shipCrates(t, hotel.A, f.kit.productCode, [crates.C.pop()!]);
    // …and an older open order pinned to the same design.
    const open = await order(hotel.A);
    expect((await scanCrate(t, open.code, crates.C.pop()!.crateUrl)).status).toBe(200);
    expect((await revoke('C')).status).toBe(200);
    // Nothing re-checks: the open order completes, the prepared one is handed to the carrier.
    await http()
      .post(`/api/admin/orders/${open.code}/complete-and-label`)
      .send({ requestId: randomUUID(), printerId: null })
      .expect(200);
    await pickUp(t, shipped);
    const handed = await t.prisma.order.findFirstOrThrow({ where: { code: shipped.order } });
    expect(handed.status).toBe('HANDED_TO_CARRIER');
  });

  it('GAP: a revocation racing a first-crate scan is not synchronised with it', async () => {
    const o = await order(hotel.STD);
    const [scanned, revoked] = await Promise.all([
      scanCrate(t, o.code, crates.STD.pop()!.crateUrl),
      revoke('STD'),
    ]);
    // Both succeed in either order: the order lock does not cover the approval.
    expect([scanned.status, revoked.status]).toEqual([200, 200]);
    expect((await line(o.code)).labelTemplateVersionId).toBe(design.STD);
  });

  it('GAP: standard and private labels are indistinguishable, and no sample check is recorded', async () => {
    const cols = await t.prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'product_label_approvals'
      ORDER BY column_name`;
    const names = cols.map((c) => c.column_name);
    for (const word of ['kind', 'scope', 'standard', 'private', 'hotel_id', 'customer_id'])
      expect(names.some((n) => n.includes(word))).toBe(false);
    // No record of a visual sample check at labelling or packing exists anywhere in the core.
    const traces = await t.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'public' AND (column_name ILIKE '%sample%' OR column_name ILIKE '%visual%')
        -- the weighed liquid sample of the weights reference (W1) is not a label check
        AND NOT (table_name = 'item_reference_weights' AND column_name = 'sample_volume')`;
    expect(traces[0]!.n).toBe(0);
    const values = await t.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_enum
      WHERE enumlabel ILIKE '%SAMPLE%' OR enumlabel ILIKE '%VISUAL%'`;
    expect(values[0]!.n).toBe(0);
  });
});
