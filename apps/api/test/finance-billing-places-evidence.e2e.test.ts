import { randomUUID } from 'node:crypto';
import { DOCUMENT_LANGUAGES, type TestRunPreview } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { invoiceTexts } from '../src/finance/invoice-texts.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { agreement, hotel, invoice, newTerms, payer } from './support/finance-portal.js';
import { hasDatabase } from './support/test-app.js';

/**
 * EVIDENCE (owner 2026-12-20, doc 074): the monthly service of every served place is billed the
 * same way, as contracted rooms OR beds × the price per that unit and month. This file documents
 * what main 3a510239 does today and changes nothing. It issues no invoice and touches no issuer or
 * run settings, which are shared by other test files. Fictional data only.
 * The month-already-invoiced case is only a reproduction: its invoice is pre-inserted by the
 * fixture `finance-portal.invoice` (synthetic content, written with triggers off). It does not
 * verify issuing, the PDF or uniqueness; that is doc 074 §9.
 *
 * HOLDS for hotels:
 * - rooms × own price;
 * - the same amount in the preview;
 * - a later change applies only from its month;
 * - a month already invoiced (pre-inserted by the fixture) is shown as such;
 * - missing terms or a zero price block the item, never a silent 0.00.
 *
 * GAP for any other place and for beds:
 * - an agreement exists only for a core hotel (one per hotel);
 * - the terms and invoice lines know rooms only;
 * - every invoice language has a room unit and no bed unit.
 */
describe.skipIf(!hasDatabase)('monthly service billing of places (evidence, today on main)', () => {
  let f: FinanceTestApp;
  let ht: Awaited<ReturnType<typeof hotel>>;
  let payerId = '';
  let code = '';
  const preview = async (month: string) =>
    (await f.get(`/api/admin/finance/invoices/test-run/preview?month=${month}`).expect(200))
      .body as TestRunPreview;
  const item = async (month: string, agreementCode = code) =>
    (await preview(month)).items.find((i) => i.agreementCode === agreementCode);

  beforeAll(async () => {
    f = await createFinanceTestApp();
    payerId = (await payer(f, 'Smyšlený plátce')).id;
    ht = await hotel(f, `Smyšlený hotel ${randomUUID().slice(0, 4)}`);
    // HT: 100 rooms × 350.00 per room and month (own price), from 2031-01 (no other file's month).
    code = (
      await agreement(f, payerId, ht.id, {
        effectiveFrom: '2031-01',
        validFrom: '2031-01-01',
        billedRooms: 100,
        ownPricePerRoomMonth: '350.00',
      })
    ).code;
  });
  afterAll(() => f?.close());

  it('HOLDS: a hotel is billed rooms × its own price; the preview shows exactly that', async () => {
    const i = await item('2031-02');
    expect(i).toMatchObject({
      hotel: { code: ht.code },
      billedRooms: 100,
      price: { source: 'OWN', perRoomMonth: '350.00' },
      amount: '35000.00',
      blockers: [],
    });
  });

  it('HOLDS: a change of the count applies from its month only; earlier months unchanged', async () => {
    await newTerms(f, code, {
      customerId: payerId,
      effectiveFrom: '2031-04',
      validFrom: '2031-01-01',
      billedRooms: 110,
      ownPricePerRoomMonth: '350.00',
      reason: 'Rozšíření od dubna (smyšlené)',
    });
    expect((await item('2031-03'))?.amount).toBe('35000.00');
    expect((await item('2031-04'))?.amount).toBe('38500.00');
  });

  it('HOLDS: a month already invoiced is shown with its invoice, never offered again', async () => {
    const issued = await invoice(f, [code], '2031-02');
    const i = await item('2031-02');
    expect(i).toMatchObject({ state: 'ALREADY_INVOICED', invoiceNumber: issued.number });
  });

  it('HOLDS: a zero price blocks the item instead of a 0.00 invoice', async () => {
    const zero = await hotel(f);
    const z = await agreement(f, payerId, zero.id, {
      effectiveFrom: '2031-01',
      validFrom: '2031-01-01',
      billedRooms: 20,
      ownPricePerRoomMonth: '0.00',
    });
    const i = await item('2031-02', z.code);
    expect(i?.state).toBe('BLOCKED');
    expect(i?.blockers).toContain('ZERO_AMOUNT');
  });

  it('GAP: only a core hotel can have an agreement, and only one', async () => {
    // A place that is not a core hotel (as a facility would be) gets no agreement at all.
    const other = await f.post('/api/admin/finance/billing/agreements').send({
      requestId: randomUUID(),
      hotelId: randomUUID(),
      terms: {
        effectiveFrom: '2031-01',
        customerId: payerId,
        contractNumber: null,
        billedRooms: 120,
        ownPricePerRoomMonth: '300.00',
        currency: 'CZK',
        paymentTermsDays: 14,
        billingTiming: 'ARREARS',
        validFrom: '2031-01-01',
        validTo: null,
        reason: 'Domov (smyšlený)',
      },
    });
    expect([other.status, other.body.code]).toEqual([422, 'HOTEL_NOT_FOUND']);
    // A second service line for the same hotel is refused (one agreement per hotel).
    const second = await f.post('/api/admin/finance/billing/agreements').send({
      requestId: randomUUID(),
      hotelId: ht.id,
      terms: {
        effectiveFrom: '2031-01',
        customerId: payerId,
        contractNumber: null,
        billedRooms: 5,
        ownPricePerRoomMonth: '100.00',
        currency: 'CZK',
        paymentTermsDays: 14,
        billingTiming: 'ARREARS',
        validFrom: '2031-01-01',
        validTo: null,
        reason: 'Druhá služba (smyšlená)',
      },
    });
    expect([second.status, second.body.code]).toEqual([409, 'AGREEMENT_EXISTS']);
  });

  it('GAP: terms and invoice lines know rooms only; there is no unit and no bed count', async () => {
    const columns = await f.prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'finance' AND table_name IN ('agreement_versions', 'invoice_lines')
      ORDER BY table_name, column_name`;
    const of = (table: string) =>
      columns.filter((c) => c.table_name === table).map((c) => c.column_name);
    for (const table of ['agreement_versions', 'invoice_lines']) {
      expect(of(table)).toContain('billed_rooms');
      expect(of(table).some((c) => /unit$|_unit|bed/.test(c))).toBe(false);
    }
    expect(of('agreement_versions')).toContain('own_price_per_room_month');
    expect(of('invoice_lines')).toContain('hotel_id');
  });

  it('GAP: every invoice language prints a room unit and has no bed unit', () => {
    for (const language of DOCUMENT_LANGUAGES) {
      const texts = invoiceTexts(language) as unknown as Record<string, string>;
      expect(texts.unitRooms).toBeTruthy();
      expect(Object.keys(texts).some((k) => /bed/i.test(k))).toBe(false);
    }
  });
});
