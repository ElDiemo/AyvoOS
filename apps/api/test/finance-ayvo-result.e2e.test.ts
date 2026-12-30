import { randomUUID } from 'node:crypto';
import { financeResultSchema, type FinanceResult } from '@ayvo/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pragueDay } from '../src/finance/cost-rates.service.js';
import { createFinanceTestApp, type FinanceTestApp } from './support/finance-app.js';
import { crateFactory } from './support/order-fixtures.js';
import { hasDatabase } from './support/test-app.js';

/**
 * Finance → Výsledek AYVO (ADR 0050 §5) against the real core: a crate filled through the official
 * steps gives measured litres and pieces; without a rate the line is MISSING_RATE (never 0); with a
 * rate recorded in Finance it is priced; transport by direction (ADR 0051, own e2e). Test files share the
 * database, so only this file's own product and pump are asserted exactly. Synthetic data only.
 */
describe.skipIf(!hasDatabase)('Finance → Výsledek AYVO', () => {
  let f: FinanceTestApp;
  let productCode = '';
  let pumpCode = '';
  let factory: Awaited<ReturnType<typeof crateFactory>>;
  const month = pragueDay().slice(0, 7);
  const result = async (): Promise<FinanceResult> => {
    const res = await f.get(`/api/admin/finance/result?month=${month}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return financeResultSchema.parse(res.body);
  };
  const rate = async (kind: string, subjectKey: string, amount: string) => {
    const res = await f.post('/api/admin/finance/cost-rates').send({
      requestId: randomUUID(),
      kind,
      subjectKey,
      subjectName: null,
      amount,
      effectiveFrom: `${month}-01`,
      reason: 'nabídka (fiktivní)',
      expectedRevision: null,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
  };

  beforeAll(async () => {
    f = await createFinanceTestApp();
    factory = await crateFactory(f.core, { capacity: 2 });
    await factory.make(); // labelled and filled: 2 bottles × 330 ml, 2 pumps
    productCode = factory.kit.productCode;
    pumpCode = (
      await f.core.prisma.inventoryItem.findUniqueOrThrow({ where: { id: factory.kit.pumpItemId } })
    ).code;
  });
  afterAll(async () => {
    await f?.close();
  });

  it('measured litres and pieces; no rate yet: MISSING_RATE, never 0; transport by direction', async () => {
    const r = await result();
    const fill = r.lines.find((l) => l.kind === 'FILL' && l.key === productCode)!;
    expect(fill).toMatchObject({
      origin: 'CALCULATED',
      quantity: '0.66',
      unit: 'l',
      amount: null,
      status: 'MISSING_RATE',
    });
    const pump = r.lines.find((l) => l.kind === 'COMPONENT' && l.key === pumpCode)!;
    expect(pump).toMatchObject({ quantity: '2', amount: null, status: 'MISSING_RATE' });
    // Transport comes per direction from the core's movements (never the placeholder).
    expect(
      r.lines
        .filter((l) => l.kind === 'TRANSPORT' && l.key !== 'RETURN_UNATTRIBUTED')
        .map((l) => l.key),
    ).toEqual(['OUTBOUND', 'RETURN']);
    expect(r.complete).toBe(false);
    expect(r.lines.find((l) => l.group === 'REVENUE')!.origin).toBe('INVOICED');
    // Incomplete: no margin is presented — only the partial sum of the known amounts.
    expect(r.totals).toMatchObject({ direct: null, contribution: null, operatingResult: null });
    expect(r.totals.operatingPercent).toBeNull();
    expect(r.totals.directAvailable).toMatch(/^\d+\.\d{2}$/);
  });

  it('asOf reproduces an earlier answer: a crate filled later in the same month is not counted', async () => {
    const before = new Date();
    await new Promise((r) => setTimeout(r, 20));
    await factory.make(); // two more bottles of the same product, recorded after `before`
    const then = financeResultSchema.parse(
      (
        await f.get(
          `/api/admin/finance/result?month=${month}&asOf=${encodeURIComponent(before.toISOString())}`,
        )
      ).body,
    );
    const now = await result();
    const litres = (x: FinanceResult) =>
      x.lines.find((l) => l.kind === 'FILL' && l.key === productCode)!.quantity;
    expect(litres(then)).toBe('0.66');
    expect(litres(now)).toBe('1.32');
    const pumps = (x: FinanceResult) =>
      x.lines.find((l) => l.kind === 'COMPONENT' && l.key === pumpCode)!.quantity;
    expect([pumps(then), pumps(now)]).toEqual(['2', '4']);
  });

  it('a rate recorded in Finance prices the measured quantity (exact decimals)', async () => {
    await rate('FILL_LITRE', productCode, '50.5');
    await rate('COMPONENT_PIECE', pumpCode, '4.25');
    const r = await result();
    expect(r.lines.find((l) => l.kind === 'FILL' && l.key === productCode)).toMatchObject({
      amount: '66.66', // 1.32 l × 50.50
      status: 'OK',
    });
    expect(r.lines.find((l) => l.kind === 'COMPONENT' && l.key === pumpCode)).toMatchObject({
      amount: '17.00', // 4 × 4.25
      status: 'OK',
    });
  });

  it('a month without activity: no measured lines, nothing invented', async () => {
    const res = await f.get('/api/admin/finance/result?month=2001-01');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const r = financeResultSchema.parse(res.body);
    // No movement: each direction an explicit 0 crates / 0.00, nothing invented.
    expect(r.lines.filter((l) => l.group === 'DIRECT')).toEqual([
      expect.objectContaining({ key: 'OUTBOUND', quantity: '0', amount: '0.00', status: 'OK' }),
      expect.objectContaining({ key: 'RETURN', quantity: '0', amount: '0.00', status: 'OK' }),
    ]);
    expect(r.transport).toEqual([]);
    expect(r.totals.revenue).toBe('0.00');
  });

  it('refuses a bad month', async () => {
    expect((await f.get('/api/admin/finance/result?month=2027-13')).status).toBe(400);
  });
});
