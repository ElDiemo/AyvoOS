import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PortalEsg } from '@ayvo/types';
import { Secret, TOTP } from 'otpauth';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { InvitationsService } from '../src/identity/invitations.service.js';
import { NativeTokensService } from '../src/identity/native-tokens.service.js';
import { PortalGrantsService } from '../src/portal-grants/portal-grants.service.js';
import { crateFactory, createHotel, pragueToday } from './support/order-fixtures.js';
import { invoicesCheck, operationsCheck } from './support/portal-check.js';
import { deliver, pickUp, RETURN_ENV, shipCrates } from './support/return-fixtures.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

const PORTAL_ORIGIN = 'https://portal.example.test';
const PASSWORD = 'Dlouhe portalove heslo AYVO 789';
const portalToken = randomBytes(32).toString('base64url');
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const unique = (p: string) => `${p}-${randomUUID().slice(0, 8)}@ayvo.test`;
const tokenOf = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;
const otp = (secret: string) =>
  new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
const client = () => ({
  ip: `198.18.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`,
  origin: PORTAL_ORIGIN,
  secFetchSite: 'same-origin',
});

/**
 * DRAFT for review: GET /api/internal/v1/portal/esg — the ESG report through the core's portal
 * contract (portal-web's service token + a real, MFA-activated portal session), real database,
 * FAKE carrier, synthetic data only. Exactly the named active grant of the session; another
 * grant, a missing session, a bad period or an unknown parameter is refused; nothing is written.
 */
describe.skipIf(!hasDatabase)('hotel portal: ESG route (draft)', () => {
  let t: TestApp;
  let su: TestApp;
  let adminId: string;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  const core = () => request(t.app.getHttpServer());
  const esg = (query: string, session?: string, token = portalToken) => {
    const r = core()
      .get(`/api/internal/v1/portal/esg?${query}`)
      .set('Authorization', `Bearer ${token}`);
    return session ? r.set('x-ayvo-portal-session', session) : r;
  };
  const post = (path: string) =>
    core().post(`/api/internal/v1/portal/${path}`).set('Authorization', `Bearer ${portalToken}`);

  async function account() {
    const user = await t.prisma.user.create({
      data: { email: unique('esg-portal'), displayName: 'Portal ESG', audience: 'PORTAL' },
    });
    await t.app
      .get(InvitationsService)
      .send(null, user.id, randomUUID(), 'synthetic portal invitation', 'PORTAL');
    const tokens = t.app.get(NativeTokensService);
    await tokens.deliverPending();
    const mail = tokens.deliveriesForTest().findLast((m) => m.to === user.email)!;
    const step = await post('auth/activate').send({
      token: tokenOf(mail.url),
      password: PASSWORD,
      client: client(),
    });
    expect(step.status, JSON.stringify(step.body)).toBe(200);
    const done = await post('auth/mfa').send({
      challenge: step.body.challenge,
      code: otp(step.body.setupKey),
      client: client(),
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return { user, session: done.body.session as string };
  }

  beforeAll(async () => {
    t = await createTestApp(
      {
        AUTH_PROVIDER: 'local',
        AUTH_MAIL_DRIVER: 'memory',
        PORTAL_PUBLIC_ORIGIN: PORTAL_ORIGIN,
        PORTAL_SERVICE_TOKEN_SHA256: sha(portalToken),
        PORTAL_DB_ACQUIRE_TIMEOUT_MS: '1500',
        PORTAL_DB_STATEMENT_TIMEOUT_MS: '5000',
      },
      {},
      { auth: 'real', redis: 'real' },
    );
    su = await createTestApp(RETURN_ENV);
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    adminId = (
      await t.prisma.user.create({ data: { email: unique('esg-admin'), displayName: 'Admin' } })
    ).id;
    factory = await crateFactory(su, { capacity: 2 });
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await t?.close();
    await su?.close();
  });

  it('one named grant × one period; INVOICES-only hotels absent; others refused; read only', async () => {
    const [ops, inv, foreign] = [
      await createHotel(su, { name: 'ESG route – provoz (syntetický)' }),
      await createHotel(su, { name: 'ESG route – jen faktury (syntetický)' }),
      await createHotel(su, { name: 'ESG route – cizí (syntetický)' }),
    ];
    const [a, b] = [await account(), await account()];
    const opsCheck = operationsCheck([ops.id]);
    const mixed = {
      ...opsCheck,
      hotels: [...opsCheck.hotels, ...invoicesCheck([inv.id]).hotels].sort((x, y) =>
        x.id.localeCompare(y.id),
      ),
    };
    const grants = t.app.get(PortalGrantsService);
    const gA = await grants.issue(adminId, {
      requestId: randomUUID(),
      userId: a.user.id,
      payerCustomerId: randomUUID(),
      hotelIds: [ops.id, inv.id],
      reason: 'synthetic portal grant',
      financeCheck: mixed,
    });
    const gB = await grants.issue(adminId, {
      requestId: randomUUID(),
      userId: b.user.id,
      payerCustomerId: randomUUID(),
      hotelIds: [foreign.id],
      reason: 'synthetic portal grant',
      financeCheck: operationsCheck([foreign.id]),
    });
    // Delivered after the grants: inside their access windows.
    for (const h of [ops, inv, foreign]) {
      const o = await shipCrates(su, h.code, factory.kit.productCode, [await factory.make()]);
      await pickUp(su, o);
      await deliver(su, o);
    }
    const month = pragueToday().slice(0, 7);
    const q = (grantId: string, from = month, to = month) =>
      `grantId=${grantId}&from=${from}&to=${to}`;

    const auditBefore = await t.prisma.auditEvent.count();
    const res = await esg(q(gA.id), a.session);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = res.body as PortalEsg;
    expect(r.hotels.map((h) => [h.hotelId, h.status])).toEqual([[ops.id, 'INCLUDED']]);
    expect(JSON.stringify(r)).not.toContain(inv.name);
    expect(r.total.hotels).toEqual({ included: 1, notOperational: 0 });
    expect(r.total.figures!.delivered).toEqual({ crates: 1, occurrences: 2 });
    expect(r.total.figures!.deliveredLiquid.litres).toBe('0.66');
    expect(r.unavailable.map((u) => u.metric)).toContain('co2e');
    expect(JSON.stringify(r)).not.toMatch(/"co2e"\s*:\s*\d/);
    // A GET writes nothing (no audit, no event).
    expect(await t.prisma.auditEvent.count()).toBe(auditBefore);

    // Another user's grant is "not found", exactly like a missing one — never combined.
    for (const id of [gB.id, randomUUID()]) {
      const other = await esg(q(id), a.session);
      expect(other.status).toBe(404);
      expect(other.body.code).toBe('GRANT_NOT_FOUND');
    }
    // No session, a wrong service token.
    expect((await esg(q(gA.id))).status).toBe(401);
    expect((await esg(q(gA.id), a.session, 'wrong-token')).status).toBe(401);
    // A bad period: from after to, more than 12 months, malformed; unknown parameters.
    for (const query of [q(gA.id, '2026-12', '2026-11'), q(gA.id, '2025-01', '2026-01')]) {
      const bad = await esg(query, a.session);
      expect(bad.status, query).toBe(400);
      expect(bad.body.code).toBe('ESG_PERIOD_INVALID');
    }
    for (const query of [
      q(gA.id, '2026-13', '2026-12'),
      `grantId=nope&from=${month}&to=${month}`,
      `${q(gA.id)}&hotelId=${foreign.id}`,
    ])
      expect((await esg(query, a.session)).status, query).toBe(400);
  });
});
