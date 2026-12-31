import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type { InvoiceDetail, TestRunPlan, TestRunPreview, TestRunResult } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupFinanceDatabase } from '../src/finance/db-setup.js';
import { documentAmount } from '../src/finance/invoice-pdf.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import {
  createFinanceTestApp,
  financeDatabaseUrl,
  type FinanceTestApp,
} from './support/finance-app.js';
import { agreement, hotel, payer } from './support/finance-portal.js';
import { openPdf, pageText } from './support/pdf-inspect.js';
import { adminDatabaseUrl, hasDatabase } from './support/test-app.js';

/**
 * EVIDENCE (doc 074 §9): a real TEST issue of HOTEL billing on today's code, in a Finance database
 * of its own, through the official routes only. It changes no business logic and proves nothing
 * for facilities or beds (FC / BED wait for the approved schema), nor any live invoicing.
 *
 * - Isolated is the FINANCE database: it is created, set up (the deployment's role setup) and
 *   migrated (as the schema owner, `prisma migrate deploy`) here, and dropped at the end. The
 *   Finance schema of the run's test database is never written: the issuer, its accounts and the
 *   run settings are one per installation, and other test files expect them empty.
 * - The hotels are created in the core of this test run (its throw-away test database, read by
 *   Finance over the real HTTP contract). Nothing touches the shared DEV or PROD.
 * - Issuer, account, default account, run settings, payer, hotels and agreements are made by the
 *   admin routes; invoices only by `POST invoices/test` and `POST invoices/test-run`. No fixture
 *   with triggers off, no SQL write, no mail (nothing is sent; issuing never sends), no carrier,
 *   no bank. Synthetic data only.
 * - For every invoice the preview item, the API detail, the stored lines and the PDF are
 *   compared. In the PDF each billed row is read on its own, by position and across pages:
 *   description (service, month, hotel), rooms with "pok.", unit price and amount.
 * - Every test runs on its own (counts are increments, months are its own).
 */
const apiRoot = resolve(import.meta.dirname, '..');
const B = '/api/admin/finance/billing';
const I = '/api/admin/finance/issuer';
const INV = '/api/admin/finance/invoices';

const withDb = (url: string, db: string) =>
  Object.assign(new URL(url), { pathname: `/${db}` }).toString();
const withRole = (url: string, role: string, password: string) =>
  Object.assign(new URL(url), { username: role, password }).toString();
const plain = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
const cs = (amount: string) => plain(documentAmount('cs', amount));
const cents = (s: string) => BigInt(s.replace('.', ''));
const money = (c: bigint) => `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;

type Item = TestRunPreview['items'][number];
const lineOf = (i: Item) => ({
  agreementCode: i.agreementCode,
  agreementRevision: i.agreementRevision!,
  customerVersion: i.customer!.version,
  priceListVersionId: i.price.priceListVersionId,
  unitPrice: i.price.perRoomMonth!,
  billedRooms: i.billedRooms!,
});

describe.skipIf(!hasDatabase)('isolated TEST issue of hotel billing (doc 074 §9)', () => {
  const suffix = randomBytes(5).toString('hex');
  const dbName = `ayvo_finiso_${suffix}`;
  const roles = {
    ownerRole: `ayvo_finiso_${suffix}_owner`,
    ownerPassword: randomBytes(24).toString('hex'),
    runtimeRole: `ayvo_finiso_${suffix}`,
    runtimePassword: randomBytes(24).toString('hex'),
    runtimeConnections: 20,
  };
  let server: PrismaClient;
  let f: FinanceTestApp;
  let payerId = '';
  const hotels: { id: string; code: string; name: string; agreement: string }[] = [];

  const preview = async (month: string) =>
    (await f.get(`${INV}/test-run/preview?month=${month}`).expect(200)).body as TestRunPreview;
  const items = async (month: string, codes: string[]) => {
    const all = (await preview(month)).items;
    return codes.map((c) => all.find((i) => i.agreementCode === c)!);
  };
  const detail = async (number: string) =>
    (await f.get(`${INV}/${number}`).expect(200)).body as InvoiceDetail;
  /** The PDF: its full text and its billed rows, each read on its own row (all pages). */
  const pdfOf = async (number: string) => {
    const res = await f
      .get(`${INV}/${number}/pdf`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const pdf = await openPdf(res.body as Buffer);
    const pages: string[] = [];
    const rows: { description: string; quantity: string; unitPrice: string; amount: string }[] = [];
    for (let p = 1; p <= pdf.pageCount; p++) {
      pages.push(plain(await pageText(pdf, p)));
      const cells = (await (await pdf.pdf.getPage(p)).getTextContent()).items
        .filter((i) => 'str' in i && i.str.trim() !== '')
        .map((i) => {
          const t = i as { str: string; transform: number[]; width: number };
          return { str: plain(t.str).trim(), x: t.transform[4]!, y: t.transform[5]!, w: t.width };
        });
      // A billed row is anchored by its quantity cell ("<n> pok."); the price and the amount are
      // on the same line to its right; the description starts on that line to its left and may
      // wrap onto the lines below (never into the next row).
      const anchors = cells.filter((c) => /^\d+ pok\.$/.test(c.str)).sort((a, b) => b.y - a.y);
      for (const [n, q] of anchors.entries()) {
        const below = anchors[n + 1]?.y ?? q.y - 30;
        const right = cells
          .filter((c) => Math.abs(c.y - q.y) < 1 && c.x > q.x)
          .sort((a, b) => a.x - b.x);
        rows.push({
          description: cells
            .filter((c) => c.x + c.w <= q.x && c.y <= q.y + 1 && c.y > Math.max(below, q.y - 30))
            .sort((a, b) => b.y - a.y || a.x - b.x)
            .map((c) => c.str)
            .join(' '),
          quantity: q.str,
          unitPrice: right[0]?.str ?? '',
          amount: right[1]?.str ?? '',
        });
      }
    }
    return { text: pages.join(' '), rows, pageCount: pdf.pageCount };
  };
  const storedLines = (number: string) =>
    f.prisma.invoiceLine.findMany({
      where: { invoice: { number } },
      orderBy: { lineNo: 'asc' },
      select: {
        lineNo: true,
        hotelCode: true,
        billedRooms: true,
        unitPrice: true,
        amount: true,
        agreement: { select: { code: true } },
      },
    });
  const invoiceCount = () => f.prisma.invoice.count();

  /**
   * The preview items, the API detail, the stored lines and the PDF of one invoice say the same:
   * per billed row its service, month and hotel, rooms (unit "pok."), unit price and amount
   * together on that row, and the total.
   */
  async function sameEverywhere(number: string, month: string, shown: Item[]) {
    const d = await detail(number);
    const stored = await storedLines(number);
    const { text, rows, pageCount } = await pdfOf(number);
    const expected = shown.map((i, n) => ({
      lineNo: n + 1,
      agreementCode: i.agreementCode,
      hotel: i.hotel,
      billedRooms: i.billedRooms!,
      unitPrice: i.price.perRoomMonth!,
      amount: i.amount!,
    }));
    const total = money(expected.reduce((s, l) => s + cents(l.amount), 0n));
    expect(d.lines).toEqual(expected);
    expect(d.total).toBe(total);
    expect(d.payment.amount).toBe(total);
    expect(
      stored.map((l) => ({
        lineNo: l.lineNo,
        agreementCode: l.agreement.code,
        hotelCode: l.hotelCode,
        billedRooms: l.billedRooms,
        unitPrice: l.unitPrice.toFixed(2),
        amount: l.amount.toFixed(2),
      })),
    ).toEqual(
      expected.map((l) => ({
        lineNo: l.lineNo,
        agreementCode: l.agreementCode,
        hotelCode: l.hotel.code,
        billedRooms: l.billedRooms,
        unitPrice: l.unitPrice,
        amount: l.amount,
      })),
    );
    // Row by row, in order, on whichever page: nothing printed in another unit or another row.
    expect(rows).toEqual(
      expected.map((l) => ({
        description: `Služba AYVO ${month.slice(5)}/${month.slice(0, 4)} – ${l.hotel.name}`,
        quantity: `${l.billedRooms} pok.`,
        unitPrice: cs(l.unitPrice),
        amount: cs(l.amount),
      })),
    );
    expect(text.match(/\d pok\./g)?.length).toBe(expected.length);
    expect(text).toContain(`${cs(total)} CZK`);
    expect(text).toContain(number);
    return { d, total, pageCount };
  }

  async function addHotel(name: string, billedRooms: number, price: string) {
    const h = await hotel(f, name);
    const a = await agreement(f, payerId, h.id, {
      effectiveFrom: '2032-01',
      validFrom: '2032-01-01',
      billedRooms,
      ownPricePerRoomMonth: price,
    });
    hotels.push({ ...h, agreement: a.code });
    return a.code;
  }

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
      finance: {
        FINANCE_DATABASE_URL: withRole(isoUrl, roles.runtimeRole, roles.runtimePassword),
      },
    });

    // Our company, its CZK account and the default account: official routes, synthetic values.
    expect(
      (
        await f.post(`${I}/versions`).send({
          requestId: randomUUID(),
          expectedVersion: 0,
          issuer: {
            legalName: 'Syntetický vystavitel s.r.o.',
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
          reason: 'Izolovaný test (doc 074 §9)',
        })
      ).status,
    ).toBe(201);
    const account = await f.post(`${I}/bank-accounts`).send({
      requestId: randomUUID(),
      account: {
        label: 'Syntetický účet CZK',
        currency: 'CZK',
        accountPrefix: '19',
        accountNumber: '2000145399',
        bankCode: '0800',
        iban: 'CZ65 0800 0000 1920 0014 5399',
        bic: 'GIBACZPX',
      },
      reason: 'Izolovaný test (doc 074 §9)',
    });
    expect(account.status, JSON.stringify(account.body)).toBe(201);
    const chosen = await f.post(`${I}/default-accounts`).send({
      requestId: randomUUID(),
      currency: 'CZK',
      accountCode: (account.body as { accounts: { code: string }[] }).accounts.at(-1)!.code,
      expectedRevision: null,
      reason: 'Izolovaný test (doc 074 §9)',
    });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(201);

    payerId = (await payer(f, 'Syntetický plátce')).id;
    // HT A: 100 rooms × 350.00; HT B: 80 rooms × 420.00 (same payer, from 2032-01).
    await addHotel(`Syntetický hotel A ${suffix}`, 100, '350.00');
    await addHotel(`Syntetický hotel B ${suffix}`, 80, '420.00');
  }, 120_000);

  afterAll(async () => {
    await f?.close();
    if (server) {
      await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      for (const role of [roles.runtimeRole, roles.ownerRole])
        await server.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
      // Nothing of this file stays behind.
      const [left] = await server.$queryRaw<{ dbs: number; roles: number }[]>`
        SELECT (SELECT count(*)::int FROM pg_database WHERE datname = ${dbName}) AS dbs,
               (SELECT count(*)::int FROM pg_roles WHERE rolname LIKE ${`ayvo_finiso_${suffix}%`}) AS roles`;
      await server.$disconnect();
      expect(left).toEqual({ dbs: 0, roles: 0 });
    }
  });

  it('runs on its own Finance database, never on the shared one', async () => {
    const [row] = await f.prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(row?.db).toBe(dbName);
    expect(new URL(financeDatabaseUrl!).pathname).not.toBe(`/${dbName}`);
  });

  it('single invoice: preview = detail = stored line = PDF (100 pok. × 350,00 = 35 000,00)', async () => {
    const [a] = await items('2032-01', [hotels[0]!.agreement]);
    expect(a).toMatchObject({ state: 'READY', billedRooms: 100, amount: '35000.00' });
    const before = await invoiceCount();
    const body = { requestId: randomUUID(), month: '2032-01', lines: [lineOf(a!)] };
    const res = await f.post(`${INV}/test`).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const issued = res.body as InvoiceDetail;
    const { total } = await sameEverywhere(issued.number, '2032-01', [a!]);
    expect(total).toBe('35000.00');
    expect(await f.prisma.invoice.count({ where: { number: issued.number } })).toBe(1);

    // The identical request again: the same invoice, nothing new.
    const replay = await f.post(`${INV}/test`).send(body);
    expect([replay.status, (replay.body as InvoiceDetail).number]).toEqual([201, issued.number]);
    expect(await invoiceCount()).toBe(before + 1);
    // The same requestId with another payload is refused.
    const reused = await f.post(`${INV}/test`).send({ ...body, month: '2032-02' });
    expect([reused.status, reused.body.code]).toEqual([409, 'IDEMPOTENCY_CONFLICT']);
    // A new request for the month already invoiced: refused, and the preview names the invoice.
    const again = await f.post(`${INV}/test`).send({ ...body, requestId: randomUUID() });
    expect([again.status, again.body.code]).toEqual([409, 'ALREADY_INVOICED']);
    expect(await invoiceCount()).toBe(before + 1);
    const [shown] = await items('2032-01', [hotels[0]!.agreement]);
    expect(shown).toMatchObject({ state: 'ALREADY_INVOICED', invoiceNumber: issued.number });
  });

  it('summary invoice of two hotels of one payer: one invoice, two lines, 68 600,00', async () => {
    const shown = await items('2032-02', [hotels[0]!.agreement, hotels[1]!.agreement]);
    expect(shown.map((i) => [i.state, i.amount])).toEqual([
      ['READY', '35000.00'],
      ['READY', '33600.00'],
    ]);
    const before = await invoiceCount();
    const res = await f
      .post(`${INV}/test`)
      .send({ requestId: randomUUID(), month: '2032-02', lines: shown.map(lineOf) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { total } = await sameEverywhere((res.body as InvoiceDetail).number, '2032-02', shown);
    expect(total).toBe('68600.00');
    expect(await invoiceCount()).toBe(before + 1);
  });

  it('monthly run: the plan by the run settings, one invoice per agreement, replay and repeat', async () => {
    const settings = await f.post(`${B}/run-settings`).send({
      requestId: randomUUID(),
      expectedRevision: null,
      issueDay: 5,
      advanceBilledMonth: 'ISSUE_MONTH',
      arrearsBilledMonth: 'PREVIOUS_MONTH',
      reason: 'Izolovaný test (doc 074 §9)',
    });
    expect(settings.status, JSON.stringify(settings.body)).toBe(201);
    const plan = (await f.get(`${INV}/test-run/plan?issueMonth=2032-04`).expect(200))
      .body as TestRunPlan;
    const arrears = plan.groups.find((g) => g.billingTiming === 'ARREARS')!;
    expect([plan.issuedOn, arrears.billedMonth]).toEqual(['2032-04-05', '2032-03']);

    const shown = await items(
      arrears.billedMonth,
      hotels.slice(0, 2).map((h) => h.agreement),
    );
    const before = await invoiceCount();
    const body = {
      requestId: randomUUID(),
      month: arrears.billedMonth,
      issuedOn: plan.issuedOn!,
      lines: shown.map(lineOf),
    };
    const res = await f.post(`${INV}/test-run`).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const run = res.body as TestRunResult;
    expect(run.invoices.map((i) => i.agreementCode)).toEqual(shown.map((i) => i.agreementCode));
    for (const [n, inv] of run.invoices.entries()) {
      const { d } = await sameEverywhere(inv.number, arrears.billedMonth, [shown[n]!]);
      expect(d.issuedOn).toBe('2032-04-05');
    }
    expect(await invoiceCount()).toBe(before + 2);

    const replay = await f.post(`${INV}/test-run`).send(body);
    expect([replay.status, replay.body]).toEqual([201, run]);
    const again = await f.post(`${INV}/test-run`).send({ ...body, requestId: randomUUID() });
    expect([again.status, again.body.code]).toEqual([409, 'ALREADY_INVOICED']);
    expect(await invoiceCount()).toBe(before + 2);
  });

  it('two different concurrent requests for the same month: exactly one invoice per agreement', async () => {
    // A single invoice of A and a run of A + B at the same time, different request ids.
    const shown = await items(
      '2032-05',
      hotels.slice(0, 2).map((h) => h.agreement),
    );
    const [single, run] = await Promise.all([
      f
        .post(`${INV}/test`)
        .send({ requestId: randomUUID(), month: '2032-05', lines: [lineOf(shown[0]!)] }),
      f.post(`${INV}/test-run`).send({
        requestId: randomUUID(),
        month: '2032-05',
        issuedOn: '2032-06-05',
        lines: shown.map(lineOf),
      }),
    ]);
    const statuses = [single.status, run.status].sort();
    expect(statuses, JSON.stringify([single.body, run.body])).toEqual([201, 409]);
    const loser = single.status === 409 ? single : run;
    expect(loser.body.code).toBe('ALREADY_INVOICED');
    const valid = await f.prisma.invoiceLine.groupBy({
      by: ['agreementId'],
      where: { periodMonth: new Date('2032-05-01T00:00:00.000Z'), invoice: { cancellation: null } },
      _count: true,
    });
    // The run is all or nothing: if it lost, B stays uninvoiced; never A twice.
    expect(valid.every((v) => v._count === 1)).toBe(true);
    expect(valid.length).toBe(single.status === 201 ? 1 : 2);

    // Two different single requests for the same agreement and month at once.
    const [b] = await items('2032-06', [hotels[1]!.agreement]);
    const pair = await Promise.all(
      [0, 1].map(() =>
        f
          .post(`${INV}/test`)
          .send({ requestId: randomUUID(), month: '2032-06', lines: [lineOf(b!)] }),
      ),
    );
    expect(pair.map((r) => r.status).sort(), JSON.stringify(pair.map((r) => r.body))).toEqual([
      201, 409,
    ]);
    expect(pair.find((r) => r.status === 409)!.body.code).toBe('ALREADY_INVOICED');
    expect(
      await f.prisma.invoiceLine.count({
        where: {
          periodMonth: new Date('2032-06-01T00:00:00.000Z'),
          agreement: { code: b!.agreementCode },
        },
      }),
    ).toBe(1);
  });

  it('a summary of 50 agreements of one payer is issued; 51 lines are refused and nothing is issued', async () => {
    // 49 more hotels of the same payer: 51 agreements in all, varied rooms and prices.
    for (let n = 3; n <= 51; n++)
      await addHotel(
        `Syntetický hotel ${String(n).padStart(2, '0')} ${suffix}`,
        10 + n,
        `${200 + n}.${String(n % 100).padStart(2, '0')}`,
      );
    const codes = hotels.map((h) => h.agreement);
    expect(codes).toHaveLength(51);
    const shown = await items('2032-07', codes);
    expect(shown.every((i) => i.state === 'READY')).toBe(true);
    const before = await invoiceCount();

    const tooMany = await f
      .post(`${INV}/test`)
      .send({ requestId: randomUUID(), month: '2032-07', lines: shown.map(lineOf) });
    expect(tooMany.status, JSON.stringify(tooMany.body)).toBe(400);
    expect(await invoiceCount()).toBe(before);
    const tooManyRun = await f.post(`${INV}/test-run`).send({
      requestId: randomUUID(),
      month: '2032-07',
      issuedOn: '2032-08-05',
      lines: shown.map(lineOf),
    });
    expect(tooManyRun.status, JSON.stringify(tooManyRun.body)).toBe(400);
    expect(await invoiceCount()).toBe(before);

    const fifty = shown.slice(0, 50);
    const res = await f
      .post(`${INV}/test`)
      .send({ requestId: randomUUID(), month: '2032-07', lines: fifty.map(lineOf) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { d, total, pageCount } = await sameEverywhere(
      (res.body as InvoiceDetail).number,
      '2032-07',
      fifty,
    );
    expect(pageCount).toBeGreaterThan(1);
    expect(d.lines).toHaveLength(50);
    expect(total).toBe(money(fifty.reduce((s, i) => s + cents(i.amount!), 0n)));
    expect(await invoiceCount()).toBe(before + 1);
    const after = await items('2032-07', codes);
    expect(after.filter((i) => i.state === 'ALREADY_INVOICED')).toHaveLength(50);
    expect(after[50]!.state).toBe('READY');
  }, 180_000);
});
