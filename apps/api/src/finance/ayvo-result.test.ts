import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import { computeResult, margins, type ResultInput } from './ayvo-result.js';

let revision = 0n;
const rate = (
  kind: string,
  subjectKey: string,
  amount: string,
  effectiveFrom: string,
  recordedAt = '2027-01-01T00:00:00Z',
  subjectName = subjectKey,
) => ({
  id: `00000000-0000-4000-8000-${String(++revision).padStart(12, '0')}`,
  revision,
  kind,
  subjectKey,
  subjectName,
  amount: new Prisma.Decimal(amount),
  currency: 'CZK',
  effectiveFrom: new Date(`${effectiveFrom}T00:00:00Z`),
  reason: 'x',
  recordedAt: new Date(recordedAt),
  recordedBy: '00000000-0000-4000-8000-000000000000',
  recordedByName: 'x',
  requestId: `00000000-0000-4000-9000-${String(revision).padStart(12, '0')}`,
});

const base = (o: Partial<ResultInput> = {}): ResultInput => ({
  month: '2027-03',
  asOf: new Date('2027-04-10T00:00:00Z'),
  invoices: [
    { currency: 'CZK', amount: '91000.00', kind: 'LIVE' },
    { currency: 'EUR', amount: '2850.00', kind: 'LIVE' },
  ],
  quantities: {
    month: '2027-03',
    fill: [
      { day: '2027-03-05', productCode: 'P-SOAP', productName: 'Mýdlo', litres: '13.2' },
      { day: '2027-03-20', productCode: 'P-SOAP', productName: 'Mýdlo', litres: '13.2' },
    ],
    components: [
      { day: '2027-03-05', itemCode: 'PMP-1', itemName: 'Pumpička', unit: 'pcs', quantity: '40' },
    ],
    processing: [{ day: '2027-03-05', step: 'FILLING', count: 40 }],
  },
  rates: [
    rate('FILL_LITRE', 'P-SOAP', '50', '2027-01-01'),
    rate('FILL_LITRE', 'P-SOAP', '60', '2027-03-15'), // a change mid-month: each day its own rate
    rate('COMPONENT_PIECE', 'PMP-1', '4.50', '2027-01-01'),
    rate('PROCESSING_PIECE', 'FILLING', '1.25', '2027-01-01'),
    rate('OVERHEAD_MONTH', 'OH-NAJEM', '60000', '2027-01-01', undefined, 'Nájem'),
    rate('OVERHEAD_MONTH', 'OH-UCETNI', '15000', '2027-01-01', undefined, 'Účetní'),
    rate('OVERHEAD_MONTH', 'OH-STARE', '9000', '2026-01-01', undefined, 'Staré'),
    rate('OVERHEAD_MONTH', 'OH-STARE', '0', '2027-02-01', undefined, 'Staré'), // ended
  ],
  ...o,
});

const line = (r: ReturnType<typeof computeResult>, key: string) =>
  r.lines.find((l) => l.key === key)!;

describe('Výsledek AYVO (computeResult)', () => {
  it('prices each day with its own rate; overhead once from named items; EUR apart; an incomplete result has no margin', () => {
    const r = computeResult(base());
    expect(line(r, 'P-SOAP')).toMatchObject({
      origin: 'CALCULATED',
      quantity: '26.4',
      unit: 'l',
      amount: '1452.00', // 13.2 × 50 + 13.2 × 60
      status: 'OK',
    });
    expect(line(r, 'PMP-1').amount).toBe('180.00');
    expect(line(r, 'FILLING').amount).toBe('50.00');
    expect(r.lines.filter((l) => l.group === 'OVERHEAD').map((l) => [l.label, l.amount])).toEqual([
      ['Nájem', '60000.00'],
      ['Účetní', '15000.00'],
    ]); // the ended item (an explicit 0) is not counted
    expect(r.otherCurrencies).toEqual([{ currency: 'EUR', amount: '2850.00' }]);
    // Transport has no rates yet: direct, contribution, operating result and % are unknown; the
    // known part is only `directAvailable` (never a partial margin presented as the result).
    expect(r.totals).toEqual({
      revenue: '91000.00',
      testRevenue: '0.00',
      direct: null,
      directAvailable: '1682.00',
      contribution: null,
      overhead: '75000.00',
      operatingResult: null,
      operatingPercent: null,
    });
    expect(line(r, 'TRANSPORT')).toMatchObject({ amount: null, status: 'NOT_AVAILABLE' });
    expect(r.complete).toBe(false);
    expect(line(r, 'CZK').origin).toBe('INVOICED');
    expect(r.hasTestInvoices).toBe(false);
  });

  it('a rate missing on one day: the whole line MISSING_RATE (null, never 0); totals unknown, the rest partial', () => {
    const r = computeResult(
      base({
        rates: base().rates.filter((x) => !(x.kind === 'FILL_LITRE' && x.amount.equals(50))),
      }),
    );
    expect(line(r, 'P-SOAP')).toMatchObject({
      amount: null,
      status: 'MISSING_RATE',
      quantity: '26.4',
    });
    expect(r.totals.direct).toBeNull();
    expect(r.totals.directAvailable).toBe('230.00');
    expect(r.totals.operatingResult).toBeNull();
    expect(r.totals.operatingPercent).toBeNull();
  });

  it('TEST invoices never raise the result: a mixed month keeps them apart (line and total)', () => {
    const r = computeResult(
      base({
        invoices: [
          { currency: 'CZK', amount: '91000.00', kind: 'LIVE' },
          { currency: 'CZK', amount: '50000.00', kind: 'TEST' },
        ],
      }),
    );
    expect(r.totals.revenue).toBe('91000.00');
    expect(r.totals.testRevenue).toBe('50000.00');
    expect(r.hasTestInvoices).toBe(true);
    expect(line(r, 'TEST')).toMatchObject({ group: 'TEST_REVENUE', amount: '50000.00' });
    expect(line(r, 'CZK').amount).toBe('91000.00');
    const onlyTest = computeResult(
      base({ invoices: [{ currency: 'CZK', amount: '50000.00', kind: 'TEST' }] }),
    );
    expect(onlyTest.totals.revenue).toBe('0.00');
    expect(onlyTest.totals.testRevenue).toBe('50000.00');
  });

  it('asOf reproduces an earlier answer: a rate recorded later does not count', () => {
    const later = rate('FILL_LITRE', 'P-SOAP', '99', '2027-03-01', '2027-05-01T00:00:00Z');
    const then = computeResult(base({ rates: [...base().rates, later] }));
    expect(line(then, 'P-SOAP').amount).toBe('1452.00');
    const now = computeResult(
      base({ rates: [...base().rates, later], asOf: new Date('2027-06-01T00:00:00Z') }),
    );
    expect(line(now, 'P-SOAP').amount).not.toBe('1452.00');
  });

  it('the margins of complete figures: contribution, operating result and % (2 decimals)', () => {
    const D = (v: string) => new Prisma.Decimal(v);
    const m = margins(D('91000'), D('1682'), D('75000'));
    expect([m.contribution.toFixed(2), m.operating.toFixed(2), m.percent]).toEqual([
      '89318.00',
      '14318.00',
      '15.73',
    ]);
    expect(margins(D('0'), D('1'), D('0')).percent).toBeNull();
  });

  it('nothing measured: only revenue, transport and overhead lines', () => {
    const r = computeResult(
      base({
        invoices: [],
        quantities: { month: '2027-03', fill: [], components: [], processing: [] },
      }),
    );
    expect(r.totals.operatingPercent).toBeNull();
    expect(r.lines.filter((l) => l.group === 'DIRECT').map((l) => l.kind)).toEqual(['TRANSPORT']);
  });
});
