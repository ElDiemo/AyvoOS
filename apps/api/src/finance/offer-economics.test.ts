import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/finance-prisma/client.js';
import { economicsAt, roundUpToStep, simulateGroup, simulateStock } from './offer-economics.js';
import { planVisits } from './offer-quote.js';

const D = (v: number | string) => new Prisma.Decimal(v);

describe('the hotel stock carries over: whole crates, never a repeated over-stock', () => {
  it('25 a month in crates of 24 from zero: 48 then 24 delivered, 23 then 22 left', () => {
    const s = simulateStock(D(25), 24, 2);
    expect(
      s.map((m) => [m.delivered.toFixed(), m.consumed.toFixed(), m.stockEnd.toFixed()]),
    ).toEqual([
      ['48', '25', '23'],
      ['24', '25', '22'],
    ]);
  });
  it('over a year the deliveries follow the consumption (never 48 every month)', () => {
    const s = simulateStock(D(25), 24, 12);
    const delivered = s.reduce((t, m) => t.plus(m.delivered), D(0));
    expect(delivered.toFixed()).toBe('312'); // 13 crates for 300 consumed
    expect(s[11]!.stockEnd.toFixed()).toBe('12');
  });
});

describe('crates of 40 (ADR 0021): two products of 73 from zero, one delivery', () => {
  const products = [
    { key: 'SOAP', exchanges: D(73) },
    { key: 'SHOWER', exchanges: D(73) },
  ];
  it('ships 2 + 2 whole crates, never mixed: 4 crates', () => {
    const plan = planVisits(
      products.map((p) => ({ productCode: p.key, unitsPerMonth: p.exchanges, capacity: 40 })),
      1,
    );
    expect(plan[0]!.crates).toEqual([
      { productCode: 'SOAP', crates: 2 },
      { productCode: 'SHOWER', crates: 2 },
    ]);
    expect(plan[0]!.total).toBe(4);
  });
  it('the stock from zero: 160 bottles delivered, 146 used, 14 left', () => {
    const [m1] = simulateGroup([{ count: 1, perProduct: products, known: true }], D(40), 1);
    expect(m1).toMatchObject({
      deliveredBottles: 160,
      consumedBottles: '146',
      stockEndBottles: '14',
    });
  });
});

describe('price helpers', () => {
  it('rounds up to the step; an exact step stays', () => {
    expect(roundUpToStep(D('24.0642'), D('0.10')).toFixed(2)).toBe('24.10');
    expect(roundUpToStep(D('24.10'), D('0.10')).toFixed(2)).toBe('24.10');
    expect(roundUpToStep(D('24.0001'), D('0.50')).toFixed(2)).toBe('24.50');
  });
  it('everything from the final price: commission and reserve on revenue, central once', () => {
    const e = economicsAt(D('20'), 100, D('25'), D('30000'), D('5000'), D('0.10'), D('0.05'));
    expect(e).toMatchObject({
      revenueMonthCzk: '50000.00',
      commissionMonthCzk: '5000.00',
      reserveMonthCzk: '2500.00',
      contributionMonthCzk: '12500.00',
      resultAfterOverheadMonthCzk: '7500.00',
      economicMarginPercent: '15.00',
      pricePerRoomDay: '0.66',
    });
  });
});
