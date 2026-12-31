import { snapshot, replay } from './snapshot.js';
import { describe, it, expect } from 'vitest';
import { calculate, passport, type Ledger, type Activity } from './impact.js';
import { calendar, csv, pdf } from './reports.js';
// Artificial arithmetic fixtures, never defaults or emissions evidence.
const scope = { from: 0, until: 100, bottle: 'b' };
function fixture(): Ledger {
  const common = { method: 'test', from: 0, source: 'fixture' };
  const cycles = [1, 2, 3].map((n) => ({
    id: String(n),
    bottle: 'b',
    country: 'CZ',
    product: 'soap',
    hotel: 'h',
    group: 'g',
    delivered: 10 * n,
    closed: 10 * n + 1,
    ml: 330,
    baseline: 'base',
    missing: [],
    exclusions: {
      pump: 'fixture',
      energy: 'fixture',
      water: 'fixture',
      detergent: 'fixture',
      crate: 'fixture',
      packaging: 'fixture',
      outbound: 'fixture',
      return: 'fixture',
    },
  }));
  const base = { unit: 'u', factor: 'f', plasticG: 0, packs: 0, evidence: 'test' };
  return {
    method: 'test',
    asOf: 50,
    cycles,
    factors: [{ ...common, id: 'f', unit: 'u', kgPerUnit: 1 }],
    baselines: [
      {
        ...common,
        id: 'base',
        equivalence: 'fixture',
        hotel: 'h',
        product: 'soap',
        kgPerLitre: 10,
        plasticGPerLitre: 10,
        packsPerLitre: 10,
      },
    ],
    activities: [
      {
        ...base,
        id: 'body',
        bottle: 'b',
        kind: 'bottle',
        at: 10,
        quantity: 6,
        plasticG: 3,
        shares: cycles.map((c) => ({ cycle: c.id, fraction: 1 / 3 })),
      },
      ...cycles.map((c) => ({
        ...base,
        id: 'fill' + c.id,
        kind: 'fill' as const,
        at: c.delivered,
        quantity: 1,
        shares: [{ cycle: c.id, fraction: 1 }],
      })),
    ],
  };
}
function complete(d: Ledger, s = scope) {
  const r = calculate(d, s);
  if ('missing' in r) throw Error(r.missing.join(','));
  return r;
}
describe('ADR 0055', () => {
  it('separates activity and allocated totals', () => {
    const d = fixture();
    const r = complete(d).result;
    expect(r.firstRecoveryAt).toBe(30);
    expect(r.avoidedKg).toBeCloseTo(0.9);
    expect(r.avoidedPlasticG).toBeCloseTo(6.9);
    expect(r.avoidedPacks).toBeCloseTo(9.9);
    const a = complete(d, { ...scope, until: 20 }).result,
      b = complete(d, { ...scope, from: 20 }).result;
    expect(a.events.kg).toBe(7);
    expect(a.allocated.kg).toBe(3);
    expect(a.allocated.kg + b.allocated.kg).toBe(r.allocated.kg);
    expect(a.events.kg + b.events.kg).toBe(r.events.kg);
  });
  it('keeps negative values and zero denominator', () => {
    const d = fixture();
    d.baselines[0]!.kgPerLitre = 0;
    expect(complete(d).result).toMatchObject({
      avoidedKg: -9,
      avoidedPercent: null,
      firstRecoveryAt: null,
    });
  });
  it('counts completed cycles only and requires approval', () => {
    const d = fixture();
    expect(passport(complete(d), false)).toBeNull();
    expect(passport(complete(d), true)?.ml).toBe(990);
    d.minCycles = 4;
    expect(passport(complete(d), true)).toBeNull();
    d.minCycles = 3;
    delete d.cycles[2]!.closed;
    expect(complete(d).status).toBe('collecting');
  });
  it.each(['missing factor', 'expired', 'unit', 'wrong hotel', 'coverage', 'transport'])(
    'withholds partial results: %s',
    (key) => {
      const d = fixture();
      if (key === 'missing factor') d.factors = [];
      if (key === 'expired') d.factors[0]!.until = 30;
      if (key === 'unit') d.factors[0]!.unit = 'km';
      if (key === 'wrong hotel') d.baselines[0]!.hotel = 'other';
      if (key === 'coverage') delete d.cycles[1]!.exclusions.water;
      if (key === 'transport') d.activities[1]!.kind = 'return';
      const r = calculate(d, scope);
      expect(r.status).toBe('incomplete');
      expect(r).not.toHaveProperty('result');
      expect(passport(r, true)).toBeNull();
    },
  );
  it('blocks duplicate body, repeated source, and excess shares', () => {
    const d = fixture(),
      body = d.activities[0]!;
    d.activities.push(body);
    expect(() => calculate(d, scope)).toThrow(/duplicate/);
    d.activities.pop();
    d.activities.push({ ...body, id: 'again' });
    expect(() => calculate(d, scope)).toThrow(/double/);
    d.activities.pop();
    body.shares[0]!.fraction = 1;
    expect(() => calculate(d, scope)).toThrow(/shares/);
  });
  it('shares freight across hotels without multiplying it', () => {
    const d = fixture();
    d.cycles[1]!.hotel = 'h2';
    d.cycles[1]!.baseline = 'b2';
    d.baselines.push({ ...d.baselines[0]!, hotel: 'h2', id: 'b2' });
    const a: Activity = {
      ...d.activities[1]!,
      id: 'trip',
      kind: 'outbound',
      transport: { km: 100, payloadKg: 40, capacityKg: 100 },
      quantity: 4,
      shares: [
        { cycle: '1', fraction: 0.25 },
        { cycle: '2', fraction: 0.75 },
      ],
    };
    d.activities.push(a);
    const kg = (hotel?: string) => {
      const r = calculate(d, { ...scope, hotel });
      if ('missing' in r) throw Error();
      return r.result.allocated.kg;
    };
    expect(kg('h')).toBe(7);
    expect(kg('h2')).toBe(6);
    expect(kg()).toBe(13);
  });
  it('builds monthly and annual drafts without leaking sources', async () => {
    const d = fixture();
    const r = calendar(d, { country: 'CZ', group: 'g', product: 'soap' }, 1970, 1);
    expect(r.ml).toBe(calendar(d, {}, 1970).ml);
    expect(csv(r)).toContain('Allocated kg CO2e');
    expect(csv(r)).not.toContain('fixture');
    expect((await pdf(r)).subarray(0, 4).toString()).toBe('%PDF');
  });
});
it('replays a pinned calculation after a factor changes', () => {
  const d = fixture();
  const saved = snapshot(d, scope, { factor: 'fixture-v1' }, 'author');
  const first = complete(d);
  d.factors[0]!.kgPerUnit = 2;
  expect(replay(saved.inputs)).toEqual(first);
  expect(complete(d)).not.toEqual(first);
  expect(() => replay({ ...saved.inputs, payload: saved.inputs.payload + ' ' })).toThrow(
    /mismatch/,
  );
});
it('charges a replacement pump once and rejects a repeated attachment', () => {
  const d = fixture();
  const pump: Activity = {
    ...d.activities[1]!,
    kind: 'pump',
    id: 'replacement',
    bottle: 'b',
    pump: 'p2',
  };
  d.activities.push(pump);
  expect(complete(d).result.allocated.kg).toBe(10);
  d.activities.push({ ...pump, id: 'new-source' });
  expect(() => calculate(d, scope)).toThrow(/double/);
});
it('does not expose the hotel scope or results of a short period on a public passport', () => {
  const d = fixture();
  const r = calculate(d, { ...scope, hotel: 'h' });
  expect(passport(r, true)).toBeNull();
  expect(passport(complete(d, { ...scope, from: 1 }), true)).toBeNull();
});

it('includes a newcomer and its full manufacturing cost without hiding the hotel', () => {
  const d = fixture();
  d.cycles.push({ ...d.cycles[0]!, id: '4', bottle: 'new', delivered: 40, closed: 41 });
  delete d.cycles[3]!.closed;
  d.activities.push(
    {
      ...d.activities[0]!,
      id: 'newBody',
      bottle: 'new',
      at: 40,
      shares: [{ cycle: '4', fraction: 1 }],
    },
    { ...d.activities[1]!, id: 'fill4', at: 40, shares: [{ cycle: '4', fraction: 1 }] },
  );
  const hotel = { from: 0, until: 100, hotel: 'h' };
  const r = calculate(d, hotel);
  expect(r).toMatchObject({
    status: 'eligible',
    ml: 1320,
    maturity: { matureBottles: 1, bottles: 2 },
    result: { allocated: { kg: 16 } },
  });
  expect(calculate(d, { ...scope, bottle: 'new' }).status).toBe('collecting');
  d.cycles[3]!.missing.push('proof');
  expect(calculate(d, hotel).status).toBe('incomplete');
});
it('does not present an empty period or unobserved returns as zero', () => {
  const r = calculate(fixture(), { ...scope, from: 40 });
  expect(r.status).toBe('insufficient');
  expect(r.nextMonthReturns.percent).toBeNull();
  expect(csv(r)).not.toContain('Allocated kg');
});
it('uses a fully observed following UTC month, including year rollover', () => {
  const d = fixture();
  const dec = Date.UTC(2025, 11, 1),
    jan = Date.UTC(2026, 0, 1),
    feb = Date.UTC(2026, 1, 1);
  d.asOf = feb;
  for (const c of d.cycles) c.delivered += dec;
  for (const a of d.activities) a.at += dec;
  d.cycles[0]!.closed = jan - 1;
  d.cycles[1]!.closed = jan;
  d.cycles[2]!.closed = feb;
  expect(calculate(d, { from: dec, until: feb }).nextMonthReturns).toMatchObject({
    due: 3,
    returned: 1,
  });
  expect(calculate(d, { from: dec, until: jan }).nextMonthReturns.percent).toBeNull();
  d.asOf = jan;
  delete d.cycles[2]!.closed;
  expect(calculate(d, { from: dec, until: feb }).nextMonthReturns.due).toBe(0);
});
