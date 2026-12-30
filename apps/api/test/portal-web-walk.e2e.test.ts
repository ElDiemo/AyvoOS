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
import type {
  ContractDraftDetail,
  ContractDraftFields,
  FinancePortalGrantResult,
} from '@ayvo/types';
import { testCarrierControl } from '../src/carriers/test-carrier.js';
import { renderContractPdf } from '../src/contracts/contract-pdf.js';
import { contractDocument } from '../src/contracts/contract-template.js';
import { HotelsService } from '../src/customers/hotels.service.js';
import { NativeTokensService } from '../src/identity/native-tokens.service.js';
import {
  createFinanceTestApp,
  TEST_SESSION_COOKIE,
  type FinanceTestApp,
} from './support/finance-app.js';
import { agreement, hotel, invoice, payer } from './support/finance-portal.js';
import {
  completeOrder,
  crateFactory,
  createOrder,
  pragueToday,
  scanCrate,
} from './support/order-fixtures.js';
import { deliver, pickUp, RETURN_ENV, shipCrates } from './support/return-fixtures.js';
import { createTestApp, hasDatabase, TEST_APP_ORIGIN, type TestApp } from './support/test-app.js';

/**
 * The hotel portal walk of ADR 0045 §11 through the REAL units (review 5818694161): the core and
 * Finance as in the other e2e tests (real HTTP, real DB roles, real Redis rate limits), and the
 * BUILT portal-web (`next start`, apps/portal) between them and the "browser" — only portal-web's
 * public routes and pages are called for the hotel users. Two synthetic accounts with different
 * grants, issued through Finance; activation, sign-in, own PDF, a foreign one refused, a grant
 * replaced and revoked, sign-out, Finance down. Screenshots at 390 / 1440 px go to
 * PORTAL_WEB_WALK_SHOTS when set.
 *
 * As on DEV (ADR 0045 §7), the "browser" reaches portal-web only through a TLS edge on its own
 * https origin (a self-signed certificate made per run with openssl, as test/support/fake-rb.ts
 * does) that appends X-Forwarded-For; portal-web trusts that one entry (PORTAL_TRUST_PROXY=1).
 *
 * Opt-in (needs `pnpm --filter @ayvo/portal build` first):
 *   PORTAL_WEB_WALK=1 pnpm --filter @ayvo/api exec vitest run test/portal-web-walk.e2e.test.ts
 */
const enabled = hasDatabase && process.env.PORTAL_WEB_WALK === '1';
/** portal-web itself (loopback) and the edge in front of it (the portal's public origin). */
const PORT = 3400;
const EDGE_PORT = 3443;
const BASE = `https://localhost:${EDGE_PORT}`;
const PASSWORD = 'Dlouhe portalove heslo AYVO 2026';
const coreToken = randomBytes(32).toString('base64url');
const financeToken = randomBytes(32).toString('base64url');
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const portalDir = resolve(import.meta.dirname, '../../portal');

/** The entries of a STORE-only ZIP (as Finance writes it): name → bytes. */
function unzip(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const extra = zip.readUInt16LE(at + 28);
    const name = zip.subarray(at + 30, at + 30 + nameLength).toString('utf8');
    const start = at + 30 + nameLength + extra;
    out.set(name, zip.subarray(start, start + size));
    at = start + size;
  }
  return out;
}
const otp = (secret: string, offsetSteps = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret), digits: 6, period: 30 }).generate({
    timestamp: Date.now() + offsetSteps * 30_000,
  });

/** A certificate for localhost, made per run (never a real one). */
function edgeCertificate() {
  const dir = mkdtempSync(join(tmpdir(), 'ayvo-portal-walk-edge-'));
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

/** The edge: TLS on the public origin, everything forwarded to portal-web with X-Forwarded-For. */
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
/** One HTTPS request to the edge, trusting only this run's certificate. */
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

/** A browser stand-in for one hotel user: its own cookie jar, Origin on every POST. */
class Browser {
  readonly jar = new Map<string, string>();
  get session() {
    return this.jar.get('__Host-ayvo_portal') ?? null;
  }
  private keep(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';');
      const [name, value] = [
        pair!.slice(0, pair!.indexOf('=')),
        pair!.slice(pair!.indexOf('=') + 1),
      ];
      if (attrs.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
  private cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async get(path: string) {
    return this.keep(await call('GET', path, { cookie: this.cookie() }));
  }
  async post(path: string, body?: unknown) {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    return this.keep(
      await call(
        'POST',
        path,
        {
          cookie: this.cookie(),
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

describe.skipIf(!enabled)(
  'hotel portal walk: portal-web against the real core and Finance',
  { timeout: 120_000 },
  () => {
    let f: FinanceTestApp;
    let portal: ChildProcess;
    let edge: Server;
    const portalLog: string[] = [];
    let financeClosed = false;
    /** A core with the test carrier, for shipping the synthetic orders (same database). */
    let ship: TestApp;
    const d = {} as {
      A: { id: string };
      B: { id: string };
      H1: { id: string; code: string; name: string };
      H2: { id: string; code: string; name: string };
      H3: { id: string; code: string; name: string };
      /** H1's signed original (and an unsigned draft that never shows). */
      contract: { id: string; pdfSha256: string };
      /** Orders of H1 by state, and one planned order of H3. */
      orders: {
        planned: string;
        prepared: string;
        ready: string;
        transit: string;
        delivered: string;
        h3: string;
      };
      A1: { id: string; number: string; pdfSha256: string };
      A2: { id: string; number: string; pdfSha256: string };
      B1: { id: string; number: string; pdfSha256: string };
    };
    const users = {} as Record<
      'a' | 'b',
      { email: string; grantId: string; secret: string; recovery: string[]; browser: Browser }
    >;
    /**
     * Screenshots of one page at 390 / 1440 px in Chromium with this session, taken now (the
     * session may be ended later in the walk); any CSP violation or page error fails the step.
     * Only when PORTAL_WEB_WALK_SHOTS names an output directory.
     */
    async function shoot(name: string, session: string | null, path: string) {
      const out = process.env.PORTAL_WEB_WALK_SHOTS;
      if (!out) return;
      const run = spawn(
        process.execPath,
        [
          'e2e/real-snapshots.mjs',
          JSON.stringify({ base: BASE, out, shots: [{ name, session, path }] }),
        ],
        { cwd: portalDir, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      const log: string[] = [];
      run.stdout!.on('data', (c) => log.push(String(c)));
      run.stderr!.on('data', (c) => log.push(String(c)));
      const code = await new Promise<number | null>((r) => run.on('exit', r));
      shotLog.push(log.join(''));
      expect(code, log.join('')).toBe(0);
    }
    const shotLog: string[] = [];

    const coreAdmin = () => request(f.core.app.getHttpServer());

    /** A contract draft for the hotel through the staff route; signed (uploaded) when asked. */
    async function contractFor(code: string, signedOn: string | null) {
      const h = await f.core.app.get(HotelsService).detail(code);
      const fields = {
        counterpartyName: `Hotelová společnost ${h.code} s.r.o.`,
        counterpartyCompanyId: '12345678',
        counterpartyAddress: 'Ukázková 1, 602 00 Brno',
        representativeName: 'Jana Ukázková',
        representativeRole: 'jednatelka',
        hotelName: h.name,
        hotelAddress: `${h.address.addressLine1}, ${h.address.postalCode} ${h.address.city}`,
        rooms: 40,
        pricePerRoomMonth: '120.50',
        currency: 'CZK',
        startOn: '2026-11-01',
        billingTiming: 'ARREARS',
        paymentTermsDays: 14,
        holders: 'NONE',
        holdersOwnership: null,
      } satisfies ContractDraftFields;
      const D = '/api/admin/contracts/drafts';
      const created = await coreAdmin()
        .post(D)
        .send({ requestId: randomUUID(), prospectCode: null, hotelCode: h.code, fields });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const draft = created.body as ContractDraftDetail;
      if (!signedOn) return null;
      const pdf = await renderContractPdf(
        contractDocument('cs-b2b-1', {
          code: draft.code,
          revision: draft.currentRevision,
          savedOn: signedOn,
          fields,
        }),
      );
      let req = coreAdmin().post(`${D}/${draft.code}/signed`);
      for (const [k, v] of Object.entries({
        requestId: randomUUID(),
        expectedVersion: String(draft.version),
        revision: String(draft.currentRevision),
        signedOn,
        confirm: 'true',
      }))
        req = req.field(k, v);
      const up = await req.attach('file', pdf, 'Smlouva podepsaná.pdf');
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      const doc = await f.core.prisma.contractSignedDocument.findFirstOrThrow({
        where: { revisionRow: { draft: { code: draft.code } } },
      });
      return { id: doc.id, pdfSha256: sha(pdf) };
    }

    async function invitationOf(email: string) {
      const tokens = f.core.app.get(NativeTokensService);
      await tokens.deliverPending();
      const sent = tokens.deliveriesForTest().filter((m) => m.to === email);
      expect(sent).toHaveLength(1);
      const url = new URL(sent[0]!.url);
      expect(url.origin + url.pathname).toBe(`${BASE}/activate`);
      return new URLSearchParams(url.hash.slice(1)).get('token')!;
    }

    async function grant(payerId: string, hotelIds: string[], who: string) {
      const email = `${who}-${randomUUID().slice(0, 8)}@ayvo.test`;
      const res = await f.post('/api/admin/finance/portal-grants').send({
        requestId: randomUUID(),
        payerCustomerId: payerId,
        email,
        displayName: `Recepce ${who.toUpperCase()} (syntetická)`,
        hotelIds,
        reason: 'Průchod portálem (syntetický)',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return { email, grantId: (res.body as FinancePortalGrantResult).grant.id };
    }

    /** Activation in portal-web: the page, password, TOTP enrolment, recovery codes, a session. */
    async function activate(who: 'a' | 'b', token: string) {
      const b = new Browser();
      const page = await b.get('/activate');
      expect(page.status).toBe(200);
      const step = await b.post('/auth/activate', { token, password: PASSWORD });
      const stepBody = (await step.json()) as { step: string; qrDataUrl: string; setupKey: string };
      expect(step.status, JSON.stringify(stepBody)).toBe(200);
      expect(stepBody.step).toBe('ENROLL_MFA');
      expect(stepBody.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      expect(b.jar.has('__Host-ayvo_portal_pre')).toBe(true);
      const done = await b.post('/auth/mfa', { code: otp(stepBody.setupKey) });
      const doneBody = (await done.json()) as { step: string; recoveryCodes: string[] };
      expect(done.status, JSON.stringify(doneBody)).toBe(200);
      expect(doneBody.step).toBe('DONE');
      expect(doneBody.recoveryCodes.length).toBeGreaterThan(0);
      expect(b.session).toBeTruthy();
      expect(b.jar.has('__Host-ayvo_portal_pre')).toBe(false);
      users[who].secret = stepBody.setupKey;
      users[who].recovery = [...doneBody.recoveryCodes];
      users[who].browser = b;
    }

    /**
     * Sign-in in portal-web with the password, then the next TOTP step (the activation used the
     * current one, and a used step is never accepted again) or one of the account's recovery codes
     * (each once) — so the walk need not wait 30 s between sign-ins.
     */
    async function signIn(who: 'a' | 'b', factor: 'totp' | 'recovery') {
      const b = new Browser();
      const step = await b.post('/auth/password', { email: users[who].email, password: PASSWORD });
      expect(step.status, await step.clone().text()).toBe(200);
      const code = factor === 'totp' ? otp(users[who].secret, 1) : users[who].recovery.shift()!;
      const done = await b.post('/auth/mfa', { code });
      expect(done.status, await done.clone().text()).toBe(200);
      users[who].browser = b;
      return b;
    }

    /** "Balíček za období" through portal-web: the sorted hashes of the PDFs in the ZIP. */
    const packageOf = async (b: Browser, from: string, to: string) => {
      const res = await b.get(`/invoices/package?from=${from}&to=${to}`);
      expect(res.status, res.status === 200 ? '' : await res.clone().text()).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/zip');
      const files = unzip(Buffer.from(await res.arrayBuffer()));
      expect(files.has('manifest.csv')).toBe(true);
      return [...files.entries()]
        .filter(([n]) => n.startsWith('faktury/'))
        .map(([, bytes]) => sha(bytes))
        .sort();
    };

    const html = async (b: Browser, path: string) => {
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
          // One address signs in several times in this walk.
          AUTH_RATE_LIMIT_LOGIN_MAX: '1000',
          AUTH_RATE_LIMIT_CALLBACK_MAX: '1000',
          AUTH_RATE_LIMIT_CALLBACK_FAILURES_MAX: '1000',
        },
        finance: { PORTAL_FINANCE_TOKEN_SHA256: sha(financeToken) },
      });
      await f.app.listen(0, '127.0.0.1');
      const corePort = (f.core.app.getHttpServer().address() as AddressInfo).port;
      const financePort = (f.app.getHttpServer().address() as AddressInfo).port;

      // Synthetic data (ADR §11 step 1): payer A with H1 and H2, payer B with H3; TEST invoices
      // A1 (H1), A2 (H1 + H2, a summary) and B1 (H3).
      const run = randomUUID().slice(0, 4);
      d.A = await payer(f, `Plátce A ${run}`);
      d.B = await payer(f, `Plátce B ${run}`);
      d.H1 = await hotel(f, `Hotel Jedna ${run} (syntetický)`);
      d.H2 = await hotel(f, `Hotel Dva ${run} (syntetický)`);
      d.H3 = await hotel(f, `Hotel Tři ${run} (syntetický)`);
      const a1 = await agreement(f, d.A.id, d.H1.id);
      const a2 = await agreement(f, d.A.id, d.H2.id);
      const b3 = await agreement(f, d.B.id, d.H3.id);
      const pdf = (n: string) =>
        Buffer.from(`%PDF-1.4\n% synthetic portal walk invoice ${n} ${randomUUID()}\n%%EOF\n`);
      d.A1 = await invoice(f, [a1.code], '2026-08', pdf('A1'));
      d.A2 = await invoice(f, [a1.code, a2.code], '2026-09', pdf('A2'));
      d.B1 = await invoice(f, [b3.code], '2026-09', pdf('B1'));

      // H1: a signed contract and a draft (never shown); orders planned, on the way, delivered
      // (the test carrier reports pickup and delivery). H3: one planned order.
      d.contract = (await contractFor(d.H1.code, '2026-10-15'))!;
      await contractFor(d.H1.code, null);
      ship = await createTestApp(RETURN_ENV);
      testCarrierControl.reset();
      testCarrierControl.rules.parcelWeight = 'NOT_USED';
      const factory = await crateFactory(ship, { capacity: 2 });
      const product = factory.kit.productCode;
      const planned = await createOrder(ship, d.H1.code, [{ productCode: product, crates: 1 }]);
      // Picked and complete ("Připraveno k expedici", not labelled yet), and labelled, waiting for
      // the carrier — each by the warehouse's own steps.
      const prepared = await createOrder(ship, d.H1.code, [{ productCode: product, crates: 1 }]);
      const scanned = await scanCrate(ship, prepared.code, (await factory.make()).crateUrl);
      expect(scanned.status, JSON.stringify(scanned.body)).toBe(200);
      const done = await completeOrder(ship, prepared.code);
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const ready = await shipCrates(ship, d.H1.code, product, [await factory.make()]);
      // H1's switched-on supply plan: its next 60 days' plan days are the orientation days.
      const plan = `/api/admin/orders/hotel/${d.H1.code}/supply-plan`;
      await request(ship.app.getHttpServer())
        .post(plan)
        .send({
          requestId: randomUUID(),
          reason: 'plán podle smlouvy (syntetický)',
          validFrom: pragueToday(),
          validTo: null,
          rules: [{ productCode: product, crates: 2, days: [5, 20] }],
        })
        .expect(200);
      const { version } = (
        await request(ship.app.getHttpServer()).get(`${plan}/preview`).expect(200)
      ).body as { version: number };
      await request(ship.app.getHttpServer())
        .post(`${plan}/activate`)
        .send({ requestId: randomUUID(), confirm: true, version })
        .expect(200);
      const transit = await shipCrates(ship, d.H1.code, product, [await factory.make()]);
      await pickUp(ship, transit);
      const delivered = await shipCrates(ship, d.H1.code, product, [await factory.make()]);
      await pickUp(ship, delivered);
      await deliver(ship, delivered);
      const h3 = await createOrder(ship, d.H3.code, [{ productCode: product, crates: 1 }]);
      d.orders = {
        planned: planned.code,
        prepared: prepared.code,
        ready: ready.order,
        transit: transit.order,
        delivered: delivered.order,
        h3: h3.code,
      };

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
            // Package start quotas off here: the walk downloads packages repeatedly with one account
            // (the quotas have their own tests: slots.test, package-quota.spec).
            PORTAL_PACKAGE_ACCOUNT_INTERVAL_MINUTES: '0',
            PORTAL_PACKAGE_ACCOUNT_PER_DAY: '1000',
            PORTAL_PACKAGE_GLOBAL_PER_DAY: '10000',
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
    }, 120_000);

    afterAll(async () => {
      portal?.kill('SIGTERM');
      edge?.close();
      testCarrierControl.reset();
      await ship?.close();
      if (financeClosed) await f?.core.close();
      else await f?.close();
    });

    it('2. two invitations through Finance with different grants: {A: H1} and {B: H3}', async () => {
      users.a = {
        ...(await grant(d.A.id, [d.H1.id], 'portal-a')),
        secret: '',
        recovery: [],
        browser: null!,
      };
      users.b = {
        ...(await grant(d.B.id, [d.H3.id], 'portal-b')),
        secret: '',
        recovery: [],
        browser: null!,
      };
      await activate('a', await invitationOf(users.a.email));
      await activate('b', await invitationOf(users.b.email));
    });

    it('3. user A signs in again (password + TOTP), sees H1 only and A1 only, and downloads its own PDF', async () => {
      // Sign out of the activation session, then sign in with password + TOTP.
      expect((await users.a.browser.post('/auth/logout')).status).toBe(204);
      const a = await signIn('a', 'totp');
      const home = await html(a, '/');
      expect(home.status).toBe(200);
      expect(home.text).toContain(d.H1.name);
      expect(home.text).not.toContain(d.H2.name);
      expect(home.text).not.toContain(d.H3.name);
      const list = await html(a, '/invoices');
      expect(list.text).toContain(d.A1.number);
      expect(list.text).not.toContain(d.A2.number);
      expect(list.text).not.toContain(d.B1.number);
      expect(list.text).toContain('TESTOVACÍ');
      const detail = await html(a, `/invoices/${d.A1.id}`);
      expect(detail.status).toBe(200);
      expect(detail.text).toContain('Neuhrazená');
      const file = await a.get(`/invoices/${d.A1.id}/pdf`);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(file.headers.get('cache-control')).toBe('private, no-store');
      expect(file.headers.get('content-disposition')).toBe(
        `attachment; filename="${d.A1.number.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf"`,
      );
      const bytes = Buffer.from(await file.arrayBuffer());
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(d.A1.pdfSha256);
      // A2 also covers H2, which A may not see: not listed, and its detail and PDF are not found.
      expect((await a.get(`/invoices/${d.A2.id}/pdf`)).status).toBe(404);
      await shoot('a-hotels', a.session, '/');
      await shoot('a-invoices', a.session, '/invoices');
      await shoot('a-invoice-A1', a.session, `/invoices/${d.A1.id}`);
    });

    it('3b. user A on H1: the signed contract (never the draft) downloads as uploaded; deliveries planned, on the way and delivered', async () => {
      const a = users.a.browser;
      const detail = await html(a, `/hotels/${d.H1.id}`);
      expect(detail.status).toBe(200);
      expect(detail.text).toContain('Smlouva podepsaná');
      // Exactly one contract link (the page also carries it in its RSC payload): the draft never.
      expect([...new Set(detail.text.match(/\/contracts\/[0-9a-f-]{36}\/pdf/g) ?? [])]).toEqual([
        `/contracts/${d.contract.id}/pdf`,
      ]);
      expect(detail.text).toContain('Nejbližší dodávka');
      const file = await a.get(`/contracts/${d.contract.id}/pdf`);
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('application/pdf');
      expect(sha(Buffer.from(await file.arrayBuffer()))).toBe(d.contract.pdfSha256);

      const list = await html(a, `/hotels/${d.H1.id}/deliveries`);
      expect(list.status).toBe(200);
      for (const [code, state] of [
        [d.orders.planned, 'Naplánováno'],
        [d.orders.prepared, 'Připravujeme k odeslání'],
        [d.orders.ready, 'Čeká na převzetí dopravcem'],
        [d.orders.transit, 'Na cestě'],
        [d.orders.delivered, 'Doručeno'],
      ] as const) {
        expect(list.text).toContain(code);
        expect(list.text).toContain(state);
      }
      // The orientation days of the switched-on plan (next 60 days), apart from real orders.
      expect(list.text).toContain('Plán zásobování · příštích 60 dní');
      expect(list.text).not.toContain('Plán zásobování teď na příštích 60 dní žádný termín nemá.');
      // Moje hotely: the nearest dispatch and the latest shipments of H1.
      const home = await html(a, '/');
      expect(home.text).toContain('Nejbližší objednávka');
      expect(home.text).toContain('zatím bez objednávky');
      // "Dodávky": one line per hotel, the next order and plan day — never its orders listed.
      const all = await html(a, '/deliveries');
      expect(all.text).toContain('Zobrazit dodávky');
      expect(all.text).not.toContain(d.orders.delivered);
      expect(list.text).not.toContain(d.orders.h3);
      await shoot('a-hotel-H1', a.session, `/hotels/${d.H1.id}`);
      await shoot('a-deliveries-H1', a.session, `/hotels/${d.H1.id}/deliveries`);
    });

    it('3c. user A on ESG (draft): one grant, its operations hotel and the sum; no CO2e, nothing of B', async () => {
      const a = users.a.browser;
      const page = await html(a, '/esg');
      expect(page.status).toBe(200);
      expect(page.text).toContain('ESG přehled');
      expect(page.text).toContain('Součet přístupu');
      expect(page.text).toContain(d.H1.name);
      expect(page.text).not.toContain(d.H3.name);
      expect(page.text).toContain('Dokončené cykly v období');
      expect(page.text).toContain('Doložené dodané litry');
      expect(page.text).toContain('Co zatím neuvádíme');
      expect(page.text).toContain('CO₂e – zatím bez schválené metodiky');
      // A grant id that is not A's: the core answers "not found", the page says so.
      const foreign = await html(a, `/esg?grant=${randomUUID()}`);
      expect(foreign.status).toBe(200);
      await shoot('a-esg', a.session, '/esg');
    });

    it('4. user B sees H3 and B1 only; A’s invoice, its PDF and A’s hotel are not found for B', async () => {
      const b = users.b.browser;
      const home = await html(b, '/');
      expect(home.text).toContain(d.H3.name);
      expect(home.text).not.toContain(d.H1.name);
      // One hotel: no summary of several hotels.
      expect(home.text).not.toContain('Přehled hotelů');
      const list = await html(b, '/invoices');
      expect(list.text).toContain(d.B1.number);
      // B's package of Aug–Sep: B1 only, never A's invoices of the same months.
      expect(await packageOf(b, '2026-08', '2026-09')).toEqual([d.B1.pdfSha256]);
      expect(list.text).not.toContain(d.A1.number);
      expect((await b.get(`/invoices/${d.A1.id}/pdf`)).status).toBe(404);
      const foreign = await html(b, `/invoices/${d.A1.id}`);
      expect(foreign.status).toBe(404);
      expect(foreign.text).not.toContain(d.A1.number);
      expect((await html(b, `/hotels/${d.H1.id}`)).status).toBe(404);
      // A's hotel's deliveries and contract are not found for B either.
      const foreignDeliveries = await html(b, `/hotels/${d.H1.id}/deliveries`);
      expect(foreignDeliveries.status).toBe(404);
      expect(foreignDeliveries.text).not.toContain(d.orders.planned);
      expect((await b.get(`/contracts/${d.contract.id}/pdf`)).status).toBe(404);
      const own = await b.get(`/invoices/${d.B1.id}/pdf`);
      expect(
        createHash('sha256')
          .update(Buffer.from(await own.arrayBuffer()))
          .digest('hex'),
      ).toBe(d.B1.pdfSha256);
      await shoot('b-hotels', b.session, '/');
      await shoot('b-invoices', b.session, '/invoices');
      await shoot('b-foreign-invoice', b.session, `/invoices/${d.A1.id}`);
    });

    it('5a. the ADMIN replaces A’s grant with {H1, H2} through Finance: A2 appears on A’s next request', async () => {
      const res = await f.post(`/api/admin/finance/portal-grants/${users.a.grantId}/replace`).send({
        requestId: randomUUID(),
        hotelIds: [d.H1.id, d.H2.id],
        reason: 'Rozšíření (syntetické)',
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      users.a.grantId = (res.body as FinancePortalGrantResult).grant.id;
      const a = users.a.browser;
      const list = await html(a, '/invoices');
      expect(list.text).toContain(d.A1.number);
      expect(list.text).toContain(d.A2.number);
      // The package for Aug–Sep: A1 and A2, byte-identical to the issued PDFs; an invalid period
      // goes back to the invoices with the reason.
      expect(await packageOf(a, '2026-08', '2026-09')).toEqual(
        [d.A1.pdfSha256, d.A2.pdfSha256].sort(),
      );
      const invalid = await a.get('/invoices/package?from=2026-09&to=2026-08');
      expect([invalid.status, invalid.headers.get('location')]).toEqual([
        303,
        '/invoices?balicek=INVALID_PERIOD&from=2026-09&to=2026-08', // relative: never the listener
      ]);
      // Two hotels of payer A: the summary counts exactly them, never B's H3.
      const home = (await html(a, '/')).text;
      expect(home).toContain(d.H2.name);
      expect(home).toContain('Přehled hotelů');
      expect(home).toContain('2 hotely');
      expect(home).not.toContain(d.H3.name);
      expect((await a.get(`/invoices/${d.A2.id}/pdf`)).status).toBe(200);
      await shoot('a-invoices-after-replace', a.session, '/invoices');
      // Two hotels now: both on Moje hotely, the switcher on a hotel's pages; all deliveries and
      // the signed contracts across the account's hotels.
      await shoot('a-hotels-two', a.session, '/');
      await shoot('a-hotel-H1-switcher', a.session, `/hotels/${d.H1.id}`);
      await shoot('a-deliveries-all', a.session, '/deliveries');
      await shoot('a-contracts', a.session, '/contracts');
    });

    it('5b. the ADMIN revokes A’s grant: A’s next request signs in again, the session is gone; signed in again A sees nothing', async () => {
      const a = users.a.browser;
      const session = a.session!;
      const res = await coreAdmin()
        .post(`/api/admin/identity/portal-grants/${users.a.grantId}/revoke`)
        .set('Cookie', TEST_SESSION_COOKIE)
        .set('Origin', TEST_APP_ORIGIN)
        .send({ reason: 'Odebrání přístupu (syntetické)' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const home = await html(a, '/');
      expect([home.status, home.location]).toEqual([307, '/login']);
      expect((await a.get(`/invoices/${d.A1.id}/pdf`)).status).toBe(401);
      // The session is gone at the core, not just refused.
      const stored = await f.core.prisma.userSession.findFirstOrThrow({
        where: { tokenSha256: sha(session) },
      });
      expect(stored.revokedAt).not.toBeNull();
      const again = await signIn('a', 'recovery');
      const empty = await html(again, '/');
      expect(empty.status).toBe(200);
      expect(empty.text).toContain('Zatím nemáte přístup k žádnému hotelu.');
      const none = await html(again, '/invoices');
      expect(none.text).not.toContain(d.A1.number);
      expect((await again.get(`/invoices/${d.A1.id}/pdf`)).status).toBe(404);
      await shoot('a-after-revoke', again.session, '/');
    });

    it('sign-out: 204, the core ends the session, the next page is the sign-in', async () => {
      const b = await signIn('b', 'totp');
      const session = b.session!;
      expect((await b.post('/auth/logout')).status).toBe(204);
      expect(b.session).toBeNull();
      const stored = await f.core.prisma.userSession.findFirstOrThrow({
        where: { tokenSha256: sha(session) },
      });
      expect(stored.revokedAt).not.toBeNull();
      const reuse = new Browser();
      reuse.jar.set('__Host-ayvo_portal', session);
      expect((await html(reuse, '/')).location).toBe('/login');
      await shoot('login', null, '/login');
    });

    it('6. Finance down: "Faktury nejsou dostupné", while "Moje hotely" keeps working', async () => {
      const b = await signIn('b', 'recovery');
      await f.app.close();
      financeClosed = true;
      const list = await html(b, '/invoices');
      expect(list.text).toContain('Faktury nejsou dostupné');
      // The package says so too, as a way back to the invoices — never an error page.
      const pkg = await b.get('/invoices/package?from=2026-08&to=2026-09');
      expect(pkg.status).toBe(303);
      expect(pkg.headers.get('location')).toContain('balicek=UNAVAILABLE');
      expect((await b.get(`/invoices/${d.B1.id}/pdf`)).status).toBe(503);
      const home = await html(b, '/');
      expect(home.status).toBe(200);
      expect(home.text).toContain(d.H3.name);
      // The core's sections of the hotel keep working without Finance.
      const detail = await html(b, `/hotels/${d.H3.id}`);
      expect(detail.status).toBe(200);
      expect(detail.text).toContain('Zatím tu není žádná podepsaná smlouva.');
      const deliveries = await html(b, `/hotels/${d.H3.id}/deliveries`);
      expect(deliveries.status).toBe(200);
      expect(deliveries.text).toContain(d.orders.h3);
      await shoot('b-finance-down', b.session, '/invoices');
      await shoot('b-deliveries-finance-down', b.session, `/hotels/${d.H3.id}/deliveries`);
    });

    it('the screenshots taken (390 / 1440 px)', () => {
      if (process.env.PORTAL_WEB_WALK_SHOTS) console.log(shotLog.join(''));
    });
  },
);
