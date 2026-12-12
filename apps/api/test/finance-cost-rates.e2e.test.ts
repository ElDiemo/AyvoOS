import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  costRatesOverviewSchema,
  financeCostSubjectsSchema,
  type AdminUserDetail,
  type CostRatesOverview,
  type CostRateVersion,
} from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/finance-prisma/client.js';
import { pragueDay, rateOn } from '../src/finance/cost-rates.service.js';
import {
  createFinanceTestApp,
  financeOwnerDatabaseUrl,
  type FinanceTestApp,
} from './support/finance-app.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import { createTestApp, hasDatabase, type TestApp } from './support/test-app.js';

/**
 * Finance → Nastavení → Nákladové sazby (ADR 0050): Finance owns AYVO's cost rates; the core names
 * the catalogue subjects. A new active product is listed as MISSING ("Chybí cena"), never 0; rates
 * are append-only versions with the day they apply from; a later version never changes an answer
 * given before it (a closed month stays reproducible); ADMIN only, checked by Finance and by the
 * core contract alike. Synthetic data only.
 */
const R = '/api/admin/finance/cost-rates';
const shiftDay = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

describe.skipIf(!hasDatabase)('Finance cost rates', () => {
  let f: FinanceTestApp;
  let product: { code: string; name: string };
  let pieceComponent = '';
  let liquidComponent = '';
  const today = pragueDay();
  const core = () => request(f.core.app.getHttpServer());
  const overview = async (): Promise<CostRatesOverview> => {
    const res = await f.get(R);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return costRatesOverviewSchema.parse(res.body);
  };
  const row = (o: CostRatesOverview, kind: string, key: string) =>
    o.rows.find((r) => r.kind === kind && r.subjectKey === key);
  const record = (body: Record<string, unknown>) =>
    f.post(R).send({
      requestId: randomUUID(),
      reason: 'nabídka dodavatele (fiktivní)',
      effectiveFrom: today,
      expectedRevision: null,
      ...body,
    });

  beforeAll(async () => {
    f = await createFinanceTestApp();
    const sfx = randomUUID().slice(0, 6).toUpperCase();
    const made = await core()
      .post('/api/admin/catalog/products')
      .send({
        requestId: randomUUID(),
        code: `P-CR-${sfx}`,
        name: `Sprchový gel ${sfx} (fiktivní)`,
        categoryCode: 'SHOWER_GEL',
        nominalQuantity: '330',
        nominalUnitCode: 'ml',
        reason: 'test nákladových sazeb',
      });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    product = made.body as { code: string; name: string };
    const component = async (kind: string, unitCode: string, code: string) => {
      const res = await core()
        .post('/api/admin/catalog/components')
        .send({
          requestId: randomUUID(),
          reason: 'test nákladových sazeb',
          packageCapacity: null,
          kind,
          code,
          name: `${kind} ${sfx} (fiktivní)`,
          unitCode,
          lotTracked: kind === 'BULK_LIQUID',
          categoryCode: 'SHOWER_GEL',
        });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return code;
    };
    pieceComponent = await component('PUMP', 'pcs', `PMP-CR-${sfx}`);
    liquidComponent = await component('BULK_LIQUID', 'ml', `LIQ-CR-${sfx}`);
  });
  afterAll(async () => {
    await f?.close();
  });

  it('a new active product is listed as "Chybí cena" (MISSING), never 0; processing and overhead too until priced', async () => {
    const o = await overview();
    expect(o.day).toBe(today);
    const fill = row(o, 'FILL_LITRE', product.code)!;
    expect(fill).toMatchObject({ status: 'MISSING', unit: 'LITRE', current: null, history: [] });
    expect(fill.subjectName).toBe(product.name);
    for (const step of ['FILLING', 'WASHING', 'LABELLING'])
      expect(row(o, 'PROCESSING_PIECE', step)?.unit).toBe('PIECE');
    expect(o.missing).toBe(o.rows.filter((r) => r.status === 'MISSING').length);
  });

  it('a bulk liquid in ml is never a per-piece rate: only the fill per litre of its product prices it', async () => {
    const o = await overview();
    expect(row(o, 'COMPONENT_PIECE', pieceComponent)).toMatchObject({
      status: 'MISSING',
      unit: 'PIECE',
    });
    expect(row(o, 'COMPONENT_PIECE', liquidComponent)).toBeUndefined();
    expect(o.rows.filter((r) => r.subjectKey === liquidComponent)).toEqual([]);
    const refused = await record({
      kind: 'COMPONENT_PIECE',
      subjectKey: liquidComponent,
      amount: '0.01',
    });
    expect([refused.status, refused.body.code]).toEqual([422, 'COST_SUBJECT_UNKNOWN']);
  });

  it('a rate: exact decimals in CZK, priced from its day; a later day is "upcoming" and changes nothing today', async () => {
    const before = (await overview()).missing;
    const res = await record({ kind: 'FILL_LITRE', subjectKey: product.code, amount: '12.3456' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const v = res.body as CostRateVersion;
    expect(v).toMatchObject({ amount: '12.3456', currency: 'CZK', effectiveFrom: today });
    let o = await overview();
    expect(row(o, 'FILL_LITRE', product.code)).toMatchObject({ status: 'PRICED' });
    expect(row(o, 'FILL_LITRE', product.code)!.current!.amount).toBe('12.3456');
    expect(o.missing).toBe(before - 1);

    const later = shiftDay(today, 10);
    const next = await record({
      kind: 'FILL_LITRE',
      subjectKey: product.code,
      amount: '13',
      effectiveFrom: later,
    });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    o = await overview();
    const r = row(o, 'FILL_LITRE', product.code)!;
    expect(r.current!.amount).toBe('12.3456'); // a future rate never rewrites today
    expect(r.upcoming).toMatchObject({ amount: '13', effectiveFrom: later });
    expect(r.history).toHaveLength(2);
  });

  it('overhead: named items (rent, accountant) with their own versions, summed once for AYVO; reproducible', async () => {
    const empty = await overview();
    expect(empty.overhead).toEqual({ amount: '0', items: 0 });
    const rent = await record({
      kind: 'OVERHEAD_MONTH',
      subjectKey: 'OH-NAJEM',
      subjectName: 'Nájem',
      amount: '60000',
    });
    expect(rent.status, JSON.stringify(rent.body)).toBe(201);
    const accountant = await record({
      kind: 'OVERHEAD_MONTH',
      subjectKey: 'OH-UCETNI',
      subjectName: 'Účetní',
      amount: '15000.50',
    });
    expect(accountant.status, JSON.stringify(accountant.body)).toBe(201);
    let o = await overview();
    expect(o.overhead).toEqual({ amount: '75000.5', items: 2 });
    expect(row(o, 'OVERHEAD_MONTH', 'OH-NAJEM')).toMatchObject({
      subjectName: 'Nájem',
      unit: 'MONTH',
      status: 'PRICED',
    });
    // A rent change from a later day: today's sum unchanged; the item keeps one row.
    const later = await record({
      kind: 'OVERHEAD_MONTH',
      subjectKey: 'OH-NAJEM',
      subjectName: 'Nájem',
      amount: '65000',
      effectiveFrom: shiftDay(today, 20),
    });
    expect(later.status, JSON.stringify(later.body)).toBe(201);
    o = await overview();
    expect(o.overhead.amount).toBe('75000.5');
    expect(o.rows.filter((r) => r.subjectKey === 'OH-NAJEM')).toHaveLength(1);
    // Refused: a key outside OH-…, an item without a name, a name on a catalogue subject.
    for (const body of [
      { kind: 'OVERHEAD_MONTH', subjectKey: 'AYVO', subjectName: 'Režie', amount: '1' },
      { kind: 'OVERHEAD_MONTH', subjectKey: 'OH-X', amount: '1' },
      { kind: 'FILL_LITRE', subjectKey: product.code, subjectName: 'jiný název', amount: '1' },
    ]) {
      const r = await record(body);
      expect([r.status, r.body.code], JSON.stringify(body)).toEqual([422, 'COST_SUBJECT_UNKNOWN']);
    }
  });

  it('a lost answer: retrying the same request after the product was archived returns the stored version; a new write is refused', async () => {
    const sfx = randomUUID().slice(0, 6).toUpperCase();
    const made = await core()
      .post('/api/admin/catalog/products')
      .send({
        requestId: randomUUID(),
        code: `P-CR-R-${sfx}`,
        name: `Mýdlo ${sfx} (fiktivní)`,
        categoryCode: 'HAND_SOAP',
        nominalQuantity: '330',
        nominalUnitCode: 'ml',
        reason: 'test opakování',
      });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const code = (made.body as { code: string }).code;
    const body = {
      requestId: randomUUID(),
      kind: 'FILL_LITRE',
      subjectKey: code,
      subjectName: null,
      amount: '9.5',
      effectiveFrom: today,
      reason: 'nabídka (fiktivní)',
      expectedRevision: null,
    };
    const first = await f.post(R).send(body); // its answer "lost" by the client
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const archived = await core()
      .post(`/api/admin/catalog/products/${code}/archive`)
      .send({ requestId: randomUUID(), reason: 'konec produktu (fiktivní)' });
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    const retry = await f.post(R).send(body);
    expect(retry.status, JSON.stringify(retry.body)).toBe(201);
    expect((retry.body as CostRateVersion).id).toBe((first.body as CostRateVersion).id);
    // The same request id with another payload: still a conflict, never a second version.
    const other = await f.post(R).send({ ...body, amount: '9.6' });
    expect([other.status, other.body.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    // A new write for the archived product: refused; the row is kept for the record.
    const fresh = await record({ kind: 'FILL_LITRE', subjectKey: code, amount: '10' });
    expect([fresh.status, fresh.body.code]).toEqual([422, 'COST_SUBJECT_UNKNOWN']);
    expect(row(await overview(), 'FILL_LITRE', code)).toMatchObject({ status: 'INACTIVE' });
  });

  it('an earlier day is reproducible: a correction recorded later never changes an answer given before it', async () => {
    const day = shiftDay(today, -40);
    const first = await record({
      kind: 'PROCESSING_PIECE',
      subjectKey: 'WASHING',
      amount: '1.50',
      effectiveFrom: day,
    });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const closedAt = new Date(); // "the closing" of that earlier period
    await new Promise((r) => setTimeout(r, 20));
    const correction = await record({
      kind: 'PROCESSING_PIECE',
      subjectKey: 'WASHING',
      amount: '1.80',
      effectiveFrom: day,
      expectedRevision: (first.body as CostRateVersion).revision,
      reason: 'oprava sazby (fiktivní)',
    });
    expect(correction.status, JSON.stringify(correction.body)).toBe(201);
    const versions = await f.prisma.costRateVersion.findMany({
      where: { kind: 'PROCESSING_PIECE', subjectKey: 'WASHING' },
    });
    expect(rateOn(versions, day, closedAt)!.amount.toFixed()).toBe('1.5'); // as at the closing
    expect(rateOn(versions, day)!.amount.toFixed()).toBe('1.8'); // known now
    expect(rateOn(versions, shiftDay(day, -1))).toBeNull(); // before the first day: no rate
  });

  it('refuses an unknown subject, a wrong overhead, bad amounts and a stale revision; a replay returns the same version', async () => {
    const unknown = await record({ kind: 'FILL_LITRE', subjectKey: 'P-NOPE', amount: '1' });
    expect([unknown.status, unknown.body.code]).toEqual([422, 'COST_SUBJECT_UNKNOWN']);
    for (const amount of ['-1', '1.23456', '1,5', 'abc'])
      expect(
        (await record({ kind: 'PROCESSING_PIECE', subjectKey: 'FILLING', amount })).status,
      ).toBe(400);
    const ok = await record({ kind: 'PROCESSING_PIECE', subjectKey: 'FILLING', amount: '0.90' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const stale = await record({
      kind: 'PROCESSING_PIECE',
      subjectKey: 'FILLING',
      amount: '0.95',
      expectedRevision: null, // the user did not see the version just saved
    });
    expect([stale.status, stale.body.code]).toEqual([409, 'CONCURRENT_CHANGE']);
    const requestId = randomUUID();
    const body = {
      requestId,
      kind: 'PROCESSING_PIECE',
      subjectKey: 'LABELLING',
      subjectName: null,
      amount: '0.40',
      effectiveFrom: today,
      reason: 'nabídka (fiktivní)',
      expectedRevision: null,
    };
    const a = await f.post(R).send(body);
    const b = await f.post(R).send(body);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(b.status).toBe(201);
    expect((b.body as CostRateVersion).id).toBe((a.body as CostRateVersion).id);
  });

  it('the database keeps the history: no UPDATE, DELETE or TRUNCATE, even for the owner role', async () => {
    const owner = new PrismaClient({
      adapter: new PrismaPg({ connectionString: financeOwnerDatabaseUrl! }),
    });
    try {
      await expect(
        owner.$executeRawUnsafe(`UPDATE finance.cost_rate_versions SET amount = 0`),
      ).rejects.toThrow();
      await expect(
        owner.$executeRawUnsafe(`DELETE FROM finance.cost_rate_versions`),
      ).rejects.toThrow();
      await expect(
        owner.$executeRawUnsafe(`TRUNCATE finance.cost_rate_versions`),
      ).rejects.toThrow();
      await expect(
        owner.$executeRawUnsafe(
          `INSERT INTO finance.cost_rate_versions (revision, kind, subject_key, subject_name, amount, effective_from, reason, recorded_by, recorded_by_name, request_id)
           VALUES (999999, 'OVERHEAD_MONTH', 'HOTEL', 'x', 1, '2026-12-01', 'x', gen_random_uuid(), 'x', gen_random_uuid())`,
        ),
      ).rejects.toThrow(); // an overhead item's key is OH-…
    } finally {
      await owner.$disconnect();
    }
  });
});

describe.skipIf(!hasDatabase)(
  'Finance cost rates: ADMIN only, on Finance and on the core contract',
  () => {
    it('a non-ADMIN user is refused by Finance (read and write); a custom role can never hold the permission', async () => {
      const real = await createFinanceTestApp({ core: { auth: 'real' } });
      try {
        const roleCode = `FCR_${randomUUID().slice(0, 8).toUpperCase()}`;
        await real.core.prisma.role.create({
          data: { code: roleCode, name: 'Jen čtení Financí (test)', description: 'test' },
        });
        await real.core.prisma.rolePermission.create({
          data: { roleCode, permissionCode: 'finance:billing_read' },
        });
        // ADMIN only: the database refuses the permission on a custom role.
        await expect(
          real.core.prisma.rolePermission.create({
            data: { roleCode, permissionCode: 'finance:cost_rates_read' },
          }),
        ).rejects.toThrow();
        const user = await prepareInvitedUser(real.core, {
          email: `cost-rates-${randomUUID()}@ayvo.test`,
          displayName: 'Jen čtení Financí',
        });
        await real.core.prisma.userRole.create({
          data: { userId: user.id, roleCode, grantReason: 'test: no cost rates' },
        });
        const cookie = await sessionCookie(real.core, user.email);
        await real.get(R, cookie).expect(403);
        await real
          .post(R, cookie)
          .send({
            requestId: randomUUID(),
            kind: 'PROCESSING_PIECE',
            subjectKey: 'FILLING',
            amount: '1',
            effectiveFrom: pragueDay(),
            reason: 'x',
            expectedRevision: null,
          })
          .expect(403);
      } finally {
        await real.close();
      }
    });

    it('the core contract names the subjects only to finance:cost_rates_read (ADMIN), never a price', async () => {
      const token = randomBytes(32).toString('base64url');
      const t: TestApp = await createTestApp(
        { FINANCE_SERVICE_TOKEN_SHA256: createHash('sha256').update(token).digest('hex') },
        {},
        { auth: 'real' },
      );
      let adminId = '';
      try {
        const a = await prepareInvitedUser(t, {
          email: `cost-subjects-admin-${randomUUID().slice(0, 8)}@ayvo.test`,
          displayName: 'Admin',
        });
        adminId = a.id;
        await t.prisma.userRole.create({
          data: { userId: a.id, roleCode: 'ADMIN', grantReason: 'cost subjects test' },
        });
        const admin = await sessionCookie(t, a.email);
        const session = (cookie: string) => cookie.replace(/^ayvo_session=/, '').split(';')[0]!;
        const http = () => request(t.app.getHttpServer());
        const contract = (cookie: string) =>
          http()
            .get('/api/internal/v1/finance/catalog/cost-subjects')
            .set('Authorization', `Bearer ${token}`)
            .set('x-ayvo-session', session(cookie));
        const ok = await contract(admin);
        expect(ok.status, JSON.stringify(ok.body)).toBe(200);
        const subjects = financeCostSubjectsSchema.parse(ok.body);
        expect(JSON.stringify(subjects)).not.toMatch(/price|amount|cost/i);
        // A salesperson (no Finance permission): refused.
        const email = `cost-subjects-sales-${randomUUID().slice(0, 8)}@ayvo.test`;
        const created = await http()
          .post('/api/admin/identity/users')
          .set('Cookie', admin)
          .send({
            email,
            displayName: 'Obchodník',
            roles: ['SALES'],
            siteIds: [],
            warehouseCodes: [],
            reason: 'cost subjects test',
          })
          .expect(201);
        expect((created.body as AdminUserDetail).id).toBeTruthy();
        expect((await contract(await sessionCookie(t, email))).status).toBe(403);
        // Without the service token: never reachable.
        expect(
          (
            await http()
              .get('/api/internal/v1/finance/catalog/cost-subjects')
              .set('x-ayvo-session', session(admin))
          ).status,
        ).not.toBe(200);
      } finally {
        if (adminId)
          await t.prisma.userRole.updateMany({
            where: { userId: adminId, roleCode: 'ADMIN', revokedAt: null },
            data: { revokedAt: new Date(), revokeReason: 'end of test' },
          });
        await t.close();
      }
    });
  },
);
