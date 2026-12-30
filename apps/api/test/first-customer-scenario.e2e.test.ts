import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type { EffectiveTermsPage, IssuerSettings } from '@ayvo/types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { setupFinanceDatabase } from '../src/finance/db-setup.js';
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
  shipCrates,
  type ShippedOrder,
} from './support/return-fixtures.js';
import { adminDatabaseUrl, hasDatabase } from './support/test-app.js';

const apiRoot = resolve(import.meta.dirname, '..');
const withDb = (url: string, db: string) =>
  Object.assign(new URL(url), { pathname: `/${db}` }).toString();
const withRole = (url: string, role: string, password: string) =>
  Object.assign(new URL(url), { username: role, password }).toString();

/**
 * The first-customer scenario (launch prerequisite, docs/backlog.md): one synthetic hotel through
 * the whole path on the real core and the real Finance unit (over HTTP) — Obchod prospect →
 * contract draft → hotel linked to it → Finance payer and billing agreement → active supply plan
 * → the plan's order → production (labelled, filled, Hotovo) → dispatch and delivery (FAKE test
 * carrier) → return identified (R1) → washed (R2) → placed and refilled (R3) → delivered again →
 * a TEST invoice issued through the issuing route → the hotel's ESG figures from the portal's read
 * model (whole-history window; the grant-derived window of ADR 0048 and the portal screens are
 * covered by the portal tests). Finance runs on a database of its own (created, migrated, dropped
 * here): the issuer is one per installation and other test files set it up themselves.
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
  const dbName = `ayvo_fin1st_${suffix}`;
  const roles = {
    ownerRole: `ayvo_fin1st_${suffix}_owner`,
    ownerPassword: randomBytes(24).toString('hex'),
    runtimeRole: `ayvo_fin1st_${suffix}`,
    runtimePassword: randomBytes(24).toString('hex'),
    runtimeConnections: 20,
  };
  // One instant for every date of the scenario (no drift across a midnight during the run).
  const today = pragueToday();
  const shipDay = pragueToday(3);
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
      coreEnv: RETURN_ENV,
      finance: { FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword) },
    });
    testCarrierControl.reset();
    testCarrierControl.rules.parcelWeight = 'NOT_USED';
    factory = await crateFactory(f.core, { capacity: 2 });
  });
  afterAll(async () => {
    testCarrierControl.reset();
    await f?.close();
    if (server) {
      // Only this file's own temporary database and roles.
      await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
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

  it('prospect → contract → hotel → agreement → plan → production → delivery → return → reuse → delivery → TEST invoice → ESG', async () => {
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

    // 4. The supply plan: one crate of the product, three days from now; its order is generated.
    const day = Number(shipDay.slice(8, 10));
    const base = `/api/admin/orders/hotel/${hotel.code}/supply-plan`;
    await core()
      .post(base)
      .send({
        requestId: randomUUID(),
        reason: 'plán podle smlouvy (scénář)',
        validFrom: today,
        validTo: null,
        rules: [{ productCode: factory.kit.productCode, crates: 1, days: [day] }],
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
    const generated = await f.core.prisma.order.findMany({
      where: { hotelId, origin: 'SUPPLY_PLAN' },
      include: { lines: true },
    });
    expect(generated).toHaveLength(1); // exactly the plan's occurrence, one crate on its day
    const planned = generated[0]!;
    expect(planned.requestedShipDate.toISOString().slice(0, 10)).toBe(shipDay);
    expect(planned.lines.map((l) => l.crates)).toEqual([1]);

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

    // 8. Reuse: washed (R2), placed and refilled (R3), and the next delivery (a manual order: the
    //    plan's next occurrence is outside its 14-day horizon).
    await washAndRefill(crate);
    const second = await shipCrates(f.core, hotel.code, factory.kit.productCode, [crate]);
    await pickUp(f.core, second);
    await deliver(f.core, second);
    for (const id of crate.bottleIds) {
      const fills = await f.core.prisma.bottleEvent.count({
        where: { bottleId: id, type: 'FILLED' },
      });
      expect(fills).toBe(2); // one filling per circulation
    }

    // 9. A TEST invoice of the agreement, issued as the form does (issuer and CZK account first).
    let issuer = (await f.get(I).expect(200)).body as IssuerSettings;
    if (!issuer.current) {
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
      issuer = (await f.get(I).expect(200)).body as IssuerSettings;
    }
    const czk = issuer.defaults.find((d) => d.currency === 'CZK');
    if (
      !czk ||
      issuer.accounts.find((x) => x.code === czk.accountCode)?.current.status !== 'ACTIVE'
    ) {
      const created = (
        await f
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
          .expect(201)
      ).body as IssuerSettings;
      await f
        .post(`${I}/default-accounts`)
        .send({
          requestId: randomUUID(),
          currency: 'CZK',
          accountCode: created.accounts.at(-1)!.code,
          expectedRevision: czk?.revision ?? null,
          reason: 'Výchozí (scénář)',
        })
        .expect(201);
    }
    const effective = (
      (await f.get(`${B}/agreements/effective?month=${month}`).expect(200))
        .body as EffectiveTermsPage
    ).items.find((x) => x.agreement.code === a.code)!;
    expect(effective, 'the agreement is in effect for the month').toBeTruthy();
    const issued = await f.post('/api/admin/finance/invoices/test').send({
      requestId: randomUUID(),
      month,
      lines: [
        {
          agreementCode: a.code,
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
    expect(issued.body.total).toBe('4820.00'); // 40 rooms × 120.50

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
      { from: month, to: shipDay.slice(0, 7) },
    );
    const fig = esg!.figures!;
    expect(fig.delivered.crates).toBe(2); // the plan's delivery and the next one
    expect(fig.reuse.occurrences).toBe(crate.bottleIds.length); // the refilled bottles
    expect(fig.completedCyclesInPeriod).toBe(crate.bottleIds.length); // delivered → returned
  });
});
