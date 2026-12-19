import type { PortalEsgFigures, PortalEsgHotel } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { classifyOccurrence, esgTotal, reuseFigures } from './esg-read-model.js';

const window = { from: new Date('2026-11-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') };
const period = { start: new Date('2026-11-30T23:00:00Z'), end: new Date('2026-12-31T23:00:00Z') };
const asOf = new Date('2027-01-10T00:00:00Z');
const row = (o: Partial<Parameters<typeof classifyOccurrence>[0]> = {}) => ({
  delivered_at: new Date('2026-12-05T10:00:00Z'),
  delivered_parcels: 1,
  filled_events: 1,
  sorted_at: null as Date | null,
  ...o,
});
const none = { deliveredInPeriod: false, completedInPeriod: false, returnedSoFar: false };

describe('ESG classifyOccurrence', () => {
  it('counts an unambiguous occurrence delivered in the window and period', () => {
    expect(classifyOccurrence(row(), window, period, asOf)).toEqual({
      excluded: null,
      deliveredInPeriod: true,
      completedInPeriod: false,
      returnedSoFar: false,
    });
    const back = row({ sorted_at: new Date('2026-12-20T10:00:00Z') });
    expect(classifyOccurrence(back, window, period, asOf)).toMatchObject({
      completedInPeriod: true,
      returnedSoFar: true,
    });
  });

  it('AMBIGUOUS: two delivered parcels, two FILLED in one cycle, or a SORTED before the delivery', () => {
    for (const r of [
      row({ delivered_parcels: 2 }),
      row({ filled_events: 2 }),
      row({ sorted_at: new Date('2026-12-05T09:59:59Z') }), // dates that make no sense
    ])
      expect(classifyOccurrence(r, window, period, asOf)).toEqual({
        excluded: 'AMBIGUOUS',
        ...none,
      });
    // Outside the period it is not part of this period's coverage at all.
    const old = row({ delivered_parcels: 2, delivered_at: new Date('2026-11-05T10:00:00Z') });
    expect(classifyOccurrence(old, window, period, asOf).excluded).toBeNull();
  });

  it('outside the window: dropped before any classification — never counted, not even as excluded', () => {
    const before = row({ sorted_at: new Date('2026-12-20T10:00:00Z') });
    const late = { from: new Date('2026-12-10T00:00:00Z'), to: window.to };
    expect(classifyOccurrence(before, late, period, asOf)).toEqual({ excluded: null, ...none });
    // The window boundary itself: delivered exactly at `from` is inside.
    const atFrom = row({ delivered_at: late.from });
    expect(classifyOccurrence(atFrom, late, period, asOf).deliveredInPeriod).toBe(true);
    const justBefore = row({ delivered_at: new Date(late.from.getTime() - 1) });
    expect(classifyOccurrence(justBefore, late, period, asOf)).toEqual({ excluded: null, ...none });
    // Ambiguous AND outside the window: still nothing — an exception of another payer's history
    // is never published either.
    const ambiguousBefore = row({ delivered_at: justBefore.delivered_at, delivered_parcels: 2 });
    expect(classifyOccurrence(ambiguousBefore, late, period, asOf)).toEqual({
      excluded: null,
      ...none,
    });
  });

  it('a SORTED after the window ended (fence, payer change) is neither completed nor returned', () => {
    const r = row({ sorted_at: new Date('2026-12-31T12:00:00Z') });
    const ended = { from: window.from, to: new Date('2026-12-30T23:00:00Z') };
    expect(classifyOccurrence(r, ended, period, asOf)).toEqual({
      excluded: null,
      deliveredInPeriod: true,
      completedInPeriod: false,
      returnedSoFar: false,
    });
  });

  it('asOf: a SORTED or a delivery after the report moment does not exist yet', () => {
    const early = new Date('2026-12-10T00:00:00Z');
    const r = row({ sorted_at: new Date('2026-12-20T10:00:00Z') });
    expect(classifyOccurrence(r, window, period, early)).toMatchObject({
      deliveredInPeriod: true,
      completedInPeriod: false,
      returnedSoFar: false,
    });
    const future = row({ delivered_at: new Date('2026-12-12T00:00:00Z') });
    expect(classifyOccurrence(future, window, period, early)).toEqual({ excluded: null, ...none });
  });

  it('returned so far counts a SORTED after the period (the cohort is still returning)', () => {
    const r = row({ sorted_at: new Date('2027-01-05T10:00:00Z') });
    const open = { from: window.from, to: asOf };
    expect(classifyOccurrence(r, open, period, asOf)).toMatchObject({
      completedInPeriod: false,
      returnedSoFar: true,
    });
  });
});

describe('ESG esgTotal', () => {
  const figures = (o: Partial<PortalEsgFigures> = {}): PortalEsgFigures => ({
    delivered: { crates: 1, occurrences: 2 },
    deliveredLiquid: { litres: '0.66', occurrences: 2, unconverted: [], withoutFillLedger: 0 },
    reuse: { occurrences: 1, litres: '0.33', litresOccurrences: 1, firstFill: 1, undocumented: 0 },
    completedCyclesInPeriod: 1,
    cohortReturnedSoFar: { returned: 1, delivered: 2 },
    excluded: [],
    ...o,
  });
  const hotel = (f: PortalEsgFigures | null, status: PortalEsgHotel['status'] = 'INCLUDED') => ({
    hotelId: '00000000-0000-4000-8000-000000000001',
    name: 'H',
    status,
    window: null,
    figures: f,
  });

  it('sums only the included hotels, exactly, with coverage merged per reason and unit', () => {
    const t = esgTotal([
      hotel(figures({ excluded: [{ reason: 'AMBIGUOUS', occurrences: 2 }] })),
      hotel(
        figures({
          deliveredLiquid: {
            litres: '0.33',
            occurrences: 1,
            unconverted: [{ unit: 'cup', quantity: '3', occurrences: 1 }],
            withoutFillLedger: 0,
          },
          excluded: [{ reason: 'AMBIGUOUS', occurrences: 1 }],
        }),
      ),
      hotel(null, 'NOT_OPERATIONAL'),
    ]);
    expect(t).toEqual({
      hotels: { included: 2, notOperational: 1 },
      figures: {
        delivered: { crates: 2, occurrences: 4 },
        deliveredLiquid: {
          litres: '0.99',
          occurrences: 3,
          unconverted: [{ unit: 'cup', quantity: '3', occurrences: 1 }],
          withoutFillLedger: 0,
        },
        reuse: {
          occurrences: 2,
          litres: '0.66',
          litresOccurrences: 2,
          firstFill: 2,
          undocumented: 0,
        },
        completedCyclesInPeriod: 2,
        cohortReturnedSoFar: { returned: 2, delivered: 4 },
        excluded: [{ reason: 'AMBIGUOUS', occurrences: 3 }],
      },
    });
  });

  it('no included hotel: no figures ("not available"), never zeros', () => {
    expect(esgTotal([hotel(null, 'NOT_OPERATIONAL')])).toEqual({
      hotels: { included: 0, notOperational: 1 },
      figures: null,
    });
  });

  it('delivered bottles without any documented litres: litres not available, never 0', () => {
    const undocumented = figures({
      deliveredLiquid: { litres: null, occurrences: 0, unconverted: [], withoutFillLedger: 2 },
    });
    expect(esgTotal([hotel(undocumented)]).figures!.deliveredLiquid.litres).toBeNull();
    // One documented hotel makes the sum a documented (partial) figure with its coverage.
    const t = esgTotal([hotel(undocumented), hotel(figures())]).figures!;
    expect(t.deliveredLiquid).toEqual({
      litres: '0.66',
      occurrences: 2,
      unconverted: [],
      withoutFillLedger: 2,
    });
  });

  it('reused bottles: 0 when documented first fills only; not available when no fill is documented', () => {
    const firstOnly = figures({
      reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill: 2, undocumented: 0 },
    });
    expect(esgTotal([hotel(firstOnly)]).figures!.reuse.occurrences).toBe(0);
    const none = figures({
      reuse: {
        occurrences: null,
        litres: null,
        litresOccurrences: 0,
        firstFill: 0,
        undocumented: 2,
      },
    });
    // Total: nothing documented → both the count and the litres not available (never '0').
    expect(esgTotal([hotel(none)]).figures!.reuse).toEqual({
      occurrences: null,
      litres: null,
      litresOccurrences: 0,
      firstFill: 0,
      undocumented: 2,
    });
    // Reused bottles whose litres are not documented: litres not available, never 0.
    const noLitres = figures({
      reuse: { occurrences: 2, litres: null, litresOccurrences: 0, firstFill: 0, undocumented: 0 },
    });
    expect(esgTotal([hotel(noLitres)]).figures!.reuse.litres).toBeNull();
  });

  it('one hotel (reuseFigures): delivered with no documented anchor → count AND litres null; a documented 0 stays 0', () => {
    const base = (undocumented: number, firstFill: number) =>
      figures({
        delivered: { crates: 1, occurrences: 2 },
        reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill, undocumented },
      });
    expect(reuseFigures(base(2, 0), 0, new Prisma.Decimal(0))).toEqual({
      occurrences: null,
      litres: null,
      litresOccurrences: 0,
      firstFill: 0,
      undocumented: 2, // coverage kept
    });
    expect(reuseFigures(base(0, 2), 0, new Prisma.Decimal(0))).toEqual({
      occurrences: 0,
      litres: '0',
      litresOccurrences: 0,
      firstFill: 2,
      undocumented: 0,
    });
    // Nothing delivered: a true 0.
    const empty = figures({
      delivered: { crates: 0, occurrences: 0 },
      reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill: 0, undocumented: 0 },
    });
    expect(reuseFigures(empty, 0, new Prisma.Decimal(0))).toMatchObject({
      occurrences: 0,
      litres: '0',
    });
  });

  it('one hotel: a documented first fill and an undocumented bottle → not available, never 0 (review P2)', () => {
    const mixed = figures({
      delivered: { crates: 1, occurrences: 2 },
      reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill: 1, undocumented: 1 },
    });
    expect(reuseFigures(mixed, 0, new Prisma.Decimal(0))).toEqual({
      occurrences: null,
      litres: null,
      litresOccurrences: 0,
      firstFill: 1, // coverage kept
      undocumented: 1,
    });
  });

  it("the sum of one grant's hotels: first fills only + unknown only → not available; full coverage 0; a positive count is the documented minimum", () => {
    const firstOnly = figures({
      delivered: { crates: 1, occurrences: 2 },
      reuse: { occurrences: 0, litres: '0', litresOccurrences: 0, firstFill: 2, undocumented: 0 },
    });
    const unknownOnly = figures({
      delivered: { crates: 1, occurrences: 2 },
      reuse: {
        occurrences: null,
        litres: null,
        litresOccurrences: 0,
        firstFill: 0,
        undocumented: 2,
      },
    });
    expect(esgTotal([hotel(firstOnly), hotel(unknownOnly)]).figures!.reuse).toEqual({
      occurrences: null,
      litres: null,
      litresOccurrences: 0,
      firstFill: 2,
      undocumented: 2,
    });
    // Fully covered by first fills: a documented 0.
    expect(esgTotal([hotel(firstOnly), hotel(firstOnly)]).figures!.reuse).toMatchObject({
      occurrences: 0,
      litres: '0',
      firstFill: 4,
      undocumented: 0,
    });
    // Positive reuse with partial coverage: the documented minimum and its coverage stay.
    const reused = figures({
      delivered: { crates: 1, occurrences: 2 },
      reuse: {
        occurrences: 2,
        litres: '0.66',
        litresOccurrences: 2,
        firstFill: 0,
        undocumented: 0,
      },
    });
    expect(esgTotal([hotel(reused), hotel(unknownOnly)]).figures!.reuse).toEqual({
      occurrences: 2,
      litres: '0.66',
      litresOccurrences: 2,
      firstFill: 0,
      undocumented: 2,
    });
  });
});
