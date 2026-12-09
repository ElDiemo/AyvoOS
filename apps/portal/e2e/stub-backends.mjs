// Synthetic stand-ins for the core's portal contract and Finance's portal invoices (ADR 0045 §6),
// for portal-web's browser tests only. They check what the real units check of portal-web — its
// own token per receiver, the forwarded portal session, the browser request it forwards — and
// every answer is validated against the shared contract schemas before it is sent.
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import {
  portalChallengeStepSchema,
  portalContractSchema,
  portalDeliveriesSchema,
  portalEsgSchema,
  portalHotelProfileRequestSchema,
  portalHotelProfileSchema,
  portalHotelSchema,
  portalInvoicePageSchema,
  portalInvoiceSchema,
  portalMfaResultSchema,
  portalSessionViewSchema,
} from '@ayvo/types';

export const STUB = {
  portalOrigin: 'http://localhost:3300',
  coreToken: 'c'.repeat(43),
  financeToken: 'f'.repeat(43),
  activationToken: 'A'.repeat(43),
  email: 'recepce@hotel-e2e.test',
  password: 'Dlouhe portalove heslo 2026',
  code: '123456',
};
const user = { id: randomUUID(), email: STUB.email, displayName: 'Recepce E2E' };
/** Other accounts (a session gets one when `nextAccount` names it before its sign-in). */
const otherUsers = {
  second: { id: randomUUID(), email: 'druhy@hotel-e2e.test', displayName: 'Druhý účet E2E' },
  third: { id: randomUUID(), email: 'treti@hotel-e2e.test', displayName: 'Třetí účet E2E' },
};
const sessionUsers = new Map();
/** Packages held open (packageMode 'hold'): their responses, ended by releasePackages. */
const heldPackages = [];
const hotel = {
  id: randomUUID(),
  code: 'H-000901',
  name: 'Hotel Portál E2E',
  addressLine1: 'Portálová 1',
  addressLine2: null,
  postalCode: '779 00',
  city: 'Olomouc',
  countryCode: 'CZ',
};
/** A second hotel of the same account, granted only with `state.secondHotel` (the switcher). */
const secondHotel = { ...hotel, id: randomUUID(), code: 'H-000902', name: 'Hotel Druhý E2E' };
/** A hotel of another account: never reachable from this session. */
export const FOREIGN_HOTEL_ID = randomUUID();
const freshProfile = () => ({
  addressLine1: hotel.addressLine1,
  addressLine2: null,
  postalCode: hotel.postalCode,
  city: hotel.city,
  contactName: 'Marie Recepční',
  contactPhone: '+420 585 000 111',
  contactEmail: 'recepce@hotel-e2e.test',
  receivingContactName: null,
  receivingContactPhone: null,
  receivingContactEmail: null,
  deliveryNote: null,
});
const fingerprint = (fields) =>
  createHash('sha256')
    .update(JSON.stringify([hotel.id, ...Object.values(fields)]))
    .digest('hex');
const profileView = (fields) => ({
  id: hotel.id,
  name: hotel.name,
  countryCode: hotel.countryCode,
  address: {
    addressLine1: fields.addressLine1,
    addressLine2: fields.addressLine2,
    postalCode: fields.postalCode,
    city: fields.city,
  },
  contact: { name: fields.contactName, phone: fields.contactPhone, email: fields.contactEmail },
  receiving: {
    contactName: fields.receivingContactName,
    contactPhone: fields.receivingContactPhone,
    contactEmail: fields.receivingContactEmail,
    deliveryNote: fields.deliveryNote,
  },
  fingerprint: fingerprint(fields),
});
const invoice = (n, over = {}) => ({
  id: randomUUID(),
  number: `T2026-0000${n}`,
  kind: 'TEST',
  issuedOn: '2026-10-01',
  dueOn: '2026-10-15',
  periodMonth: '2026-09',
  total: '12500.00',
  currency: 'CZK',
  hotels: [{ id: hotel.id, code: hotel.code, name: hotel.name }],
  paymentState: 'UNPAID',
  paid: '0.00',
  remaining: '12500.00',
  cancelled: false,
  ...over,
});
const invoices = [
  invoice(1, { paymentState: 'PAID', paid: '12500.00', remaining: '0.00' }),
  invoice(2),
];
const pdf = Buffer.from('%PDF-1.4\n% synthetic portal e2e invoice\n%%EOF\n');
const contractPdf = Buffer.from('%PDF-1.4\n% synthetic signed contract\n%%EOF\n');
/** A signed original of the hotel (the core offers only signed ones). */
export const CONTRACT = {
  id: randomUUID(),
  signedOn: '2026-10-15',
  startOn: '2026-11-01',
  byteSize: contractPdf.length,
};
const delivery = (code, state, shipDate, over = {}) => ({
  code,
  state,
  shipDate,
  fromPlan: false,
  lines: [{ product: 'Mýdlo na ruce AYVO 330 ml', crates: 2, bottles: 80 }],
  handedOverAt: null,
  deliveredAt: null,
  ...over,
});
/** The hotel's deliveries (synthetic): one of each group's states. */
export const DELIVERIES = {
  planned: [
    delivery('OR-000910', 'PREPARED', '2026-11-12'),
    delivery('OR-000911', 'PLANNED', '2026-11-20', { fromPlan: true }),
  ],
  inProgress: [
    delivery('OR-000909', 'IN_TRANSIT', '2026-11-09', {
      handedOverAt: '2026-11-09T08:15:00.000Z',
    }),
  ],
  upcoming: [
    { shipDate: '2026-12-05', lines: [{ product: 'Mýdlo na ruce AYVO 330 ml', crates: 2 }] },
    { shipDate: '2026-12-20', lines: [{ product: 'Mýdlo na ruce AYVO 330 ml', crates: 2 }] },
  ],
  delivered: [
    delivery('OR-000905', 'DELIVERED', '2026-10-28', {
      handedOverAt: '2026-10-28T07:40:00.000Z',
      deliveredAt: '2026-10-29T10:05:00.000Z',
    }),
  ],
};

/** A calendar day `n` days from today in Prague (YYYY-MM-DD). */
const dayFromToday = (n) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague' }).format(
    new Date(Date.now() + n * 86_400_000),
  );
/**
 * Three hotels as on the DEV preview (`state.fleet`, owner 2026-11-11): ABC with four planned
 * orders and four days of its supply plan; Bellevue with one order being prepared; a guest house
 * with nothing at all.
 */
const fleetHotel = (code, name, addressLine1, postalCode, city) => ({
  ...hotel,
  id: randomUUID(),
  code,
  name,
  addressLine1,
  postalCode,
  city,
});
const FLEET = [
  fleetHotel('H-000941', 'Hotel ABC (syntetický)', 'Masarykova 12', '602 00', 'Brno'),
  fleetHotel('H-000942', 'Hotel Bellevue (syntetický)', 'Nábřeží 4', '779 00', 'Olomouc'),
  fleetHotel('H-000943', 'Penzion U Lípy (syntetický)', 'Lipová 9', '370 01', 'České Budějovice'),
];
const soap = [{ product: 'Tekuté mýdlo na ruce 330 ml', crates: 1, bottles: 40 }];
const FLEET_DELIVERIES = {
  [FLEET[0].id]: {
    planned: [
      delivery('ORD-000001', 'PLANNED', dayFromToday(2), { lines: soap }),
      delivery('ORD-000002', 'PLANNED', dayFromToday(6), {
        lines: [...soap, { product: 'Sprchový gel 330 ml', crates: 1, bottles: 40 }],
      }),
      delivery('ORD-000003', 'PLANNED', dayFromToday(9), { fromPlan: true, lines: soap }),
      delivery('ORD-000004', 'PLANNED', dayFromToday(13), { lines: soap }),
    ],
    inProgress: [],
    delivered: [],
    upcoming: [24, 39, 54, 59].map((n) => ({
      shipDate: dayFromToday(n),
      lines: [{ product: 'Tekuté mýdlo na ruce 330 ml', crates: 2 }],
    })),
  },
  [FLEET[1].id]: {
    planned: [delivery('ORD-000005', 'PREPARED', dayFromToday(1), { lines: soap })],
    inProgress: [],
    delivered: [],
    upcoming: [],
  },
  [FLEET[2].id]: { planned: [], inProgress: [], delivered: [], upcoming: [] },
};
const fleetOf = (id) => (state.fleet ? FLEET.find((h) => h.id === id) : undefined);
/** Another hotel's signed contract: never reachable from this session. */
export const FOREIGN_CONTRACT_ID = randomUUID();
/** An empty but valid ZIP (end of central directory only). */
const zipBytes = Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]);

const state = {
  financeDown: false,
  /** 'ok' | 'empty' (no invoice issued to the session yet). */
  invoicesMode: 'ok',
  /** 'ok' | 'down' (503) | 'lost' (the session is ended, then the answer is lost). */
  logoutMode: 'ok',
  /** 'ok' | 'oversize' (Content-Length over 10 MB) | 'disposition' (an unexpected header). */
  pdfMode: 'ok',
  lastClient: null,
  coreCalls: 0,
  sessions: new Set(),
  pending: new Map(),
  /** The hotel's stored profile; `profileGrant: false` = the grant on it was revoked. */
  profile: freshProfile(),
  profileGrant: true,
  profileSaves: 0,
  lastProfileBody: null,
  /** 'ok' | 'none' (no signed contract yet) | 'down' (the core does not answer the list). */
  contractsMode: 'ok',
  /** 'ok' | 'empty' (NO_INVOICES) | 'large' (PACKAGE_TOO_LARGE). */
  packageMode: 'ok',
  lastPackageQuery: null,
  /** 'ok' | 'none' | 'plan-only' (only upcoming plan days) | 'late' (a past ship day) | 'down'. */
  deliveriesMode: 'ok',
  /** The account also manages a second hotel (two hotels in its grant). */
  secondHotel: false,
  /** The account's grant opens its hotel for invoices only (no operations: no ESG). */
  invoicesOnly: false,
  /** ESG: 'ok' | 'undocumented' (no documented fill: not available) | 'down' (503). */
  esg: 'ok',
  /** The account manages the three hotels of the DEV preview (FLEET). */
  fleet: false,
  /** With `fleet`: true = the third hotel's deliveries are unavailable; 'all' = every hotel's. */
  fleetDown: false,
  /** With `fleet`: no hotel has an order or a plan day. */
  fleetEmpty: false,
};

const send = (res, status, body, schema) => {
  const value = schema ? schema.parse(body) : body;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(value));
};
const refuse = (res, status, code) =>
  send(res, status, { statusCode: status, code, message: code });
const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data ? JSON.parse(data) : {}));
  });
const authorized = (req, token) => req.headers.authorization === `Bearer ${token}`;
const session = (req) => {
  const s = req.headers['x-ayvo-portal-session'];
  return typeof s === 'string' && state.sessions.has(s) ? s : null;
};

async function core(req, res, path) {
  state.coreCalls++;
  if (!authorized(req, STUB.coreToken)) return refuse(res, 401, 'SERVICE_UNAUTHENTICATED');
  if (req.method === 'POST' && path.startsWith('auth/')) {
    const body = await readBody(req);
    state.lastClient = body.client ?? null;
    // The core's own CSRF check of the forwarded browser request.
    if (body.client?.origin !== STUB.portalOrigin) return refuse(res, 403, 'CSRF_REJECTED');
    const step = path.slice('auth/'.length);
    if (step === 'password') {
      if (body.email !== STUB.email || body.password !== STUB.password)
        return refuse(res, 401, 'INVALID_LOGIN');
      const challenge = randomUUID();
      state.pending.set(challenge, 'LOGIN');
      return send(
        res,
        200,
        { step: 'MFA', challenge, maxAgeSeconds: 300 },
        portalChallengeStepSchema,
      );
    }
    if (step === 'activate') {
      if (body.token !== STUB.activationToken) return refuse(res, 400, 'INVALID_LINK');
      const challenge = randomUUID();
      state.pending.set(challenge, 'ENROLL');
      return send(
        res,
        200,
        {
          step: 'ENROLL_MFA',
          challenge,
          maxAgeSeconds: 900,
          qrDataUrl:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          setupKey: 'JBSWY3DPEHPK3PXP',
        },
        portalChallengeStepSchema,
      );
    }
    if (step === 'mfa') {
      const kind = state.pending.get(body.challenge);
      if (!kind || body.code !== STUB.code) return refuse(res, 401, 'INVALID_MFA');
      state.pending.delete(body.challenge);
      const token = randomUUID();
      state.sessions.add(token);
      sessionUsers.set(token, otherUsers[state.nextAccount] ?? user);
      state.nextAccount = null;
      return send(
        res,
        200,
        {
          step: 'DONE',
          session: token,
          maxAgeSeconds: 3600,
          ...(kind === 'ENROLL' ? { recoveryCodes: ['aaaa-bbbb-cccc', 'dddd-eeee-ffff'] } : {}),
        },
        portalMfaResultSchema,
      );
    }
    if (step === 'logout') {
      if (state.logoutMode === 'down') return refuse(res, 503, 'PORTAL_BUSY');
      const s = session(req);
      if (s) state.sessions.delete(s);
      if (state.logoutMode === 'lost') {
        req.socket.destroy();
        return;
      }
      res.writeHead(204).end();
      return;
    }
    return refuse(res, 404, 'NOT_FOUND');
  }
  const s = session(req);
  if (!s) return refuse(res, 401, 'UNAUTHENTICATED');
  if (path === 'session')
    return send(
      res,
      200,
      {
        user: sessionUsers.get(s) ?? user,
        idleExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        absoluteExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        grants: [
          {
            id: randomUUID(),
            payerCustomerId: randomUUID(),
            hotelIds: state.fleet
              ? FLEET.map((h) => h.id)
              : state.secondHotel
                ? [hotel.id, secondHotel.id]
                : [hotel.id],
          },
        ],
      },
      portalSessionViewSchema,
    );
  if (path === 'hotels')
    return send(
      res,
      200,
      (state.invoicesOnly
        ? []
        : state.fleet
          ? FLEET
          : state.secondHotel
            ? [hotel, secondHotel]
            : [hotel]
      ).map((h) => portalHotelSchema.parse(h)),
    );
  if (path === 'esg' || path.startsWith('esg?')) {
    // The ESG read model of the one grant (synthetic figures; the real rules are in the API suite).
    const q = new URL(req.url, 'http://stub').searchParams;
    if (state.esg === 'down') return refuse(res, 503, 'PORTAL_BUSY');
    const undocumented = state.esg === 'undocumented';
    const figures = {
      delivered: { crates: 2, occurrences: 4 },
      deliveredLiquid: undocumented
        ? { litres: null, occurrences: 0, unconverted: [], withoutFillLedger: 4 }
        : { litres: '1.32', occurrences: 4, unconverted: [], withoutFillLedger: 0 },
      reuse: undocumented
        ? { occurrences: null, litres: null, litresOccurrences: 0, firstFill: 0, undocumented: 4 }
        : { occurrences: 2, litres: '0.66', litresOccurrences: 2, firstFill: 2, undocumented: 0 },
      completedCyclesInPeriod: 2,
      cohortReturnedSoFar: { returned: 2, delivered: 4 },
      excluded: [],
    };
    return send(
      res,
      200,
      {
        grantId: q.get('grantId'),
        from: q.get('from'),
        to: q.get('to'),
        asOf: new Date().toISOString(),
        hotels: [
          {
            hotelId: hotel.id,
            name: hotel.name,
            status: 'INCLUDED',
            window: {
              from: new Date(Date.now() - 86_400_000).toISOString(),
              to: new Date().toISOString(),
            },
            figures,
          },
        ],
        total: { hotels: { included: 1, notOperational: 0 }, figures },
        unavailable: [
          { metric: 'consumption', reason: 'NO_DATA' },
          { metric: 'plasticSaved', reason: 'NO_METHOD' },
          { metric: 'co2e', reason: 'NO_METHOD' },
          { metric: 'returnRate', reason: 'COHORT_OPEN' },
        ],
      },
      portalEsgSchema,
    );
  }
  if (path === `hotels/${hotel.id}`) return send(res, 200, hotel, portalHotelSchema);
  const fleetDetail = path.match(/^hotels\/([^/]+)$/);
  if (fleetDetail && fleetOf(fleetDetail[1]))
    return send(res, 200, fleetOf(fleetDetail[1]), portalHotelSchema);
  const deliveriesMatch = path.match(/^hotels\/([^/]+)\/deliveries$/);
  if (deliveriesMatch && fleetOf(deliveriesMatch[1])) {
    // `fleetDown`: the guest house's deliveries do not answer (one part of the account).
    if (
      (state.fleetDown === true && deliveriesMatch[1] === FLEET[2].id) ||
      state.fleetDown === 'all'
    ) {
      req.socket.destroy();
      return;
    }
    const none = { planned: [], inProgress: [], delivered: [], upcoming: [] };
    return send(
      res,
      200,
      state.fleetEmpty ? none : FLEET_DELIVERIES[deliveriesMatch[1]],
      portalDeliveriesSchema,
    );
  }
  if (deliveriesMatch) {
    if (deliveriesMatch[1] !== hotel.id || !state.profileGrant)
      return refuse(res, 404, 'HOTEL_NOT_FOUND');
    if (state.deliveriesMode === 'down') {
      req.socket.destroy();
      return;
    }
    const value =
      state.deliveriesMode === 'none'
        ? { planned: [], inProgress: [], delivered: [], upcoming: [] }
        : state.deliveriesMode === 'plan-only'
          ? { planned: [], inProgress: [], delivered: [], upcoming: DELIVERIES.upcoming }
          : state.deliveriesMode === 'late'
            ? {
                // A planned order whose ship day has passed (not dispatched yet).
                planned: [delivery('OR-000912', 'PLANNED', '2020-01-06')],
                inProgress: [],
                delivered: [],
                upcoming: [],
              }
            : DELIVERIES;
    return send(res, 200, value, portalDeliveriesSchema);
  }
  const contractsMatch = path.match(/^hotels\/([^/]+)\/contracts$/);
  if (contractsMatch && fleetOf(contractsMatch[1])) return send(res, 200, []);
  if (contractsMatch) {
    if (contractsMatch[1] !== hotel.id || !state.profileGrant)
      return refuse(res, 404, 'HOTEL_NOT_FOUND');
    if (state.contractsMode === 'down') {
      req.socket.destroy();
      return;
    }
    const list = state.contractsMode === 'none' ? [] : [CONTRACT];
    return send(
      res,
      200,
      list.map((c) => portalContractSchema.parse(c)),
    );
  }
  const contractPdfMatch = path.match(/^contracts\/([^/]+)\/pdf$/);
  if (contractPdfMatch) {
    if (contractPdfMatch[1] !== CONTRACT.id || !state.profileGrant)
      return refuse(res, 404, 'CONTRACT_NOT_FOUND');
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-length': String(contractPdf.length),
      'content-disposition': `attachment; filename="AYVO-smlouva-${CONTRACT.signedOn}.pdf"`,
      'cache-control': 'private, no-store',
    });
    res.end(contractPdf);
    return;
  }
  const profileMatch = path.match(/^hotels\/([^/]+)\/profile$/);
  const fleetProfile = profileMatch && req.method === 'GET' && fleetOf(profileMatch[1]);
  if (fleetProfile)
    return send(
      res,
      200,
      {
        ...profileView({
          ...state.profile,
          addressLine1: fleetProfile.addressLine1,
          postalCode: fleetProfile.postalCode,
          city: fleetProfile.city,
        }),
        id: fleetProfile.id,
        name: fleetProfile.name,
      },
      portalHotelProfileSchema,
    );
  if (profileMatch) {
    const granted = profileMatch[1] === hotel.id && state.profileGrant;
    if (req.method === 'GET') {
      if (!granted) return refuse(res, 404, 'HOTEL_NOT_FOUND');
      return send(res, 200, profileView(state.profile), portalHotelProfileSchema);
    }
    const raw = await readBody(req);
    state.lastProfileBody = raw;
    const parsed = portalHotelProfileRequestSchema.safeParse(raw);
    if (!parsed.success) return refuse(res, 400, 'VALIDATION');
    // The core's own CSRF check of the forwarded browser request.
    if (parsed.data.client.origin !== STUB.portalOrigin) return refuse(res, 403, 'CSRF_REJECTED');
    if (!granted) return refuse(res, 404, 'HOTEL_NOT_FOUND');
    if (parsed.data.expected !== fingerprint(state.profile))
      return refuse(res, 409, 'PROFILE_STALE');
    state.profile = { ...parsed.data.profile };
    state.profileSaves++;
    return send(res, 200, profileView(state.profile), portalHotelProfileSchema);
  }
  if (path.startsWith('hotels/')) return refuse(res, 404, 'HOTEL_NOT_FOUND');
  return refuse(res, 404, 'NOT_FOUND');
}

function finance(req, res, path) {
  if (state.financeDown) {
    req.socket.destroy();
    return;
  }
  if (!authorized(req, STUB.financeToken)) return refuse(res, 401, 'SERVICE_UNAUTHENTICATED');
  if (!session(req)) return refuse(res, 401, 'UNAUTHENTICATED');
  const [base, id, pdfPart] = path.split('?')[0].split('/');
  if (base !== 'invoices') return refuse(res, 404, 'NOT_FOUND');
  if (id === 'package') {
    const q = new URLSearchParams(path.split('?')[1] ?? '');
    state.lastPackageQuery = Object.fromEntries(q);
    state.packageRequests = (state.packageRequests ?? 0) + 1;
    if (!/^\d{4}-\d{2}$/.test(q.get('from') ?? '') || !/^\d{4}-\d{2}$/.test(q.get('to') ?? ''))
      return refuse(res, 400, 'VALIDATION');
    if (state.packageMode === 'empty') return refuse(res, 404, 'NO_INVOICES');
    if (state.packageMode === 'large') return refuse(res, 422, 'PACKAGE_TOO_LARGE');
    if (state.packageMode === 'big') {
      // 2 MB at once (a fast client): its slot is still held for 2 MB / the hold rate.
      const body = Buffer.concat([zipBytes, Buffer.alloc(2_000_000 - zipBytes.length)]);
      res.writeHead(200, {
        'content-type': 'application/zip',
        'content-length': String(body.length),
        'content-disposition': `attachment; filename="AYVO-faktury-${q.get('from')}-${q.get('to')}.zip"`,
        'cache-control': 'private, no-store',
      });
      res.end(body);
      return;
    }
    if (state.packageMode === 'hold') {
      // A package whose client reads slowly: headers and its first bytes now, the rest only on
      // releasePackages — portal-web holds the package's slot meanwhile.
      const body = Buffer.concat([zipBytes, Buffer.alloc(64 * 1024)]);
      res.writeHead(200, {
        'content-type': 'application/zip',
        'content-length': String(body.length),
        'content-disposition': `attachment; filename="AYVO-faktury-${q.get('from')}-${q.get('to')}.zip"`,
        'cache-control': 'private, no-store',
      });
      res.write(body.subarray(0, 1024));
      heldPackages.push(() => res.end(body.subarray(1024)));
      return;
    }
    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-length': String(zipBytes.length),
      'content-disposition': `attachment; filename="AYVO-faktury-${q.get('from')}-${q.get('to')}.zip"`,
      'cache-control': 'private, no-store',
    });
    res.end(zipBytes);
    return;
  }
  if (!id)
    return send(
      res,
      200,
      state.invoicesMode === 'empty'
        ? { items: [], total: 0, page: 1, pageSize: 20 }
        : { items: invoices, total: invoices.length, page: 1, pageSize: 20 },
      portalInvoicePageSchema,
    );
  const found = invoices.find((i) => i.id === id);
  if (!found) return refuse(res, 404, 'INVOICE_NOT_FOUND');
  if (pdfPart === 'pdf') {
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-length':
        state.pdfMode === 'oversize' ? String(11 * 1024 * 1024) : String(pdf.length),
      'content-disposition':
        state.pdfMode === 'disposition'
          ? 'inline; filename="../../evil.html"'
          : `attachment; filename="${found.number}.pdf"`,
      'cache-control': 'private, no-store',
    });
    res.end(pdf);
    return;
  }
  return send(res, 200, found, portalInvoiceSchema);
}

const CORE = '/api/internal/v1/portal/';
export function startStubs(corePort = 4301, financePort = 4311) {
  const control = async (req, res) => {
    if (req.url === '/__state')
      return send(res, 200, {
        lastClient: state.lastClient,
        coreCalls: state.coreCalls,
        sessions: state.sessions.size,
        profile: state.profile,
        profileSaves: state.profileSaves,
        lastPackageQuery: state.lastPackageQuery,
        heldPackages: heldPackages.length,
        packageRequests: state.packageRequests ?? 0,
        lastProfileBody: state.lastProfileBody,
        foreignHotelId: FOREIGN_HOTEL_ID,
        contract: CONTRACT,
        foreignContractId: FOREIGN_CONTRACT_ID,
        hotelId: hotel.id,
        secondHotelId: secondHotel.id,
        fleetIds: FLEET.map((h) => h.id),
        invoices,
      });
    if (req.url === '/__control') {
      const body = await readBody(req);
      if (body.resetProfile) {
        state.profile = freshProfile();
        state.profileGrant = true;
        state.contractsMode = 'ok';
        state.deliveriesMode = 'ok';
        delete body.resetProfile;
      }
      if (body.releasePackages) {
        for (const end of heldPackages.splice(0)) end();
        delete body.releasePackages;
      }
      if (body.touchProfile) {
        // Another account saved meanwhile.
        state.profile = { ...state.profile, city: `${state.profile.city}-jinde` };
        delete body.touchProfile;
      }
      Object.assign(state, body);
      return send(res, 200, { ok: true });
    }
    return false;
  };
  const coreServer = createServer(async (req, res) => {
    if ((await control(req, res)) !== false) return;
    if (!req.url?.startsWith(CORE)) return refuse(res, 404, 'NOT_FOUND');
    await core(req, res, req.url.slice(CORE.length));
  }).listen(corePort, '127.0.0.1');
  const financeServer = createServer((req, res) => {
    if (!req.url?.startsWith(CORE)) return refuse(res, 404, 'NOT_FOUND');
    finance(req, res, req.url.slice(CORE.length));
  }).listen(financePort, '127.0.0.1');
  return { coreServer, financeServer };
}

if (import.meta.url === `file://${process.argv[1]}`) startStubs();
