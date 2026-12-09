import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import {
  createServer as createHttpsServer,
  request as httpsRequest,
  type Server,
} from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Secret, TOTP } from 'otpauth';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FinancePortalGrantResult, PortalEsg, TestRunPreview } from '@ayvo/types';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { NativeTokensService } from '../src/identity/native-tokens.service.js';
import { esgReport } from '../src/portal/esg-read-model.js';
import { pragueToday as portalToday } from '../src/portal-grants/portal-fences.service.js';
import {
  createFinanceTestApp,
  TEST_SESSION_COOKIE,
  type FinanceTestApp,
} from './support/finance-app.js';
import { labelScan } from './support/labeling-fixtures.js';
import {
  type MadeCrate,
  crateFactory,
  createHotel,
  createOrder,
  pragueToday,
} from './support/order-fixtures.js';
import { deliver, pickUp, RETURN_ENV, returnsApi, shipCrates } from './support/return-fixtures.js';
import { createTestApp, hasDatabase, TEST_APP_ORIGIN, type TestApp } from './support/test-app.js';

/**
 * ENTERPRISE DEMO (doc 065 + doc 052; owner task "AYVO International & Enterprise Readiness",
 * DEV only) — an isolated, restartable walk through the REAL units: the core and Finance on a
 * per-run test database, the BUILT portal-web behind a TLS edge, the FAKE carrier, the in-memory
 * auth mail outbox. No PPL, no bank, no e-mail leaves the process; nothing on shared DEV.
 *
 * Fictitious data, clearly marked "(fictitious)":
 * - "AYVO Demo Hotels": three properties — Praha, Stockholm, Lyon — billed by ONE payer A (one
 *   grant for all three); a separate payer B with its own hotel for the negative checks.
 * - Rooms are the contracted counts on the billing agreements (no Room / Brand / Region entity).
 * - The existing catalogue: Essential = liquid soap (HAND_SOAP) + AYVO® Hair & Body Wash
 *   (SHOWER_GEL), each with its recipe; supply plans; ordinary orders, deliveries and returns.
 *   Premium and Signature need shampoo, conditioner and body lotion, for which the catalogue has
 *   no product category (only HAND_SOAP, SHOWER_GEL) — not invented here (see the PR).
 * - One sample bottle through three complete reuse cycles by the existing R1/R2/R3 steps.
 * - TEST invoices (PDF) through Finance's TEST route; ESG from the read model.
 * Counts and litres come from the events (deliveries, FILL ledger, SORTED), never from seeded text.
 *
 * Opt-in (needs `pnpm --filter @ayvo/portal build` first):
 *   ENTERPRISE_DEMO=1 [ENTERPRISE_DEMO_SHOTS=<dir>] pnpm --filter @ayvo/api exec vitest run test/enterprise-demo.e2e.test.ts
 */
const enabled = hasDatabase && process.env.ENTERPRISE_DEMO === '1';
const PORT = 3410;
const EDGE_PORT = 3453;
const BASE = `https://localhost:${EDGE_PORT}`;
const PASSWORD = 'Dlouhe demo heslo AYVO Enterprise 2026';
const coreToken = randomBytes(32).toString('base64url');
const financeToken = randomBytes(32).toString('base64url');
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const portalDir = resolve(import.meta.dirname, '../../portal');
const otp = (secret: string, offsetSteps = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({
    timestamp: Date.now() + offsetSteps * 30_000,
  });

function edgeCertificate() {
  const dir = mkdtempSync(join(tmpdir(), 'ayvo-enterprise-demo-edge-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      'edge.key',
      '-out',
      'edge.crt',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
    ],
    { cwd: dir, stdio: 'ignore' },
  );
  return { key: readFileSync(join(dir, 'edge.key')), cert: readFileSync(join(dir, 'edge.crt')) };
}

function startEdge(tls: { key: Buffer; cert: Buffer }): Promise<Server> {
  const server = createHttpsServer(tls, (req, res) => {
    const forwarded = [req.headers['x-forwarded-for'], req.socket.remoteAddress]
      .filter(Boolean)
      .join(', ');
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: PORT,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, 'x-forwarded-for': forwarded, 'x-forwarded-proto': 'https' },
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  return new Promise((r) => server.listen(EDGE_PORT, '127.0.0.1', () => r(server)));
}

let edgeCa: Buffer;
function call(
  method: 'GET' | 'POST',
  path: string,
  headers: Record<string, string>,
  body?: string,
) {
  return new Promise<Response>((resolveCall, reject) => {
    const req = httpsRequest(
      { host: 'localhost', port: EDGE_PORT, method, path, headers, ca: edgeCa },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers))
            for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) h.append(k, one);
          const status = res.statusCode ?? 0;
          const payload = [204, 304].includes(status) ? null : Buffer.concat(chunks);
          resolveCall(new Response(payload, { status, headers: h }));
        });
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** A browser stand-in in English (Accept-Language en-GB): own cookie jar, Origin on every POST. */
class Browser {
  readonly jar = new Map<string, string>();
  get session() {
    return this.jar.get('__Host-ayvo_portal') ?? null;
  }
  private keep(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';');
      const name = pair!.slice(0, pair!.indexOf('='));
      const value = pair!.slice(pair!.indexOf('=') + 1);
      if (attrs.some((x) => /^\s*max-age=0\s*$/i.test(x)) || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
  private headers() {
    return {
      cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '),
      'accept-language': 'en-GB,en;q=0.9',
    };
  }
  async get(path: string) {
    return this.keep(await call('GET', path, this.headers()));
  }
  async post(path: string, body?: unknown) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return this.keep(
      await call(
        'POST',
        path,
        {
          ...this.headers(),
          origin: BASE,
          'sec-fetch-site': 'same-origin',
          ...(payload === undefined
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(payload)),
              }),
        },
        payload,
      ),
    );
  }
}

interface Hotel {
  id: string;
  code: string;
  name: string;
}

describe.skipIf(!enabled)(
  'enterprise demo: AYVO Demo Hotels (fictitious)',
  { timeout: 300_000 },
  () => {
    let f: FinanceTestApp;
    let ship: TestApp;
    let portal: ChildProcess;
    let edge: Server;
    const portalLog: string[] = [];
    const run = randomUUID().slice(0, 4);
    const d = {} as {
      A: { id: string; code: string };
      B: { id: string; code: string };
      praha: Hotel;
      stockholm: Hotel;
      lyon: Hotel;
      hotelB: Hotel;
      invoiceA: { id: string; number: string };
      invoiceB: { id: string; number: string };
      /** Bottles delivered per hotel this month, by the crates shipped (2 per crate). */
      delivered: Record<string, number>;
      sample: { id: string; token: string };
      /** A real open order (Praha), not dispatched. */
      openOrder: string;
      /** Bottles per crate of the sample crate (Essential liquid soap). */
      sampleCapacity: number;
    };
    const users = {} as Record<
      'a' | 'b',
      { email: string; grantId: string; secret: string; recovery: string[]; browser: Browser }
    >;
    const shots: string[] = [];

    async function shoot(name: string, session: string | null, path: string, lang = 'en') {
      const out = process.env.ENTERPRISE_DEMO_SHOTS;
      if (!out) return;
      const proc = spawn(
        process.execPath,
        [
          'e2e/real-snapshots.mjs',
          JSON.stringify({ base: BASE, out, shots: [{ name, session, path, lang }] }),
        ],
        { cwd: portalDir, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      const log: string[] = [];
      proc.stdout!.on('data', (c) => log.push(String(c)));
      proc.stderr!.on('data', (c) => log.push(String(c)));
      const code = await new Promise<number | null>((r) => proc.on('exit', r));
      shots.push(log.join(''));
      expect(code, log.join('')).toBe(0);
    }

    const B = '/api/admin/finance/billing';
    const I = '/api/admin/finance/issuer';

    async function payerOf(name: string, documentLanguage: 'en' | 'cs') {
      const res = await f.post(`${B}/customers`).send({
        requestId: randomUUID(),
        customer: {
          legalName: `${name} ${run} (fictitious)`,
          companyId: '87654321',
          vatId: null,
          addressLine1: 'Demo Street 1',
          addressLine2: null,
          postalCode: '110 00',
          city: 'Praha',
          countryCode: 'CZ',
          billingEmail: 'billing@demo-hotels.test',
          documentLanguage,
        },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body as { id: string; code: string };
    }
    async function hotelOf(name: string, address: Record<string, string>): Promise<Hotel> {
      const h = await createHotel(f.core, {
        name: `${name} ${run} (fictitious)`,
        contactEmail: 'reception@demo-hotels.test',
        ...address,
      });
      const { id } = await f.core.prisma.hotel.findUniqueOrThrow({ where: { code: h.code } });
      return { id, code: h.code, name: h.name };
    }
    async function agreementOf(payerId: string, hotelId: string, billedRooms: number) {
      const res = await f.post(`${B}/agreements`).send({
        requestId: randomUUID(),
        hotelId,
        terms: {
          effectiveFrom: '2026-01',
          customerId: payerId,
          contractNumber: null,
          billedRooms,
          ownPricePerRoomMonth: '350.00',
          currency: 'CZK',
          paymentTermsDays: 14,
          billingTiming: 'ARREARS',
          validFrom: '2026-01-01',
          validTo: null,
          reason: 'Contracted rooms (fictitious demo)',
        },
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body as { code: string };
    }
    /** The issuer and a default CZK account, once per installation (a per-run test database). */
    async function issuerReady() {
      const s = (await f.get(I).expect(200)).body as {
        current: { version: number } | null;
        readiness: { currency: string; gaps: string[] }[];
      };
      if (!s.current)
        await f
          .post(`${I}/versions`)
          .send({
            requestId: randomUUID(),
            expectedVersion: 0,
            reason: 'Demo issuer (fictitious)',
            issuer: {
              legalName: 'Demo vystavitel s.r.o. (fictitious)',
              addressLine1: 'Demo 1',
              addressLine2: null,
              postalCode: '110 00',
              city: 'Praha',
              countryCode: 'CZ',
              companyId: '12345678',
              vatStatus: 'NOT_VAT_PAYER',
              vatId: null,
              registration: 'C 000000 (fictitious)',
              email: 'billing@issuer.test',
              phone: null,
              web: null,
            },
          })
          .expect(201);
      if (s.readiness.find((r) => r.currency === 'CZK')?.gaps.includes('NO_DEFAULT_ACCOUNT')) {
        const acc = await f
          .post(`${I}/bank-accounts`)
          .send({
            requestId: randomUUID(),
            reason: 'Demo account (fictitious)',
            account: {
              label: 'Demo CZK (fictitious)',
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
            accountCode: (acc.body as { accounts: { code: string }[] }).accounts.at(-1)!.code,
            expectedRevision: null,
            reason: 'Demo default (fictitious)',
          })
          .expect(201);
      }
    }
    /** One TEST invoice of a payer's agreements for a month, lines exactly as Finance previews them. */
    async function testInvoice(agreementCodes: string[], month: string) {
      const preview = (
        await f.get(`/api/admin/finance/invoices/test-run/preview?month=${month}`).expect(200)
      ).body as TestRunPreview;
      const lines = agreementCodes.map((code) => {
        const item = preview.items.find((i) => i.agreementCode === code)!;
        expect(item.state, JSON.stringify(item)).toBe('READY');
        return {
          agreementCode: code,
          agreementRevision: item.agreementRevision!,
          customerVersion: item.customer!.version,
          priceListVersionId: item.price.priceListVersionId,
          unitPrice: item.price.perRoomMonth!,
          billedRooms: item.billedRooms!,
        };
      });
      const res = await f
        .post('/api/admin/finance/invoices/test')
        .send({ requestId: randomUUID(), month, lines });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const { number } = res.body as { number: string };
      // The portal addresses an invoice by its id (Finance's detail answer names its number).
      const { id } = await f.prisma.invoice.findUniqueOrThrow({ where: { number } });
      return { id, number };
    }

    async function invitationOf(email: string) {
      const tokens = f.core.app.get(NativeTokensService);
      await tokens.deliverPending();
      const sent = tokens.deliveriesForTest().filter((m) => m.to === email);
      expect(sent).toHaveLength(1); // the local outbox: nothing is sent anywhere
      return new URLSearchParams(new URL(sent[0]!.url).hash.slice(1)).get('token')!;
    }
    async function grant(payerId: string, hotelIds: string[], who: string) {
      const email = `${who}-${randomUUID().slice(0, 8)}@demo-hotels.test`;
      const res = await f.post('/api/admin/finance/portal-grants').send({
        requestId: randomUUID(),
        payerCustomerId: payerId,
        email,
        displayName: `Demo ${who.toUpperCase()} (fictitious)`,
        hotelIds,
        reason: 'Enterprise demo (fictitious)',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return { email, grantId: (res.body as FinancePortalGrantResult).grant.id };
    }
    async function activate(who: 'a' | 'b', token: string) {
      const b = new Browser();
      expect((await b.get('/activate')).status).toBe(200);
      const step = await b.post('/auth/activate', { token, password: PASSWORD });
      const stepBody = (await step.json()) as { step: string; setupKey: string };
      expect(step.status, JSON.stringify(stepBody)).toBe(200);
      const done = await b.post('/auth/mfa', { code: otp(stepBody.setupKey) });
      const doneBody = (await done.json()) as { step: string; recoveryCodes: string[] };
      expect(doneBody.step).toBe('DONE');
      users[who].secret = stepBody.setupKey;
      users[who].recovery = [...doneBody.recoveryCodes];
      users[who].browser = b;
    }
    async function signIn(who: 'a' | 'b', factor: 'totp' | 'recovery', step = 1) {
      const b = new Browser();
      const first = await b.post('/auth/password', { email: users[who].email, password: PASSWORD });
      expect(first.status, await first.clone().text()).toBe(200);
      const code = factor === 'totp' ? otp(users[who].secret, step) : users[who].recovery.shift()!;
      const done = await b.post('/auth/mfa', { code });
      expect(done.status, await done.clone().text()).toBe(200);
      users[who].browser = b;
      return b;
    }
    const page = async (b: Browser, path: string) => {
      const res = await b.get(path);
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    };

    beforeAll(async () => {
      f = await createFinanceTestApp({
        core: { redis: 'real' },
        coreEnv: {
          AUTH_PROVIDER: 'local',
          AUTH_MAIL_DRIVER: 'memory',
          PORTAL_PUBLIC_ORIGIN: BASE,
          PORTAL_SERVICE_TOKEN_SHA256: sha(coreToken),
          AUTH_RATE_LIMIT_LOGIN_MAX: '1000',
          AUTH_RATE_LIMIT_CALLBACK_MAX: '1000',
          AUTH_RATE_LIMIT_CALLBACK_FAILURES_MAX: '1000',
        },
        finance: { PORTAL_FINANCE_TOKEN_SHA256: sha(financeToken) },
      });
      await f.app.listen(0, '127.0.0.1');
      const corePort = (f.core.app.getHttpServer().address() as AddressInfo).port;
      const financePort = (f.app.getHttpServer().address() as AddressInfo).port;

      // 1. Payers, hotels, contracted rooms.
      d.A = await payerOf('AYVO Demo Hotels a.s.', 'en');
      d.B = await payerOf('Demo payer B s.r.o.', 'cs');
      d.praha = await hotelOf('AYVO Demo Hotels – Praha', {
        addressLine1: 'Demo náměstí 1',
        postalCode: '110 00',
        city: 'Praha',
        countryCode: 'CZ',
      });
      d.stockholm = await hotelOf('AYVO Demo Hotels – Stockholm', {
        addressLine1: 'Demogatan 1',
        postalCode: '111 20',
        city: 'Stockholm',
        countryCode: 'SE',
      });
      d.lyon = await hotelOf('AYVO Demo Hotels – Lyon', {
        addressLine1: '1 Rue de la Démo',
        postalCode: '69002',
        city: 'Lyon',
        countryCode: 'FR',
      });
      d.hotelB = await hotelOf('Demo Hotel B – Brno', {
        addressLine1: 'Demo 2',
        postalCode: '602 00',
        city: 'Brno',
        countryCode: 'CZ',
      });
      const aPraha = await agreementOf(d.A.id, d.praha.id, 120);
      const aStockholm = await agreementOf(d.A.id, d.stockholm.id, 85);
      const aLyon = await agreementOf(d.A.id, d.lyon.id, 64);
      const bBrno = await agreementOf(d.B.id, d.hotelB.id, 40);

      // The grants first (Finance → core): the ESG window of payer A starts with its grant, so the
      // operations below fall inside it. Invitations wait in the in-memory outbox.
      users.a = {
        ...(await grant(d.A.id, [d.praha.id, d.stockholm.id, d.lyon.id], 'group-a')),
        secret: '',
        recovery: [],
        browser: null!,
      };
      users.b = {
        ...(await grant(d.B.id, [d.hotelB.id], 'payer-b')),
        secret: '',
        recovery: [],
        browser: null!,
      };

      // 2. TEST invoices through Finance's own TEST route (real PDFs, kind TEST).
      await issuerReady();
      d.invoiceA = await testInvoice([aPraha.code, aStockholm.code, aLyon.code], '2026-11');
      d.invoiceB = await testInvoice([bBrno.code], '2026-11');

      // 3. Operations by the existing catalogue: Essential = liquid soap + Hair & Body Wash.
      ship = await createTestApp(RETURN_ENV);
      testCarrierControl.reset();
      testCarrierControl.rules.parcelWeight = 'NOT_USED';
      const soap = await crateFactory(ship, {
        capacity: 2,
        category: 'HAND_SOAP',
        productName: 'Liquid soap 330 ml',
      });
      const hbw = await crateFactory(ship, {
        capacity: 2,
        category: 'SHOWER_GEL',
        productName: 'AYVO® Hair & Body Wash 330 ml',
      });
      for (const h of [d.praha, d.stockholm, d.lyon]) {
        const plan = `/api/admin/orders/hotel/${h.code}/supply-plan`;
        await request(ship.app.getHttpServer())
          .post(plan)
          .send({
            requestId: randomUUID(),
            reason: 'Essential by contract (fictitious)',
            validFrom: pragueToday(),
            validTo: null,
            rules: [
              { productCode: soap.kit.productCode, crates: 1, days: [5, 20] },
              { productCode: hbw.kit.productCode, crates: 1, days: [5, 20] },
            ],
          })
          .expect(200);
        const { version } = (
          await request(ship.app.getHttpServer()).get(`${plan}/preview`).expect(200)
        ).body as { version: number };
        await request(ship.app.getHttpServer())
          .post(`${plan}/activate`)
          .send({ requestId: randomUUID(), confirm: true, version })
          .expect(200);
      }
      // One delivered order of each product to each property (ordinary orders, the FAKE carrier).
      d.delivered = {};
      for (const h of [d.praha, d.stockholm, d.lyon]) {
        for (const factory of [soap, hbw]) {
          const o = await shipCrates(ship, h.code, factory.kit.productCode, [await factory.make()]);
          await pickUp(ship, o);
          await deliver(ship, o);
          d.delivered[h.id] = (d.delivered[h.id] ?? 0) + factory.capacity;
        }
      }

      // One real open order (an ordinary manual order, Praha, not dispatched yet): "My hotels"
      // shows a current order next to the plan days, and the delivered history stays for ESG.
      d.openOrder = (
        await createOrder(ship, d.praha.code, [
          { productCode: soap.kit.productCode, crates: 1 },
          { productCode: hbw.kit.productCode, crates: 1 },
        ])
      ).code;

      // 4. One sample bottle through three complete reuse cycles (R1 return → R2 wash → R3 back).
      const api = returnsApi(ship);
      const wash = (url: string) =>
        request(ship.app.getHttpServer())
          .post('/api/admin/returns/after-wash')
          .send({ requestId: randomUUID(), scannedValue: url });
      const crate: MadeCrate = await soap.make();
      for (let cycle = 1; cycle <= 3; cycle++) {
        const o = await shipCrates(ship, d.praha.code, soap.kit.productCode, [crate]);
        await pickUp(ship, o);
        await deliver(ship, o);
        d.delivered[d.praha.id] = (d.delivered[d.praha.id] ?? 0) + soap.capacity;
        const receipt = await api.open();
        await api.scanCrate(receipt.code, crate.crateUrl).expect(200);
        for (const url of crate.bottleUrls)
          await api.scanBottle(receipt.code, url, 'GOOD').expect(200);
        if (cycle === 3) break;
        for (const url of crate.bottleUrls) expect((await wash(url)).status).toBe(200);
        // The same crate, its washed bottles placed again under their own design, filled, Hotovo.
        const station = await soap.openStation({ withLot: false, crateUrl: crate.crateUrl });
        for (const url of crate.bottleUrls) {
          const placed = await labelScan(ship, station.sessionId, url);
          expect(placed.status, JSON.stringify(placed.body)).toBe(200);
          expect(placed.body.outcome).toBe('PLACED');
        }
        await soap.fillAndFinish(crate);
      }
      const sampleUrl = crate.bottleUrls[0]!;
      d.sample = { id: crate.bottleIds[0]!, token: sampleUrl.split('/').pop()! };
      d.sampleCapacity = soap.capacity;

      // 5. portal-web behind the TLS edge.
      const tls = edgeCertificate();
      edgeCa = tls.cert;
      edge = await startEdge(tls);
      portal = spawn(
        resolve(portalDir, 'node_modules/.bin/next'),
        ['start', '--hostname', '127.0.0.1', '--port', String(PORT)],
        {
          cwd: portalDir,
          env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            APP_ENV: 'test',
            PORTAL_PUBLIC_ORIGIN: BASE,
            CORE_INTERNAL_URL: `http://127.0.0.1:${corePort}`,
            FINANCE_INTERNAL_URL: `http://127.0.0.1:${financePort}`,
            PORTAL_CORE_TOKEN: coreToken,
            PORTAL_FINANCE_TOKEN: financeToken,
            PORTAL_TRUST_PROXY: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      portal.stdout!.on('data', (c) => portalLog.push(String(c)));
      portal.stderr!.on('data', (c) => portalLog.push(String(c)));
      for (let i = 0; ; i++) {
        const up = await call('GET', '/login', {}).then(
          (r) => r.status === 200,
          () => false,
        );
        if (up) break;
        if (i > 200) throw new Error(`portal-web did not start:\n${portalLog.join('')}`);
        await new Promise((r) => setTimeout(r, 150));
      }
    }, 600_000);

    afterAll(async () => {
      portal?.kill('SIGTERM');
      edge?.close();
      testCarrierControl.reset();
      await ship?.close();
      await f?.close();
    });

    it('the sample bottle: three completed reuse cycles, counted from its events', async () => {
      const sorted = await f.core.prisma.bottleEvent.count({
        where: { bottleId: d.sample.id, type: 'SORTED' },
      });
      expect(sorted).toBe(3);
      const passport = await request(f.core.app.getHttpServer())
        .get(`/api/public/bottles/${d.sample.token}`)
        .expect(200);
      expect(passport.body.reuseCycles).toBe(3);
      expect(passport.body.productName).toBe('Liquid soap 330 ml');
    });

    it('invitations from the local outbox; activation (password + TOTP) in English', async () => {
      const login = await page(new Browser(), '/login');
      expect(login.text).toContain('<html lang="en"');
      expect(login.text).toContain('Sign in');
      await activate('a', await invitationOf(users.a.email));
      await activate('b', await invitationOf(users.b.email));
      await shoot('login', null, '/login');
    });

    it('group A: three properties, profiles, deliveries and the TEST invoice — in English', async () => {
      const a = users.a.browser;
      const home = await page(a, '/');
      expect(home.status).toBe(200);
      expect(home.text).toContain('<html lang="en"');
      for (const h of [d.praha, d.stockholm, d.lyon]) expect(home.text).toContain(h.name);
      expect(home.text).not.toContain(d.hotelB.name);
      expect(home.text).toContain('3 hotels');
      // The open order is a current order (with the supply plan's next day beside it).
      expect(home.text).not.toContain('None of the hotels has a current order right now.');
      const prahaDeliveries = await page(a, `/hotels/${d.praha.id}/deliveries`);
      expect(prahaDeliveries.text).toContain(d.openOrder);
      for (const h of [d.praha, d.stockholm, d.lyon]) {
        expect((await a.get(`/hotels/${h.id}`)).status).toBe(200);
        expect((await a.get(`/hotels/${h.id}/deliveries`)).status).toBe(200);
      }
      const invoices = await page(a, '/invoices');
      expect(invoices.text).toContain(d.invoiceA.number);
      expect(invoices.text).toContain('TEST');
      expect(invoices.text).not.toContain(d.invoiceB.number);
      const pdf = await a.get(`/invoices/${d.invoiceA.id}/pdf`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      expect(
        Buffer.from(await pdf.arrayBuffer())
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');
      expect(home.text).toContain('href="/esg"'); // operations today: ESG is in the menu
      await shoot('a-home', a.session, '/');
      await shoot('a-hotel-stockholm', a.session, `/hotels/${d.stockholm.id}`);
      await shoot('a-deliveries', a.session, '/deliveries');
      await shoot('a-invoices', a.session, '/invoices');
    });

    it('ESG for the one grant: delivered bottles and documented litres from the events', async () => {
      const month = portalToday().slice(0, 7);
      const report = (await esgReport(
        f.core.prisma,
        (
          await f.core.prisma.portalGrant.findUniqueOrThrow({
            where: { id: users.a.grantId },
          })
        ).userId,
        { grantId: users.a.grantId, from: month, to: month },
      )) as PortalEsg;
      // Every bottle we delivered this month, per property — and 330 ml documented for each.
      for (const h of [d.praha, d.stockholm, d.lyon]) {
        const row = report.hotels.find((x) => x.hotelId === h.id)!;
        expect(row.figures!.delivered.occurrences).toBe(d.delivered[h.id]);
        expect(row.figures!.deliveredLiquid.occurrences).toBe(d.delivered[h.id]);
        expect(Number(row.figures!.deliveredLiquid.litres)).toBeCloseTo(
          d.delivered[h.id]! * 0.33,
          9,
        );
      }
      // The sample crate came back three times with its 2 bottles: 6 cycles completed this month;
      // the other properties returned nothing yet.
      const cycles = (h: Hotel) =>
        report.hotels.find((x) => x.hotelId === h.id)!.figures!.completedCyclesInPeriod;
      expect(cycles(d.praha)).toBe(6);
      expect(cycles(d.stockholm)).toBe(0);
      expect(cycles(d.lyon)).toBe(0);
      // Deliveries in reused bottles: the sample crate's 2nd and 3rd deliveries (its bottles washed
      // and filled again, FILLED anchored to REUSE_READY); every other delivery is a first fill.
      const reuse = (h: Hotel) => report.hotels.find((x) => x.hotelId === h.id)!.figures!.reuse;
      const reused = 2 * d.sampleCapacity;
      expect(reuse(d.praha)).toMatchObject({
        occurrences: reused,
        litresOccurrences: reused,
        firstFill: d.delivered[d.praha.id]! - reused,
        undocumented: 0,
      });
      expect(Number(reuse(d.praha).litres)).toBeCloseTo(reused * 0.33, 9);
      for (const h of [d.stockholm, d.lyon])
        expect(reuse(h)).toMatchObject({ occurrences: 0, firstFill: d.delivered[h.id] });
      expect(report.total.figures!.reuse.occurrences).toBe(reused);
      expect(report.unavailable.map((u) => u.metric).sort()).toEqual(
        ['co2e', 'consumption', 'plasticSaved', 'returnRate'].sort(),
      );
      const a = users.a.browser;
      const esg = await page(a, `/esg?grant=${users.a.grantId}&from=${month}&to=${month}`);
      expect(esg.status).toBe(200);
      expect(esg.text).toContain('ESG overview');
      expect(esg.text).toContain('Deliveries in reused bottles');
      expect(esg.text).toContain('DEMO · Synthetic data');
      await shoot('a-esg', a.session, `/esg?grant=${users.a.grantId}&from=${month}&to=${month}`);
      await shoot(
        'a-esg-cs',
        a.session,
        `/esg?grant=${users.a.grantId}&from=${month}&to=${month}`,
        'cs',
      );
    });

    it('payer B: only its own hotel; group A’s hotels, invoice and grant are refused', async () => {
      const b = users.b.browser;
      const home = await page(b, '/');
      expect(home.text).toContain(d.hotelB.name);
      for (const h of [d.praha, d.stockholm, d.lyon]) {
        expect(home.text).not.toContain(h.name);
        expect((await b.get(`/hotels/${h.id}`)).status).toBe(404);
      }
      expect((await b.get(`/invoices/${d.invoiceA.id}/pdf`)).status).toBe(404);
      const month = portalToday().slice(0, 7);
      const esg = await page(b, `/esg?grant=${users.a.grantId}&from=${month}&to=${month}`);
      expect(esg.text).not.toContain(d.praha.name);
      await shoot('b-foreign-hotel', b.session, `/hotels/${d.praha.id}`);
    });

    it('the grant replaced (Lyon left), then revoked; signing in again works (TOTP and a recovery code)', async () => {
      const res = await f.post(`/api/admin/finance/portal-grants/${users.a.grantId}/replace`).send({
        requestId: randomUUID(),
        hotelIds: [d.praha.id, d.stockholm.id],
        reason: 'Lyon leaves the group (fictitious)',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      users.a.grantId = (res.body as FinancePortalGrantResult).grant.id;
      const a = users.a.browser;
      expect((await a.get(`/hotels/${d.lyon.id}`)).status).toBe(404);
      expect((await page(a, '/')).text).toContain('2 hotels');
      // Signing in again on the same account: the next TOTP step, then a recovery code.
      const again = await signIn('a', 'totp', 1);
      expect((await page(again, '/')).text).toContain(d.stockholm.name);
      const revoked = await request(f.core.app.getHttpServer())
        .post(`/api/admin/identity/portal-grants/${users.a.grantId}/revoke`)
        .set('Cookie', TEST_SESSION_COOKIE)
        .set('Origin', TEST_APP_ORIGIN)
        .send({ reason: 'End of the demo (fictitious)' });
      expect(revoked.status, JSON.stringify(revoked.body)).toBe(200);
      expect((await page(again, '/')).location).toBe('/login');
      const after = await signIn('a', 'recovery');
      const empty = await page(after, '/');
      expect(empty.status).toBe(200);
      for (const h of [d.praha, d.stockholm, d.lyon]) expect(empty.text).not.toContain(h.name);
      expect((await after.get(`/invoices/${d.invoiceA.id}/pdf`)).status).toBe(404);
      await shoot('a-after-revoke', after.session, '/');
    });
  },
);
