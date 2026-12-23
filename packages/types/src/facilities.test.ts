import { describe, expect, it } from 'vitest';
import { createFacilityRequestSchema, ISO_COUNTRY_CODES } from './facilities.js';

describe('facility country (ADR 0053)', () => {
  it('is the officially assigned ISO 3166-1 alpha-2 list, without extra region codes', () => {
    expect(ISO_COUNTRY_CODES).toHaveLength(249);
    expect(ISO_COUNTRY_CODES).toEqual(expect.arrayContaining(['CZ', 'SE', 'DE', 'GB', 'AX']));
    for (const code of ['EU', 'UN', 'ZZ', 'XK', 'UK', 'EZ', 'QO'])
      expect(ISO_COUNTRY_CODES as readonly string[]).not.toContain(code);
  });

  it('the request accepts SE and refuses EU or an arbitrary pair of letters', () => {
    const body = (countryCode: string) => ({
      requestId: '01990000-0000-7000-8000-000000000001',
      facilityTypeId: '01990000-0000-7000-8000-000000000002',
      name: 'Skola',
      addressLine1: 'Gatan 1',
      addressLine2: null,
      postalCode: '111 22',
      city: 'Stockholm',
      countryCode,
      fulfillmentSiteId: '01990000-0000-7000-8000-000000000001',
      capacity: null,
      capacityUnit: null,
    });
    expect(createFacilityRequestSchema.safeParse(body('SE')).success).toBe(true);
    for (const bad of ['EU', 'ZZ', 'QQ', 'se'])
      expect(createFacilityRequestSchema.safeParse(body(bad)).success).toBe(false);
  });
});
