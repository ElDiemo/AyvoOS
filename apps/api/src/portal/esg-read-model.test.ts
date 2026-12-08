import type { PortalEsgHotel } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { classifyOccurrence, esgTotal } from './esg-read-model.js';

const window = { from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') };
const period = { start: new Date('2026-11-30T23:00:00Z'), end: new Date('2026-12-31T23:00:00Z') };
const row = (o: Partial<Parameters<typeof classifyOccurrence>[0]> = {}) => ({
  delivered_at: new Date('2026-12-05T10:00:00Z'),
  delivered_parcels: 1,
  filled_events: 1,
  sorted_at: null as Date | null,
  ...o,
});

describe('ESG classifyOccurrence', () => {
  it('counts an unambiguous occurrence delivered in the window and period', () => {
    expect(classifyOccurrence(row(), window, period)).toEqual({
      excluded: null,
      deliveredInPeriod: true,
      completedInPeriod: false,
    });
    const back = row({ sorted_at: new Date('2026-12-20T10:00:00Z') });
    expect(classifyOccurrence(back, window, period).completedInPeriod).toBe(true);
  });

  it('AMBIGUOUS: two delivered parcels of one allocation, or two FILLED in one cycle — never counted', () => {
    for (const r of [row({ delivered_parcels: 2 }), row({ filled_events: 2 })])
      expect(classifyOccurrence(r, window, period)).toEqual({
        excluded: 'AMBIGUOUS',
        deliveredInPeriod: false,
        completedInPeriod: false,
      });
    // Outside the period it is not part of this period's coverage at all.
    const old = row({ delivered_parcels: 2, delivered_at: new Date('2026-11-05T10:00:00Z') });
    expect(classifyOccurrence(old, window, period).excluded).toBeNull();
  });

  it('BEFORE_ACCESS_WINDOW: no safely traceable right of this payer — excluded, its SORTED too', () => {
    const before = row({
      delivered_at: new Date('2026-12-05T10:00:00Z'),
      sorted_at: new Date('2026-12-20T10:00:00Z'),
    });
    const late = { from: new Date('2026-12-10T00:00:00Z'), to: window.to };
    expect(classifyOccurrence(before, late, period)).toEqual({
      excluded: 'BEFORE_ACCESS_WINDOW',
      deliveredInPeriod: false,
      completedInPeriod: false,
    });
  });

  it('a SORTED after the window ended is not a completion of this payer', () => {
    const r = row({ sorted_at: new Date('2026-12-31T12:00:00Z') });
    const ended = { from: window.from, to: new Date('2026-12-30T23:00:00Z') };
    expect(classifyOccurrence(r, ended, period).completedInPeriod).toBe(false);
  });
});

describe('ESG esgTotal', () => {
  const hotel = (o: Partial<PortalEsgHotel>): PortalEsgHotel => ({
    hotelId: '00000000-0000-4000-8000-000000000001',
    name: 'H',
    status: 'INCLUDED',
    window: null,
    delivered: { crates: 1, occurrences: 2 },
    deliveredLiquid: { litres: '0.66', occurrences: 2, unconverted: [], withoutFillLedger: 0 },
    completedCyclesInPeriod: 1,
    cohortReturnedSoFar: { returned: 1, delivered: 2 },
    excluded: [],
    ...o,
  });

  it('sums only the included hotels, exactly, with coverage merged per reason and unit', () => {
    const t = esgTotal([
      hotel({ excluded: [{ reason: 'BEFORE_ACCESS_WINDOW', occurrences: 2 }] }),
      hotel({
        deliveredLiquid: {
          litres: '0.33',
          occurrences: 1,
          unconverted: [{ unit: 'cup', quantity: '3', occurrences: 1 }],
          withoutFillLedger: 0,
        },
        excluded: [{ reason: 'BEFORE_ACCESS_WINDOW', occurrences: 1 }],
      }),
      hotel({ status: 'NOT_OPERATIONAL', delivered: { crates: 9, occurrences: 99 } }),
    ]);
    expect(t).toEqual({
      hotels: { included: 2, notOperational: 1 },
      delivered: { crates: 2, occurrences: 4 },
      deliveredLiquid: {
        litres: '0.99',
        occurrences: 3,
        unconverted: [{ unit: 'cup', quantity: '3', occurrences: 1 }],
        withoutFillLedger: 0,
      },
      completedCyclesInPeriod: 2,
      cohortReturnedSoFar: { returned: 2, delivered: 4 },
      excluded: [{ reason: 'BEFORE_ACCESS_WINDOW', occurrences: 3 }],
    });
  });
});
