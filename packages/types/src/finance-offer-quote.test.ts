import { describe, expect, it } from 'vitest';
import { decimalsSumTo, exactDecimalSum } from './finance-offer-quote.js';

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
