import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type {
  EconomicSettingsOverview,
  EconomicSettingVersion,
  OfferQuote,
  OfferQuoteInput,
} from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { setupFinanceDatabase } from '../src/finance/db-setup.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  createFinanceTestApp,
  financeDatabaseUrl,
  type FinanceTestApp,
} from './support/finance-app.js';
import { prepareInvitedUser, sessionCookie } from './support/sign-in.js';
import request from 'supertest';
import { adminDatabaseUrl, hasDatabase, withPrivileged } from './support/test-app.js';

/**
 * Finance → Nastavení → Ekonomika (ADR 0052 rev. 3, P0b) end to end, in a Finance database of its
 * own (created, set up and migrated here, dropped at the end): settings and a programme recorded by
 * the official routes, an offer from zero WITHOUT an import (only the hotels, the price and the
 * programme code), cost and target pricing, a change of the holders and of one recipe's fill price,
 * an older and a later day, a missing value, the estimated mode, a typed override for one preview,
 * permissions and two concurrent writes. Fictional values only; the shared Finance schema of the
 * run (and DEV) is never written — other files expect no settings.
 */
const apiRoot = resolve(import.meta.dirname, '..');
const S = '/api/admin/finance/economic-settings';
const Q = '/api/admin/finance/offer-quote/preview';
const withDb = (url: string, db: string) =>
  Object.assign(new URL(url), { pathname: `/${db}` }).toString();
const withRole = (url: string, role: string, password: string) =>
  Object.assign(new URL(url), { username: role, password }).toString();
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

type Status = 'CONFIRMED' | 'ESTIMATED' | 'MEASURED';
/** Fictional values of every setting the calculation needs (method A labour, EUR). */
const VALUES: Record<string, string> = {
  bottleMl: '330',
  residualPercent: '10',
  fillLossPercent: '2',
  crateCapacity: '24',
  crateRoundsInCirculation: '2',
  setsInCirculation: '2',
  labourPerExchangeCzk: '15',
  washingTechPerExchangeCzk: '5',
  damagePerExchangeCzk: '2',
  otherOpsPerRoomMonthCzk: '10',
  inboundFreightPerRoomMonthCzk: '12.5',
  hotelFixedMonthCzk: '5000',
  bottleCzk: '20',
  pumpCzk: '9',
  labelCzk: '2',
  crateCzk: '250',
  holderCzk: '500',
  holdersPerRoom: '1',
  brandingPerHotelCzk: '0',
  installationPerRoomCzk: '0',
  paybackMonths: '24',
  targetMarginPercent: '30',
  commercialReservePercent: '0',
  commissionPercent: '0',
  priceStep: '0.10',
  fxCzkPerEur: '24.5',
};
const recipe = (ref: string, amount: string) => ({
  ref,
  label: `Fiktivní receptura ${ref}`,
  catalogProductCode: null,
  price: { amount, currency: 'EUR', perLitres: '5', source: 'fiktivní ceník', status: 'CONFIRMED' },
});
const norms = (key: string, recipeRef: string, plan: string) => ({
  key,
  label: `Pozice ${key}`,
  recipeRef,
  normsMl: { LOW: plan, MID: plan, PLAN: plan, HIGH: plan },
  normsSource: 'fiktivní norma',
  normsStatus: 'CONFIRMED',
});
const PROGRAM = (r1: string) => ({
  code: 'FIKT',
  label: 'Fiktivní program',
  recipes: [recipe('R1', r1), recipe('R2', '40')],
  // Two positions filled from R1: one price, both repriced by one change.
  products: [norms('SOAP', 'R1', '8'), norms('SHOWER', 'R1', '10'), norms('SHAMPOO', 'R2', '8')],
});
const T = (value: string) => ({ value, source: 'fiktivní doprava', status: 'CONFIRMED' as const });
/** An offer from zero: hotels, the price and the programme code — nothing else. */
const offer = (pricing: Partial<OfferQuoteInput['pricing']> = {}, extra: object = {}) => ({
  currency: 'EUR',
  pricing: { mode: 'MANUAL', manualPricePerRoomMonth: '25.00', ...pricing },
  programCode: 'FIKT',
  hotels: [100, 60].map((rooms, i) => ({
    name: `Fiktivní hotel ${i + 1}`,
    countryCode: 'SE',
    count: 1,
    rooms,
    occupancyPercent: '70',
    guestsPerOccupiedRoom: '1.5',
    operatingDays: 365,
    deliveriesPerMonth: 1,
    returnsPerMonth: 1,
    transportOutboundEstimate: T('4000'),
    transportReturnEstimate: T('2000'),
  })),
  ...extra,
});

describe.skipIf(!hasDatabase)('Nastavení ekonomiky → Kalkulace nabídky (ADR 0052 P0b)', () => {
  const suffix = randomBytes(5).toString('hex');
  const dbName = `ayvo_finecon_${suffix}`;
  const roles = {
    ownerRole: `ayvo_finecon_${suffix}_owner`,
    ownerPassword: randomBytes(24).toString('hex'),
    runtimeRole: `ayvo_finecon_${suffix}`,
    runtimePassword: randomBytes(24).toString('hex'),
    runtimeConnections: 20,
  };
  let server: PrismaClient;
  let isoUrl = '';
  let f: FinanceTestApp;
  const today = pragueDay();

  const overview = async () => (await f.get(S).expect(200)).body as EconomicSettingsOverview;
  const row = async (key: string) => (await overview()).rows.find((r) => r.key === key)!;
  const quote = async (body: object) => (await f.post(Q).send(body).expect(200)).body as OfferQuote;
  const set = async (
    key: string,
    value: string,
    o: { status?: Status; day?: string; expected?: number | null } = {},
  ) =>
    (
      await f
        .post(`${S}/versions`)
        .send({
          requestId: randomUUID(),
          key,
          value,
          costRateSubject: null,
          status: o.status ?? 'CONFIRMED',
          effectiveFrom: o.day ?? today,
          source: 'fiktivní hodnota testu',
          note: null,
          expectedRevision: o.expected ?? null,
        })
        .expect(201)
    ).body as EconomicSettingVersion;
  const newestRevision = async (key: string, day = today) =>
    (await row(key)).history
      .filter((h) => h.effectiveFrom === day)
      .reduce<number | null>((m, h) => Math.max(m ?? 0, h.revision), null);
  const param = (q: OfferQuote, key: string) => q.params.find((p) => p.key === key)!;
  const line = (q: OfferQuote, key: string) =>
    q.hotels[0]!.lines.find((l) => l.key === key)?.amount ?? null;

  beforeAll(async () => {
    server = new PrismaClient({
      adapter: new PrismaPg({ connectionString: withDb(adminDatabaseUrl!, 'postgres') }),
    });
    await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    isoUrl = withDb(adminDatabaseUrl!, dbName);
    const iso = new PrismaClient({ adapter: new PrismaPg({ connectionString: isoUrl }) });
    try {
      await setupFinanceDatabase(iso, roles);
    } finally {
      await iso.$disconnect();
    }
    execFileSync(
      resolve(apiRoot, 'node_modules/.bin/prisma'),
      ['migrate', 'deploy', '--config', 'prisma-finance.config.ts'],
      {
        cwd: apiRoot,
        env: {
          ...process.env,
          FINANCE_MIGRATE_DATABASE_URL: `${withRole(isoUrl, roles.ownerRole, roles.ownerPassword)}?schema=finance`,
        },
        stdio: 'pipe',
      },
    );
    f = await createFinanceTestApp({
      finance: {
        FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword),
      },
    });
  }, 120_000);

  afterAll(async () => {
    await f?.close();
    if (server) {
      await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      for (const role of [roles.runtimeRole, roles.ownerRole])
        await server.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
      const [left] = await server.$queryRaw<{ dbs: number; roles: number }[]>`
        SELECT (SELECT count(*)::int FROM pg_database WHERE datname = ${dbName}) AS dbs,
               (SELECT count(*)::int FROM pg_roles WHERE rolname LIKE ${`ayvo_finecon_${suffix}%`}) AS roles`;
      await server.$disconnect();
      expect(left).toEqual({ dbs: 0, roles: 0 });
    }
  });

  it('runs on its own Finance database; empty settings are missing, never 0', async () => {
    const [db] = await f.prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(db?.db).toBe(dbName);
    expect(new URL(financeDatabaseUrl!).pathname).not.toBe(`/${dbName}`);
    const o = await overview();
    expect(o.missing).toBe(o.rows.length);
    expect(o.rows.every((r) => r.status === 'MISSING' && r.resolved === null)).toBe(true);
    expect(o.programs).toEqual([]);
    // The overhead is Nákladové sazby's, shown with its link — never a second value here.
    expect(o.centralOverhead.href).toBe('/finance/settings/cost-rates');
    expect(o.rows.map((r) => r.key)).not.toContain('centralOverheadMonthCzk');

    const q = await quote(offer());
    expect(q.trust).toBe('INCOMPLETE');
    expect(q.economics).toBeNull();
    expect(q.warnings.join(' ')).toContain('Program FIKT v Nastavení ekonomiky k dnešku neplatí');
    expect(param(q, 'holdersPerRoom')).toMatchObject({
      origin: 'MISSING',
      value: null,
      source: 'Zatím není v Nastavení ekonomiky.',
      settingsHref: '/finance/settings/economics',
    });
  });

  it('settings once → an offer from zero computes; cost and target; equal to the same typed values', async () => {
    for (const [key, value] of Object.entries(VALUES))
      await set(key, value, { status: key === 'fxCzkPerEur' ? 'ESTIMATED' : 'CONFIRMED' });
    await f
      .post(`${S}/programs`)
      .send({
        requestId: randomUUID(),
        program: PROGRAM('30'),
        effectiveFrom: today,
        source: 'fiktivní program testu',
        note: null,
        expectedRevision: null,
      })
      .expect(201);
    // The overhead stays where it is owned (Nákladové sazby), by its own route.
    await f
      .post('/api/admin/finance/cost-rates')
      .send({
        requestId: randomUUID(),
        kind: 'OVERHEAD_MONTH',
        subjectKey: 'OH-FIKT',
        subjectName: 'Fiktivní režie',
        amount: '20000',
        effectiveFrom: today,
        reason: 'fiktivní režie testu',
        expectedRevision: null,
      })
      .expect(201);
    // Everything an EUR offer needs is set; only the SEK rate stays missing (never 0).
    expect((await overview()).rows.filter((r) => r.status === 'MISSING').map((r) => r.key)).toEqual(
      ['fxCzkPerSek'],
    );

    const q = await quote(offer());
    expect(q.trust).toBe('INDICATIVE'); // the FX rate is set as an estimate
    expect(q.economics!.pricePerRoomMonth).toBe('25.00');
    expect(param(q, 'program')).toMatchObject({ origin: 'SYSTEM' });
    expect(param(q, 'program').source).toContain('program FIKT');
    expect(param(q, 'holdersPerRoom')).toMatchObject({ origin: 'SYSTEM', value: '1' });
    expect(param(q, 'holdersPerRoom').source).toContain('Nastavení ekonomiky');
    expect(param(q, 'fxCzkPerEur')).toMatchObject({ origin: 'SYSTEM', status: 'ESTIMATED' });

    // The same numbers typed as simulation values give exactly the same economics: the settings
    // feed the same calculation, nothing else.
    const typed = await quote(
      offer(
        {},
        {
          programCode: null,
          estimates: {
            program: PROGRAM('30'),
            centralOverheadMonthCzk: { value: '20000', source: 'x', status: 'CONFIRMED' },
            ...Object.fromEntries(
              Object.entries(VALUES)
                .filter(([k]) => k !== 'targetMarginPercent' && k !== 'priceStep')
                .map(([k, v]) => [
                  k,
                  {
                    value: v,
                    source: 'x',
                    status: k === 'fxCzkPerEur' ? 'ESTIMATED' : 'CONFIRMED',
                  },
                ]),
            ),
          },
        },
      ),
    );
    expect(typed.economics).toEqual(q.economics);
    expect(typed.totals).toEqual(q.totals);

    // Target pricing from the settings' margin (30 %): a recommended price reaching it.
    const t = await quote(offer({ mode: 'TARGET', manualPricePerRoomMonth: null }));
    expect(t.recommendedPricePerRoomMonth).not.toBeNull();
    expect(Number(t.economics!.economicMarginPercent)).toBeGreaterThanOrEqual(30);
    expect(param(t, 'targetMarginPercent')).toMatchObject({ origin: 'SYSTEM', value: '30' });
  });

  it('a change of the holders and of one recipe reprices; a typed value overrides one preview only', async () => {
    const before = await quote(offer());
    await set('holdersPerRoom', '5', { expected: await newestRevision('holdersPerRoom') });
    const five = await quote(offer());
    // 4 more holders × 160 rooms × 500 Kč of investment.
    expect(Number(five.totals.investmentCzk) - Number(before.totals.investmentCzk)).toBe(320_000);

    // One fill price per recipe: R1 fills two positions, both repriced; R2 unchanged.
    const programRev = (await overview()).programs[0]!.history[0]!.revision;
    await f
      .post(`${S}/programs`)
      .send({
        requestId: randomUUID(),
        program: PROGRAM('45'),
        effectiveFrom: today,
        source: 'fiktivní nový ceník',
        note: 'R1 zdražila',
        expectedRevision: programRev,
      })
      .expect(201);
    const pricier = await quote(offer());
    for (const k of ['COSMETICS:SOAP', 'COSMETICS:SHOWER'])
      expect(Number(line(pricier, k))).toBeGreaterThan(Number(line(five, k)));
    expect(line(pricier, 'COSMETICS:SHAMPOO')).toBe(line(five, 'COSMETICS:SHAMPOO'));
    expect(Number(pricier.economics!.resultAfterOverheadMonthCzk)).toBeLessThan(
      Number(five.economics!.resultAfterOverheadMonthCzk),
    );

    // A value typed in the calculation wins for that preview only; the setting stays.
    const typed = await quote(
      offer(
        {},
        { estimates: { holdersPerRoom: { value: '3', source: 'x', status: 'ESTIMATED' } } },
      ),
    );
    expect(param(typed, 'holdersPerRoom')).toMatchObject({ origin: 'SIMULATION', value: '3' });
    expect((await row('holdersPerRoom')).resolved).toBe('5');
  });

  it('an older day never overrides a newer one; a later day waits for its day', async () => {
    // Recorded now for yesterday: the version of today (a later day) still applies.
    await set('holdersPerRoom', '2', { day: shift(today, -1) });
    expect((await row('holdersPerRoom')).resolved).toBe('5');
    // Recorded for tomorrow: shown as upcoming, not used today.
    await set('holdersPerRoom', '7', { day: shift(today, 1) });
    const r = await row('holdersPerRoom');
    expect(r.resolved).toBe('5');
    expect(r.upcoming).toMatchObject({ value: '7', effectiveFrom: shift(today, 1) });
    expect(param(await quote(offer()), 'holdersPerRoom').value).toBe('5');
  });

  it('estimated or confirmed: the state of a setting is carried into the result', async () => {
    await set('fxCzkPerEur', '24.5', { expected: await newestRevision('fxCzkPerEur') });
    const sure = await quote(offer());
    expect(param(sure, 'fxCzkPerEur')).toMatchObject({ origin: 'SYSTEM', status: 'CONFIRMED' });
    // Still "orientační": the transport is typed in the calculation (a simulation value is never
    // verified) — the settings never make a final price by themselves.
    expect(sure.trust).toBe('INDICATIVE');
    await set('fxCzkPerEur', '24.5', {
      status: 'ESTIMATED',
      expected: await newestRevision('fxCzkPerEur'),
    });
    const est = await quote(offer());
    expect(param(est, 'fxCzkPerEur')).toMatchObject({ origin: 'SYSTEM', status: 'ESTIMATED' });
    expect(est.trust).toBe('INDICATIVE');
  });

  it('two writes on the same version: one wins, the other is refused; a replay is the same', async () => {
    const expected = await newestRevision('crateCzk');
    const body = (value: string) => ({
      requestId: randomUUID(),
      key: 'crateCzk',
      value,
      costRateSubject: null,
      status: 'CONFIRMED',
      effectiveFrom: today,
      source: 'souběh',
      note: null,
      expectedRevision: expected,
    });
    const [a, b] = await Promise.all([
      f.post(`${S}/versions`).send(body('260')),
      f.post(`${S}/versions`).send(body('270')),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    // The same request again: the stored result, not a new version.
    const once = body('280');
    once.expectedRevision = await newestRevision('crateCzk');
    const first = (await f.post(`${S}/versions`).send(once).expect(201))
      .body as EconomicSettingVersion;
    const again = (await f.post(`${S}/versions`).send(once).expect(201))
      .body as EconomicSettingVersion;
    expect(again.id).toBe(first.id);
  });

  it('refuses values outside the range, a link where none is allowed, two prices of a recipe, an unknown component', async () => {
    const bad = (o: object) =>
      f.post(`${S}/versions`).send({
        requestId: randomUUID(),
        key: 'residualPercent',
        value: '100',
        costRateSubject: null,
        status: 'CONFIRMED',
        effectiveFrom: today,
        source: 'x',
        note: null,
        expectedRevision: null,
        ...o,
      });
    await bad({}).expect(400);
    await bad({ key: 'holderCzk', value: null, costRateSubject: 'COMP-X' }).expect(400);
    await bad({ key: 'bottleCzk', value: '1', costRateSubject: 'COMP-X' }).expect(400);
    await bad({ key: 'bottleCzk', value: null, costRateSubject: 'NEEXISTUJE' }).expect(422);
    const both = PROGRAM('30');
    (both.recipes[0] as { catalogProductCode: string | null }).catalogProductCode = 'P-X';
    await f
      .post(`${S}/programs`)
      .send({
        requestId: randomUUID(),
        program: both,
        effectiveFrom: today,
        source: 'x',
        note: null,
        expectedRevision: null,
      })
      .expect(400);
    // History is append-only in the database itself.
    const owner = new PrismaClient({
      adapter: new PrismaPg({
        connectionString: withRole(isoUrl, roles.ownerRole, roles.ownerPassword),
      }),
    });
    try {
      await expect(
        owner.$executeRawUnsafe(`UPDATE finance.economic_setting_versions SET source = 'x'`),
      ).rejects.toThrow();
      await expect(
        owner.$executeRawUnsafe(`DELETE FROM finance.offer_program_versions`),
      ).rejects.toThrow();
    } finally {
      await owner.$disconnect();
    }
  });

  it('a lost answer after the catalogue changed: the same request returns its version, another body conflicts, a new write is refused (both writes)', async () => {
    const core = () => request(f.core.app.getHttpServer());
    const sfx = randomUUID().slice(0, 6).toUpperCase();
    const later = shift(today, 30); // a later day: today's values of the other tests stay

    // A setting linked to a catalogue component (a pump priced per piece).
    const pump = `PMP-ES-${sfx}`;
    const made = await core()
      .post('/api/admin/catalog/components')
      .send({
        requestId: randomUUID(),
        reason: 'test nastavení ekonomiky',
        packageCapacity: null,
        kind: 'PUMP',
        code: pump,
        name: `Pumpička ${sfx} (fiktivní)`,
        unitCode: 'pcs',
        lotTracked: false,
        categoryCode: 'SHOWER_GEL',
      });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const setting = {
      requestId: randomUUID(),
      key: 'pumpCzk',
      value: null,
      costRateSubject: pump,
      status: 'CONFIRMED',
      effectiveFrom: later,
      source: 'vazba na komponentu (fiktivní)',
      note: null,
      expectedRevision: null,
    };
    const first = await f.post(`${S}/versions`).send(setting); // its answer "lost"
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    // The component is archived meanwhile (no catalogue route archives a component: a fixture).
    await withPrivileged((db) =>
      db.inventoryItem.update({ where: { code: pump }, data: { archivedAt: new Date() } }),
    );
    const retry = await f.post(`${S}/versions`).send(setting);
    expect(retry.status, JSON.stringify(retry.body)).toBe(201);
    expect((retry.body as EconomicSettingVersion).id).toBe(
      (first.body as EconomicSettingVersion).id,
    );
    const other = await f.post(`${S}/versions`).send({ ...setting, source: 'jiné tělo' });
    expect([other.status, other.body.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    const fresh = await f.post(`${S}/versions`).send({
      ...setting,
      requestId: randomUUID(),
      expectedRevision: (first.body as EconomicSettingVersion).revision,
    });
    expect([fresh.status, fresh.body.code]).toEqual([422, 'COST_SUBJECT_UNKNOWN']);

    // A programme whose recipe links to a catalogue product (its FILL_LITRE rate).
    const product = await core()
      .post('/api/admin/catalog/products')
      .send({
        requestId: randomUUID(),
        code: `P-ES-${sfx}`,
        name: `Mýdlo ${sfx} (fiktivní)`,
        categoryCode: 'HAND_SOAP',
        nominalQuantity: '330',
        nominalUnitCode: 'ml',
        reason: 'test nastavení ekonomiky',
      });
    expect(product.status, JSON.stringify(product.body)).toBe(201);
    const code = (product.body as { code: string }).code;
    const linkedProgram = {
      code: `ARCH-${sfx}`,
      label: 'Fiktivní program s vazbou',
      recipes: [{ ref: 'R1', label: 'Fiktivní', catalogProductCode: code, price: null }],
      products: [norms('SOAP', 'R1', '8')],
    };
    const programBody = {
      requestId: randomUUID(),
      program: linkedProgram,
      effectiveFrom: later,
      source: 'program s vazbou (fiktivní)',
      note: null,
      expectedRevision: null,
    };
    const p1 = await f.post(`${S}/programs`).send(programBody);
    expect(p1.status, JSON.stringify(p1.body)).toBe(201);
    const archived = await core()
      .post(`/api/admin/catalog/products/${code}/archive`)
      .send({ requestId: randomUUID(), reason: 'konec produktu (fiktivní)' });
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    const p2 = await f.post(`${S}/programs`).send(programBody);
    expect(p2.status, JSON.stringify(p2.body)).toBe(201);
    expect(p2.body.id).toBe(p1.body.id);
    const p3 = await f.post(`${S}/programs`).send({ ...programBody, source: 'jiné tělo' });
    expect([p3.status, p3.body.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    const p4 = await f
      .post(`${S}/programs`)
      .send({ ...programBody, requestId: randomUUID(), expectedRevision: p1.body.revision });
    expect([p4.status, p4.body.code]).toEqual([422, 'COST_SUBJECT_UNKNOWN']);
  });

  it('a non-ADMIN user is refused (read and write)', async () => {
    const real = await createFinanceTestApp({
      core: { auth: 'real' },
      finance: { FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword) },
    });
    try {
      const roleCode = `FES_${randomUUID().slice(0, 8).toUpperCase()}`;
      await real.core.prisma.role.create({
        data: { code: roleCode, name: 'Jen čtení Financí (test)', description: 'test' },
      });
      await real.core.prisma.rolePermission.create({
        data: { roleCode, permissionCode: 'finance:billing_read' },
      });
      const user = await prepareInvitedUser(real.core, {
        email: `economics-${randomUUID()}@ayvo.test`,
        displayName: 'Jen čtení Financí',
      });
      await real.core.prisma.userRole.create({
        data: { userId: user.id, roleCode, grantReason: 'test: no economics' },
      });
      const cookie = await sessionCookie(real.core, user.email);
      await real.get(S, cookie).expect(403);
      await real
        .post(`${S}/versions`, cookie)
        .send({
          requestId: randomUUID(),
          key: 'crateCzk',
          value: '1',
          costRateSubject: null,
          status: 'CONFIRMED',
          effectiveFrom: today,
          source: 'x',
          note: null,
          expectedRevision: null,
        })
        .expect(403);
    } finally {
      await real.close();
    }
  });
});
