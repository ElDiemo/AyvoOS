import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type {
  EffectiveTermsPage,
  FinancePortalGrantResult,
  PortalDeliveries,
  PortalEsg,
  PortalInvoicePage,
} from '@ayvo/types';
import { Secret, TOTP } from 'otpauth';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { setupFinanceDatabase } from '../src/finance/db-setup.js';
import { NativeTokensService } from '../src/identity/native-tokens.service.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { SupplyPlansService } from '../src/orders/supply-plans.service.js';
import { esgFigures } from '../src/portal/esg-read-model.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { agreement, payer } from './support/finance-portal.js';
import {
  chooseLiquidLot,
  fillingSession,
  fillLoadCrate,
  fillScan,
  finishCrate,
  labelScan,
} from './support/labeling-fixtures.js';
import {
  crateFactory,
  createHotel,
  pragueToday,
  scanCrate,
  type MadeCrate,
} from './support/order-fixtures.js';
import {
  deliver,
  pickUp,
  RETURN_ENV,
  returnsApi,
  type ShippedOrder,
} from './support/return-fixtures.js';
import { adminDatabaseUrl, hasDatabase } from './support/test-app.js';

const apiRoot = resolve(import.meta.dirname, '..');
const withDb = (url: string, db: string) =>
  Object.assign(new URL(url), { pathname: `/${db}` }).toString();
const withRole = (url: string, role: string, password: string) =>
  Object.assign(new URL(url), { username: role, password }).toString();
// The hotel portal's service tokens (synthetic, this run only) and a portal user's credentials.
const PORTAL_ORIGIN = 'https://portal.example.test';
const coreToken = randomBytes(32).toString('base64url');
const financeToken = randomBytes(32).toString('base64url');
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const PASSWORD = 'Dlouhe portalove heslo scenare 2026';
const otp = (secret: string) =>
  new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate();
const client = () => ({ ip: '198.18.7.7', origin: PORTAL_ORIGIN, secFetchSite: 'same-origin' });

/**
 * The first-customer scenario (launch prerequisite, docs/backlog.md): one synthetic hotel through
 * the whole path on the real core and the real Finance unit (over HTTP) — Obchod prospect →
 * contract draft → hotel linked to it → Finance payer and billing agreement → the hotel's portal
 * account (Finance grant, invitation, password + TOTP) → one active supply plan with two days
 * (+3, +10; generation run twice, exactly two orders) → production (labelled, filled, Hotovo) →
 * the plan's first order dispatched and delivered (FAKE test carrier) → return identified (R1) →
 * washed (R2) → placed and refilled (R3) → the plan's second order with the same crate and bottles
 * → TEST invoices through the issuing route → ESG figures → what the signed-in hotel user sees
 * through the portal contracts: both deliveries, its own TEST invoice (amount, PDF), the grant's
 * ESG report for the same period, and nothing of another payer's hotel. Finance runs on a
 * database of its own (`ayvo_finfirst_*`, created, migrated and dropped here): the issuer is one
 * per installation and other test files set it up themselves.
 * Synthetic data only; one step = one assertion block, so a failure names the broken link.
 */
// A release acceptance test (CLAUDE.md Workflow). The test database itself is required by the
// global setup; this guard also stops an explicit AYVO_SKIP_DB_TESTS skip inside CI.
if (process.env.CI && !hasDatabase) {
  throw new Error(
    'first-customer scenario: CI has no test database — the acceptance test would be skipped',
  );
}

describe.skipIf(!hasDatabase)('first-customer scenario: customer to ESG on one hotel', () => {
  let f: FinanceTestApp;
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  let server: PrismaClient | undefined;
  const tag = randomUUID().slice(0, 6);
  const suffix = randomBytes(5).toString('hex');
  const dbName = `ayvo_finfirst_${suffix}`;
  const roles = {
    ownerRole: `ayvo_finfirst_${suffix}_owner`,
    ownerPassword: randomBytes(24).toString('hex'),
    runtimeRole: `ayvo_finfirst_${suffix}`,
    runtimePassword: randomBytes(24).toString('hex'),
    runtimeConnections: 20,
  };
  // One instant for every date of the scenario (no drift across a midnight during the run).
  const today = pragueToday();
  const shipDay = pragueToday(3); // the plan's two days: +3 and +10, both inside its 14-day horizon
  const shipDay2 = pragueToday(10);
  const month = today.slice(0, 7);
  const core = () => request(f.core.app.getHttpServer());
  const B = '/api/admin/finance/billing';
  const I = '/api/admin/finance/issuer';

  beforeAll(async () => {
    server = new PrismaClient({
      adapter: new PrismaPg({ connectionString: withDb(adminDatabaseUrl!, 'postgres') }),
    });
    await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    const isoUrl = withDb(adminDatabaseUrl!, dbName);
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
      core: { redis: 'real' }, // the portal sign-in is rate limited in Redis
      coreEnv: {
        ...RETURN_ENV,
        AUTH_PROVIDER: 'local',
        AUTH_MAIL_DRIVER: 'memory',
        PORTAL_PUBLIC_ORIGIN: PORTAL_ORIGIN,
        PORTAL_SERVICE_TOKEN_SHA256: sha(coreToken),
      },
      finance: {
        FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword),
        PORTAL_FINANCE_TOKEN_SHA256: sha(financeToken),
      },
    });
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    factory = await crateFactory(f.core, { capacity: 2 });
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await f?.close();
    if (server) {
      // Only this file's own temporary database and roles; Finance has closed its connections, so
      // a plain DROP works (an interrupted run leaves `ayvo_finfirst_*`, which `ayvo-dev db clean`
      // recognises as a test database).
      await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}"`);
      for (const role of [roles.runtimeRole, roles.ownerRole])
        await server.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
      await server.$disconnect();
    }
  });

  /** The plan's order shipped as the warehouse does: crate scanned, labelled, ready, handed over. */
  async function shipOrder(orderCode: string, crate: MadeCrate): Promise<ShippedOrder> {
    const scanned = await scanCrate(f.core, orderCode, crate.crateUrl);
    expect(scanned.status, JSON.stringify(scanned.body)).toBe(200);
    await core()
      .post(`/api/admin/orders/${orderCode}/complete-and-label`)
      .send({ requestId: randomUUID(), printerId: null })
      .expect(200);
    await core()
      .post(`/api/admin/orders/${orderCode}/shipment/ready`)
      .send({ requestId: randomUUID(), labelsApplied: true })
      .expect(200);
    const view = (await core().get(`/api/admin/orders/${orderCode}/shipment`).expect(200)).body as {
      shipment: { code: string; parcels: { carrierParcelNumber: string | null }[] };
    };
    const shipment = await f.core.prisma.shipment.findFirstOrThrow({
      where: { code: view.shipment.code },
      select: { id: true },
    });
    return {
      order: orderCode,
      shipmentId: shipment.id,
      numbers: view.shipment.parcels.map((p) => p.carrierParcelNumber!),
    };
  }

  /** The installation's issuer and CZK account on this file's own Finance database. */
  async function issuerReady() {
    await f
      .post(`${I}/versions`)
      .send({
        requestId: randomUUID(),
        expectedVersion: 0,
        reason: 'scénář',
        issuer: {
          legalName: 'Testovací vystavitel s.r.o.',
          addressLine1: 'Testovací 1',
          addressLine2: null,
          postalCode: '110 00',
          city: 'Praha',
          countryCode: 'CZ',
          companyId: '12345678',
          vatStatus: 'NOT_VAT_PAYER',
          vatId: null,
          registration: 'C 000000 vedená u testovacího soudu (syntetické)',
          email: 'fakturace@vystavitel.test',
          phone: null,
          web: null,
        },
      })
      .expect(201);
    const created = await f
      .post(`${I}/bank-accounts`)
      .send({
        requestId: randomUUID(),
        reason: 'Zřízení (scénář)',
        account: {
          label: 'Hlavní účet CZK (scénář)',
          currency: 'CZK',
          accountPrefix: '19',
          accountNumber: '2000145399',
          bankCode: '0800',
          iban: 'CZ65 0800 0000 1920 0014 5399',
          bic: 'GIBACZPX',
        },
      })
      .expect(201);
    await f
      .post(`${I}/default-accounts`)
      .send({
        requestId: randomUUID(),
        currency: 'CZK',
        accountCode: created.body.accounts.at(-1).code,
        expectedRevision: null,
        reason: 'Výchozí (scénář)',
      })
      .expect(201);
  }

  /** A TEST invoice of one agreement for the month, as the issuing form sends it. */
  async function issueTestInvoice(agreementCode: string) {
    const effective = (
      (await f.get(`${B}/agreements/effective?month=${month}`).expect(200))
        .body as EffectiveTermsPage
    ).items.find((x) => x.agreement.code === agreementCode)!;
    expect(effective, 'the agreement is in effect for the month').toBeTruthy();
    const issued = await f.post('/api/admin/finance/invoices/test').send({
      requestId: randomUUID(),
      month,
      lines: [
        {
          agreementCode,
          agreementRevision: effective.version!.revision,
          customerVersion: effective.customer!.version,
          priceListVersionId: effective.price.priceListVersionId ?? null,
          unitPrice: effective.price.perRoomMonth!,
          billedRooms: effective.version!.billedRooms,
        },
      ],
    });
    expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    expect(issued.body.kind).toBe('TEST');
    const { id } = await f.prisma.invoice.findUniqueOrThrow({
      where: { number: issued.body.number },
      select: { id: true },
    });
    return { id, number: issued.body.number as string, total: issued.body.total as string };
  }

  /**
   * The hotel's portal account as in operation: Finance (Zákazníci → přístup) grants the payer's
   * hotel and invites the e-mail; the user activates with a password and a TOTP app; returns the
   * grant and the portal session.
   */
  async function portalAccount(payerId: string, hotelIds: string[], name: string) {
    const email = `portal-${randomUUID().slice(0, 8)}@scenar.test`;
    const g = await f.post('/api/admin/finance/portal-grants').send({
      requestId: randomUUID(),
      payerCustomerId: payerId,
      email,
      displayName: name,
      hotelIds,
      reason: 'Přístup hotelu (scénář)',
    });
    expect(g.status, JSON.stringify(g.body)).toBe(201);
    const tokens = f.core.app.get(NativeTokensService);
    await tokens.deliverPending();
    const mail = tokens.deliveriesForTest().filter((m) => m.to === email);
    expect(mail).toHaveLength(1);
    const token = new URLSearchParams(new URL(mail[0]!.url).hash.slice(1)).get('token')!;
    const auth = (path: string) =>
      core()
        .post(`/api/internal/v1/portal/auth/${path}`)
        .set('Authorization', `Bearer ${coreToken}`);
    const step = await auth('activate').send({ token, password: PASSWORD, client: client() });
    expect(step.status, JSON.stringify(step.body)).toBe(200);
    const done = await auth('mfa').send({
      challenge: step.body.challenge,
      code: otp(step.body.setupKey),
      client: client(),
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return {
      grantId: (g.body as FinancePortalGrantResult).grant.id,
      session: done.body.session as string,
    };
  }
  /** A portal read as the signed-in hotel user: the core (deliveries, ESG) or Finance (invoices). */
  const portalCore = (path: string, session: string) =>
    core()
      .get(`/api/internal/v1/portal/${path}`)
      .set('Authorization', `Bearer ${coreToken}`)
      .set('x-ayvo-portal-session', session);
  const portalFinance = (path: string, session: string) =>
    request(f.app.getHttpServer())
      .get(`/api/internal/v1/portal/invoices${path}`)
      .set('Authorization', `Bearer ${financeToken}`)
      .set('x-ayvo-portal-session', session);

  /** Washed ("Po mytí"), placed again at the labelling station, refilled and finished. */
  async function washAndRefill(crate: MadeCrate) {
    for (const url of crate.bottleUrls) {
      const washed = await core()
        .post('/api/admin/returns/after-wash')
        .send({ requestId: randomUUID(), scannedValue: url });
      expect(washed.status, JSON.stringify(washed.body)).toBe(200);
    }
    const station = await factory.openStation({ withLot: false, crateUrl: crate.crateUrl });
    for (const url of crate.bottleUrls) {
      const placed = await labelScan(f.core, station.sessionId, url);
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
      expect(placed.body.outcome).toBe('PLACED'); // reused: no new label, nothing consumed
    }
    const fs = await fillingSession(f.core, 'HAND_SOAP');
    expect((await fillLoadCrate(f.core, fs, crate.crateUrl)).status).toBe(200);
    expect((await chooseLiquidLot(f.core, fs, await factory.receiveLiquid())).status).toBe(200);
    for (const url of crate.bottleUrls) {
      const filled = await fillScan(f.core, fs, url);
      expect(filled.status, JSON.stringify(filled.body)).toBe(200);
    }
    expect((await finishCrate(f.core, fs)).status).toBe(200);
  }

  it('prospect → contract → hotel → agreement → portal access → plan with two days → production → delivery → return → reuse → second planned delivery → TEST invoices → ESG → the signed-in hotel sees exactly its own', async () => {
    // 1. Obchod: the prospect and its contract draft (working template, ADR 0043).
    const prospect = await core()
      .post('/api/admin/sales/prospects')
      .send({
        requestId: randomUUID(),
        name: `Hotel Scénář ${tag}`,
        countryCode: 'CZ',
        city: 'Brno',
        addressLine1: 'Hotelová 2',
        addressLine2: null,
        postalCode: '602 00',
        roomsEstimate: 40,
        accommodationType: 'HOTEL',
        website: null,
        source: null,
        priority: null,
        note: null,
        ownerId: null,
        contact: null,
        acknowledgeDuplicates: true,
      });
    expect(prospect.status, JSON.stringify(prospect.body)).toBe(201);
    const draft = await core()
      .post('/api/admin/contracts/drafts')
      .send({
        requestId: randomUUID(),
        prospectCode: prospect.body.code,
        hotelCode: null,
        fields: {
          counterpartyName: `Hotelová společnost ${tag} s.r.o.`,
          counterpartyCompanyId: '12345678',
          counterpartyAddress: 'Ukázková 1, 602 00 Brno',
          representativeName: 'Jana Ukázková',
          representativeRole: 'jednatelka',
          hotelName: `Hotel Scénář ${tag}`,
          hotelAddress: 'Hotelová 2, 602 00 Brno',
          rooms: 40,
          pricePerRoomMonth: '120.50',
          currency: 'CZK',
          startOn: `${month}-01`,
          billingTiming: 'ARREARS',
          paymentTermsDays: 14,
          holders: 'NONE',
          holdersOwnership: null,
        },
      });
    expect(draft.status, JSON.stringify(draft.body)).toBe(201);

    // 2. The hotel (Hotely) and the draft linked to it by hand.
    const hotel = await createHotel(f.core, {
      name: `Hotel Scénář ${tag}`,
      addressLine1: 'Hotelová 2',
      postalCode: '602 00',
      city: 'Brno',
    });
    const linked = await core().post(`/api/admin/contracts/drafts/${draft.body.code}/hotel`).send({
      requestId: randomUUID(),
      expectedVersion: draft.body.version,
      hotelCode: hotel.code,
      reason: 'Akvizice se stala hotelem (scénář)',
    });
    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    const hotelId = (
      await f.core.prisma.hotel.findUniqueOrThrow({
        where: { code: hotel.code },
        select: { id: true },
      })
    ).id;

    // 3. Finance: the payer and the hotel's billing agreement (the contract's rooms and price).
    const p = await payer(f, `Plátce scénáře ${tag}`);
    const a = await agreement(f, p.id, hotelId, {
      effectiveFrom: month,
      validFrom: `${month}-01`,
      billedRooms: 40,
      ownPricePerRoomMonth: '120.50',
    });
    // The hotel's portal access before anything is delivered (its ESG window starts there).
    const portal = await portalAccount(p.id, [hotelId], 'Recepce scénáře (syntetická)');
    // Another hotel of another payer, with its own agreement: never visible to this hotel.
    const other = await createHotel(f.core, { name: `Hotel Cizí ${tag}` });
    const otherId = (
      await f.core.prisma.hotel.findUniqueOrThrow({
        where: { code: other.code },
        select: { id: true },
      })
    ).id;
    const otherPayer = await payer(f, `Cizí plátce ${tag}`);
    const otherAgreement = await agreement(f, otherPayer.id, otherId, {
      effectiveFrom: month,
      validFrom: `${month}-01`,
      billedRooms: 10,
      ownPricePerRoomMonth: '100.00',
    });

    // 4. The supply plan: one crate of the product on two days (+3 and +10); both orders generated,
    //    and a second run of the generation creates no duplicate.
    const days = [Number(shipDay.slice(8, 10)), Number(shipDay2.slice(8, 10))];
    const base = `/api/admin/orders/hotel/${hotel.code}/supply-plan`;
    await core()
      .post(base)
      .send({
        requestId: randomUUID(),
        reason: 'plán podle smlouvy (scénář)',
        validFrom: today,
        validTo: null,
        rules: [{ productCode: factory.kit.productCode, crates: 1, days }],
      })
      .expect(200);
    const { version } = (await core().get(`${base}/preview`).expect(200)).body as {
      version: number;
    };
    await core()
      .post(`${base}/activate`)
      .send({ requestId: randomUUID(), confirm: true, version })
      .expect(200);
    const plan = await f.core.prisma.supplyPlan.findFirstOrThrow({ where: { hotelId } });
    await f.core.app.get(SupplyPlansService).generate(plan.id, new Date());
    await f.core.app.get(SupplyPlansService).generate(plan.id, new Date()); // idempotent
    const generated = await f.core.prisma.order.findMany({
      where: { origin: 'SUPPLY_PLAN', supplyOccurrence: { planId: plan.id } },
      include: { lines: { include: { product: { select: { code: true } } } } },
      orderBy: { requestedShipDate: 'asc' },
    });
    expect(generated.map((o) => o.requestedShipDate.toISOString().slice(0, 10))).toEqual([
      shipDay,
      shipDay2,
    ]);
    for (const o of generated) {
      expect(o.hotelId).toBe(hotelId);
      expect(o.lines.map((l) => [l.product.code, l.crates])).toEqual([
        [factory.kit.productCode, 1],
      ]);
    }
    const [planned, planned2] = generated as [
      (typeof generated)[number],
      (typeof generated)[number],
    ];

    // 5. Production: a crate labelled, filled and finished (Hotovo).
    const crate = await factory.make();

    // 6. Dispatch of the plan's order and delivery (the carrier's own codes).
    const first = await shipOrder(planned.code, crate);
    await pickUp(f.core, first);
    await deliver(f.core, first);

    // 7. Return: the crate and every bottle identified (R1).
    const returns = returnsApi(f.core);
    const receipt = await returns.open();
    await returns.scanCrate(receipt.code, crate.crateUrl).expect(200);
    for (const url of crate.bottleUrls) {
      await returns.scanBottle(receipt.code, url, 'GOOD').expect(200);
    }

    // 8. Reuse: the same crate and bottles washed (R2), placed and refilled (R3), shipped for the
    //    plan's second order.
    await washAndRefill(crate);
    const second = await shipOrder(planned2.code, crate);
    await pickUp(f.core, second);
    await deliver(f.core, second);
    for (const id of crate.bottleIds) {
      const fills = await f.core.prisma.bottleEvent.count({
        where: { bottleId: id, type: 'FILLED' },
      });
      expect(fills).toBe(2); // one filling per circulation
    }

    // 9. TEST invoices as the form issues them: this hotel's (40 × 120.50) and the other hotel's.
    await issuerReady();
    const invoice = await issueTestInvoice(a.code);
    expect(invoice.total).toBe('4820.00');
    const otherInvoice = await issueTestInvoice(otherAgreement.code);
    expect(otherInvoice.total).toBe('1000.00');

    // 10. ESG: the hotel's figures from the read model the portal shows (no CO₂e claim).
    const [esg] = await esgFigures(
      f.core.prisma,
      [
        {
          hotelId,
          name: hotel.name,
          window: { from: new Date('2000-01-01'), to: new Date('2100-01-01') },
        },
      ],
      { from: month, to: shipDay2.slice(0, 7) }, // the same period as the portal's report
    );
    const fig = esg!.figures!;
    expect(fig.delivered.crates).toBe(2); // the plan's delivery and the next one
    expect(fig.reuse.occurrences).toBe(crate.bottleIds.length); // the refilled bottles
    expect(fig.completedCyclesInPeriod).toBe(crate.bottleIds.length); // delivered → returned

    // 11. The signed-in hotel user sees exactly this through the portal, nothing of the other hotel.
    const hotels = (await portalCore('hotels', portal.session).expect(200)).body as {
      id: string;
    }[];
    expect(hotels.map((h) => h.id)).toEqual([hotelId]);
    await portalCore(`hotels/${otherId}/deliveries`, portal.session).expect(404);
    const deliveries = (
      await portalCore(`hotels/${hotelId}/deliveries`, portal.session).expect(200)
    ).body as PortalDeliveries;
    expect(deliveries.delivered.map((d) => d.code).sort()).toEqual(
      [planned.code, planned2.code].sort(),
    );
    expect(deliveries.delivered.every((d) => d.fromPlan && d.state === 'DELIVERED')).toBe(true);
    const page = (await portalFinance('', portal.session).expect(200)).body as PortalInvoicePage;
    expect(page.items.map((i) => [i.number, i.total])).toEqual([[invoice.number, '4820.00']]);
    expect(page.items[0]!.hotels.map((h) => h.id)).toEqual([hotelId]);
    await portalFinance(`/${otherInvoice.id}`, portal.session).expect(404);
    const pdf = await portalFinance(`/${invoice.id}/pdf`, portal.session)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const report = (
      await portalCore(
        `esg?grantId=${portal.grantId}&from=${month}&to=${shipDay2.slice(0, 7)}`,
        portal.session,
      ).expect(200)
    ).body as PortalEsg;
    expect(report.hotels.map((h) => h.hotelId)).toEqual([hotelId]);
    const seen = report.hotels[0]!.figures!;
    expect(seen.delivered.crates).toBe(2);
    expect(seen.reuse.occurrences).toBe(2); // two bottles, each refilled once
    expect(seen.completedCyclesInPeriod).toBe(2);
    expect(report.unavailable.map((u) => u.metric)).toContain('co2e'); // never claimed
  });
});
