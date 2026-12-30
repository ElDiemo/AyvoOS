import { describe, expect, it } from 'vitest';
import { decimalsSumTo, exactDecimalSum, offerLabourSchema } from './finance-offer-quote.js';

describe('exact decimal sums (method B shares)', () => {
  it('adds decimal strings without float error', () => {
    expect(decimalsSumTo(['0.02', '67.82', '32.16'], 100)).toBe(true);
    expect(decimalsSumTo(['100', '0', '0'], 100)).toBe(true);
    expect(decimalsSumTo(['33.333333', '33.333333', '33.333334'], 100)).toBe(true);
    expect(exactDecimalSum(['0.1', '0.2'])).toEqual({ units: 3n, scale: 1 });
  });
  it('refuses just under and just over', () => {
    expect(decimalsSumTo(['0.02', '67.82', '32.15'], 100)).toBe(false);
    expect(decimalsSumTo(['0.02', '67.82', '32.17'], 100)).toBe(false);
    expect(decimalsSumTo(['99.999999', '0', '0'], 100)).toBe(false);
    expect(decimalsSumTo(['100.000001', '0', '0'], 100)).toBe(false);
  });
});

describe('method B shares: a malformed value is a validation error, never an exception', () => {
  const T = (value: string) => ({ value, source: 'simulace', status: 'ESTIMATED' as const });
  const shares = (o: string, e: string, x: string) => ({
    method: 'CAPACITY' as const,
    ownerSharePercent: T(o),
    employeeSharePercent: T(e),
    externalSharePercent: T(x),
  });
  it.each([
    ['20a', '80', '0'],
    ['20,0', '80', '0'],
    ['20.', '80', '0'],
    ['1e2', '0', '0'],
    ['20.1234567', '79.8765433', '0'],
    ['12345678901234', '0', '0'],
  ])('%s + %s + %s → success:false', (o, e, x) => {
    const r = offerLabourSchema.safeParse(shares(o, e, x));
    expect(r.success).toBe(false);
  });
  it('helpers return null instead of throwing', () => {
    expect(exactDecimalSum(['20a', '80'])).toBeNull();
    expect(decimalsSumTo(['20,0', '80', '0'], 100)).toBeNull();
  });
  it('the exact sum still decides valid values', () => {
    expect(offerLabourSchema.safeParse(shares('0.02', '67.82', '32.16')).success).toBe(true);
    expect(offerLabourSchema.safeParse(shares('0.02', '67.82', '32.15')).success).toBe(false);
    const wrong = offerLabourSchema.safeParse(shares('20', '70', '0'));
    expect(wrong.success).toBe(false);
    expect(wrong.error!.issues.map((i) => i.message)).toContain(
      'Podíly majitele, zaměstnanců a externistů musí dát dohromady 100 %.',
    );
  });
});
