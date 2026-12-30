import type { CrateExpectation } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { expectedReturnWeight } from './weights.service.js';

/** The returned crate (owner 2026-12-29): tare + capacity × (body + pump + label); synthetic. */
const line = (code: string, kind: string, massG: string | null) => ({
  item: { code, name: code, kind },
  quantity: '1',
  unitCode: 'pcs',
  massG,
});
const expectation = (over: Partial<CrateExpectation> = {}): CrateExpectation =>
  ({
    recipeVersion: 1,
    crateType: { code: 'CRT', name: 'Bedna', capacity: 40 },
    bottleG: '380',
    tareG: '1200',
    expectedCrateG: '16400',
    packaging: { state: 'NONE', extraMassG: null, description: null },
    expectedPackageG: '16400',
    missing: [],
    components: {
      lines: [
        line('NEW_BOTTLE', 'NEW_BOTTLE', '28.4'),
        line('LBL', 'LABEL_MEDIA', '0.6'),
        line('LIQ', 'BULK_LIQUID', '339.9'),
        line('PMP', 'PUMP', '12'),
      ],
      sumG: '380.9',
      unknown: [],
    },
    ...over,
  }) as CrateExpectation;

describe('expectedReturnWeight', () => {
  it('tare + 40 × (body + label + pump), never the liquid', () => {
    expect(expectedReturnWeight(expectation())).toEqual({ expectedReturnG: '2840', missing: [] });
  });

  it('an unknown part makes it unknown and is named (never 0)', () => {
    const e = expectation({ tareG: null });
    e.components.lines[3] = line('PMP', 'PUMP', null);
    expect(expectedReturnWeight(e)).toEqual({
      expectedReturnG: null,
      missing: ['TARE', 'COMPONENT:PMP'],
    });
  });

  it('a recipe without a bottle body or without a crate type is unknown', () => {
    const noBody = expectation();
    noBody.components.lines = noBody.components.lines.filter((l) => l.item.kind !== 'NEW_BOTTLE');
    expect(expectedReturnWeight(noBody).missing).toEqual(['BOTTLE_BODY']);
    expect(expectedReturnWeight(expectation({ crateType: null, missing: ['RECIPE'] }))).toEqual({
      expectedReturnG: null,
      missing: ['RECIPE'],
    });
  });
});
