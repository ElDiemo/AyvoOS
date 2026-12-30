import { offerQuoteRequestSchema } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { offerQuoteCs as t } from '@/i18n/cs/finance-offer-quote';
import { DEMO_HOLDERS, stockholmDemo } from './offer-quote-demo';
import { ESTIMATE_GROUPS, inputOfParam } from './offer-quote-form';

/** Every `source` / `normsSource` and `status` / `normsStatus` anywhere in the request. */
function walk(x: unknown, out: { sources: string[]; states: string[] }) {
  if (Array.isArray(x)) x.forEach((v) => walk(v, out));
  else if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) {
      if ((k === 'source' || k === 'normsSource') && typeof v === 'string') out.sources.push(v);
      else if ((k === 'status' || k === 'normsStatus') && typeof v === 'string') out.states.push(v);
      else walk(v, out);
    }
  return out;
}

describe('the Stockholm demo of Kalkulace nabídky', () => {
  it.each(DEMO_HOLDERS)('passes the API contract with %s holder(s) per room', (h) => {
    const x = offerQuoteRequestSchema.parse(stockholmDemo(h));
    expect(x.hotels).toHaveLength(3);
    expect(x.estimates.holdersPerRoom?.value).toBe(h);
    expect(x.pricing).toMatchObject({ mode: 'MANUAL', manualPricePerRoomMonth: '25.00' });
    expect(x.labour.method).toBe('CAPACITY');
  });

  it('uses the crate in use: 40 bottles (ADR 0021), as a labelled input of the demo', () => {
    const x = offerQuoteRequestSchema.parse(stockholmDemo('1'));
    expect(x.estimates.crateCapacity).toEqual({
      value: '40',
      source: 'SIMULACE – syntetická ukázka: přepravka po 40 lahvích (ADR 0021)',
      status: 'ESTIMATED',
    });
    // The other inputs stay as they were: payback horizon 24 months, rate 24.50.
    expect(x.estimates.paybackMonths?.value).toBe('24');
    expect(x.estimates.fxCzkPerEur?.value).toBe('24.50');
  });

  it('is only labelled estimates, never a confirmed or measured value', () => {
    const { sources, states } = walk(stockholmDemo('1'), { sources: [], states: [] });
    expect(states.length).toBeGreaterThan(40);
    expect(new Set(states)).toEqual(new Set(['ESTIMATED']));
    expect(sources.length).toBe(states.length);
    for (const s of sources) expect(s).toMatch(/^SIMULACE – syntetická ukázka: /);
  });

  it('names no client, contact, supplier or supplier price', () => {
    const text = JSON.stringify(stockholmDemo('5'));
    for (const banned of [
      'CAHM',
      'Botanika',
      'Nordic',
      'Swan',
      '#104',
      'Referenční',
      '@',
      'Signature',
    ])
      expect(text).not.toContain(banned);
    // One synthetic cosmetics price for every recipe — not the reference offer's prices.
    const prices = stockholmDemo('1').estimates.program.recipes.map((r) => r.price.amount);
    expect(new Set(prices)).toEqual(new Set(['30']));
    expect(text).not.toMatch(/19\.69|20\.13|42\.38|45\.37/);
    expect(stockholmDemo('1').hotels.every((h) => h.historicalUnitsPerYear === null)).toBe(true);
  });

  it('differs between 1 and 5 holders only in the holders', () => {
    const one = stockholmDemo('1');
    const five = stockholmDemo('5');
    expect({ ...five.estimates, holdersPerRoom: null }).toEqual({
      ...one.estimates,
      holdersPerRoom: null,
    });
    expect({ ...five, estimates: null }).toEqual({ ...one, estimates: null });
  });
});

describe('the groups of Pokročilé', () => {
  it('hold every simulation estimate exactly once', () => {
    const grouped = Object.values(ESTIMATE_GROUPS).flat();
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(new Set(grouped)).toEqual(new Set(Object.keys(t.estimateLabels)));
    for (const g of Object.keys(ESTIMATE_GROUPS)) expect(t.groups[g]).toBeTruthy();
  });

  it('open exactly the group of a missing result parameter', () => {
    expect(inputOfParam('program')).toEqual({ id: 'offer-program-code', group: 'program' });
    expect(inputOfParam('holderCzk')).toEqual({ id: 'offer-est-holderCzk', group: 'equipment' });
    expect(inputOfParam('fxCzkPerEur')).toEqual({
      id: 'offer-est-fxCzkPerEur',
      group: 'commercial',
    });
    expect(inputOfParam('labour.employeeHourly')).toEqual({
      id: 'offer-labour-employeeHourlyCzk',
      group: 'labour',
    });
    expect(inputOfParam('labour.minutes')).toEqual({ id: 'offer-labour-method', group: 'labour' });
  });
});
