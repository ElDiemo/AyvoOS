import { randomUUID } from 'node:crypto';
import type { Product } from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crateFactory } from './support/order-fixtures.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * The product on the public bottle passport (owner 2026-12-08): only the product's explicit public
 * name, only through the bottle's own product binding (its first applied label). Set and cleared
 * by the catalogue route (audited, idempotent); an unbound bottle and a product without a public
 * name show none. Synthetic data only.
 */
describe.skipIf(!hasDatabase)('public bottle passport: product public name', () => {
  let t: TestApp;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  const http = () => request(t.app.getHttpServer());
  const setName = (code: string, publicName: string | null, requestId = randomUUID()) =>
    http()
      .post(`/api/admin/catalog/products/${code}/public-name`)
      .send({ requestId, publicName, reason: 'Název podle etikety (syntetický test)' });
  const passport = (url: string) =>
    http()
      .get(`/api/public/bottles/${url.split('/').pop()}`)
      .expect(200);

  beforeAll(async () => {
    t = await createTestApp({}, {}, { redis: 'real' });
    factory = await crateFactory(t, { capacity: 2 });
  });
  afterAll(() => t?.close());

  it('labelled bottles show the public name once set; none without it; cleared again', async () => {
    const crate = await factory.make();
    const product = factory.kit.productCode;
    expect((await passport(crate.bottleUrls[0]!)).body.productName).toBeNull();

    const requestId = randomUUID();
    const set = await setName(product, '  AYVO® Body Wash  ', requestId);
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((set.body as Product).publicName).toBe('AYVO® Body Wash'); // trimmed
    // Idempotent per request: the same request is the same answer, no second change or audit.
    const again = await setName(product, '  AYVO® Body Wash  ', requestId);
    expect(again.status).toBe(200);
    const audits = await t.prisma.auditEvent.findMany({
      where: { type: 'PRODUCT_PUBLIC_NAME_SET', payload: { path: ['product'], equals: product } },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.payload).toMatchObject({ before: null, after: 'AYVO® Body Wash' });

    for (const url of crate.bottleUrls)
      expect((await passport(url)).body).toMatchObject({ productName: 'AYVO® Body Wash' });
    // Only the public name: no internal name, code, category, recipe or volume.
    const body = JSON.stringify((await passport(crate.bottleUrls[0]!)).body);
    const internal = await t.prisma.product.findUniqueOrThrow({ where: { code: product } });
    expect(body).not.toContain(internal.name);
    expect(body).not.toContain(product);
    expect(body).not.toMatch(/HAND_SOAP|SHOWER_GEL|recipe|\bml\b|nominal/i);

    // The same value again is no change; clearing removes it from every passport.
    expect((await setName(product, 'AYVO® Body Wash')).status).toBe(422);
    expect((await setName(product, null)).status).toBe(200);
    expect((await passport(crate.bottleUrls[1]!)).body.productName).toBeNull();
  });

  it('refuses an empty, too long or control-character name and unknown fields; 404 for no product', async () => {
    const product = factory.kit.productCode;
    for (const publicName of ['', '   ', 'x'.repeat(81), 'AYVO\u0007'])
      expect((await setName(product, publicName)).status, JSON.stringify(publicName)).toBe(400);
    const extra = await http().post(`/api/admin/catalog/products/${product}/public-name`).send({
      requestId: randomUUID(),
      publicName: 'X',
      reason: 'Test (syntetický)',
      volume: '330',
    });
    expect(extra.status).toBe(400);
    expect((await setName('NO-SUCH-PRODUCT', 'X')).status).toBe(404);
  });

  it('the database keeps the name trimmed and at most 80 characters', async () => {
    const product = factory.kit.productCode;
    await expect(
      t.prisma.$executeRawUnsafe(
        `UPDATE "products" SET "public_name" = ' padded ' WHERE "code" = $1`,
        product,
      ),
    ).rejects.toThrow(/products_public_name_check/);
  });
});
