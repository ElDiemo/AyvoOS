import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esgReport, esgWindows, ESG_MAX_CHAIN } from '../src/portal/esg-read-model.js';
import { pragueToday } from '../src/portal-grants/portal-fences.service.js';
import { createHotel } from './support/order-fixtures.js';
import { operationsCheck } from './support/portal-check.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * The ESG read model at scale (Codex audit 2026-12-09): a grant of many hotels with a long
 * replacement history, all made through the official Finance → core routes (synthetic data).
 * esgWindows must not walk the history hotel by hotel, one query per earlier grant: the chain is
 * read once (one bounded recursive query), so the number of queries does not grow with hotels ×
 * history, and a chain longer than ESG_MAX_CHAIN is cut conservatively (the window starts later,
 * never earlier — no history is released by the limit).
 */
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const HOTELS = 20;
const CHAIN = 40;

/** Counts every call of a Prisma model method or raw query made through this client. */
function counting<T extends object>(db: T): { db: T; calls: () => number } {
  let n = 0;
  const wrap = <O extends object>(obj: O): O =>
    new Proxy(obj, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if (typeof v === 'function')
          return (...args: unknown[]) => {
            if (typeof prop === 'string' && !prop.startsWith('$on')) n++;
            return (v as (...a: unknown[]) => unknown).apply(target, args);
          };
        if (v && typeof v === 'object' && typeof prop === 'string' && !prop.startsWith('_'))
          return wrap(v as object);
        return v;
      },
    });
  return { db: wrap(db), calls: () => n };
}

describe.skipIf(!hasDatabase)('portal ESG read model at scale', () => {
  let t: TestApp;
  let fa: TestApp;
  let admin: string;
  let adminId: string;
  const financeToken = randomBytes(32).toString('base64url');
  const finance = (path: string) =>
    request(fa.app.getHttpServer())
      .post(`/api/internal/v1/finance/${path}`)
      .set('Authorization', `Bearer ${financeToken}`)
      .set('x-ayvo-session', admin.replace(/^ayvo_session=/, ''));

  beforeAll(async () => {
    t = await createTestApp({ FINANCE_SERVICE_TOKEN_SHA256: sha(financeToken) });
    fa = await createTestApp(
      { FINANCE_SERVICE_TOKEN_SHA256: sha(financeToken) },
      {},
      { auth: 'real' },
    );
    const a = await prepareInvitedUser(fa, {
      email: `esg-scale-admin-${randomUUID().slice(0, 8)}@ayvo.test`,
      displayName: 'Admin',
    });
    adminId = a.id;
    await fa.prisma.userRole.create({
      data: { userId: a.id, roleCode: 'ADMIN', grantReason: 'ESG scale test' },
    });
    admin = await sessionCookie(fa, a.email);
  });
  afterAll(async () => {
    if (adminId)
      await t.prisma.userRole.updateMany({
        where: { userId: adminId, roleCode: 'ADMIN', revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'end of test' },
      });
    await t?.close();
    await fa?.close();
  });

  it(`${HOTELS} hotels × ${CHAIN} grants of one payer: bounded queries, the whole chain's window`, async () => {
    const hotels = [];
    for (let i = 0; i < HOTELS; i++)
      hotels.push(await createHotel(t, { name: `ESG škála ${i + 1} (syntetický)` }));
    const ids = hotels.map((h) => h.id);
    const user = await t.prisma.user.create({
      data: {
        email: `esg-scale-${randomUUID().slice(0, 8)}@ayvo.test`,
        displayName: 'Portal scale',
        audience: 'PORTAL',
      },
    });
    const payer = randomUUID();
    const first = await finance('portal-grants').send({
      requestId: randomUUID(),
      userId: user.id,
      payerCustomerId: payer,
      hotelIds: ids,
      reason: 'synthetic portal grant',
      financeCheck: operationsCheck(ids, { revision: 1 }),
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    let grantId = (first.body as { id: string }).id;
    const firstGrantedAt = (
      await t.prisma.portalGrant.findUniqueOrThrow({ where: { id: grantId } })
    ).grantedAt;
    for (let r = 2; r <= CHAIN; r++) {
      const next = await finance(`portal-grants/${grantId}/replace`).send({
        requestId: randomUUID(),
        payerCustomerId: payer,
        hotelIds: ids,
        reason: `Nové ověření ${r} (syntetické)`,
        financeCheck: operationsCheck(ids, { revision: r }),
      });
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      grantId = (next.body as { id: string }).id;
    }

    const { db, calls } = counting(t.prisma);
    const started = performance.now();
    const windows = (await esgWindows(db, user.id, grantId))!;
    const windowsMs = performance.now() - started;
    const queries = calls();
    expect(windows).toHaveLength(HOTELS);
    // Every hotel was held with OPERATIONS by the whole chain: its window starts at the first grant.
    for (const w of windows)
      expect(w.window!.from.toISOString()).toBe(firstGrantedAt.toISOString());
    // Bounded: the grant, its fences, the chain (one query) — not hotels × history.
    expect(queries).toBeLessThanOrEqual(5);

    const month = pragueToday().slice(0, 7);
    const reportStarted = performance.now();
    const report = (await esgReport(t.prisma, user.id, { grantId, from: month, to: month }))!;
    const reportMs = performance.now() - reportStarted;
    expect(report.hotels).toHaveLength(HOTELS);
    expect(ESG_MAX_CHAIN).toBeGreaterThanOrEqual(CHAIN);
    (await import('node:fs')).writeFileSync(
      process.env.ESG_SCALE_OUT ?? '/dev/null',
      `ESG scale: ${HOTELS} hotels × ${CHAIN} grants — esgWindows ${queries} queries, ${windowsMs.toFixed(0)} ms; esgReport ${reportMs.toFixed(0)} ms`,
    );
  });
});
