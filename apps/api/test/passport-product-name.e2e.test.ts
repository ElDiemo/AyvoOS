import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crateFactory } from './support/order-fixtures.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * The product on the public bottle passport (owner 2026-12-08): the catalogue name of the
 * product of the bottle's own binding (its first applied label) — a renamed product shows its new
 * name; a bottle without a label shows none. Only the name. Synthetic data only.
 */
describe.skipIf(!hasDatabase)('public bottle passport: product name', () => {
  let t: TestApp;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  const http = () => request(t.app.getHttpServer());
  const passport = (url: string) =>
    http()
      .get(`/api/public/bottles/${url.split('/').pop()}`)
      .expect(200);

  beforeAll(async () => {
    t = await createTestApp({}, {}, { redis: 'real' });
    factory = await crateFactory(t, { capacity: 2 });
  });
  afterAll(() => t?.close());

  it('labelled bottles show their product name, also after a rename; only the name', async () => {
    const crate = await factory.make();
    const code = factory.kit.productCode;
    const product = await t.prisma.product.findUniqueOrThrow({ where: { code } });
    for (const url of crate.bottleUrls)
      expect((await passport(url)).body).toMatchObject({ productName: product.name });

    const renamed = await http()
      .post(`/api/admin/catalog/products/${code}/rename`)
      .send({ requestId: randomUUID(), name: 'AYVO® Body Wash', reason: 'Název podle etikety' });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    const body = (await passport(crate.bottleUrls[0]!)).body as Record<string, unknown>;
    expect(body.productName).toBe('AYVO® Body Wash');
    expect(Object.keys(body).sort()).toEqual(['bottleCode', 'productName', 'reuseCycles']);
    const text = JSON.stringify(body);
    expect(text).not.toContain(code);
    expect(text).not.toMatch(/HAND_SOAP|SHOWER_GEL|recipe|nominal|lot/i);
  });
});
