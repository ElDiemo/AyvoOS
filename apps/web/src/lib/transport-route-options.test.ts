import type { TransportRate } from '@ayvo/types';
import { describe, expect, it } from 'vitest';
import { ratesForHotel, ratesForZone } from './transport-route-options';

const rate = (o: Partial<TransportRate>): TransportRate => ({
  code: 'TR-000001',
  carrier: 'PPL',
  service: 'Parcel',
  siteCode: 'CZ-PREROV-01',
  countryCode: 'CZ',
  postalFrom: null,
  postalTo: null,
  direction: 'OUTBOUND',
  model: 'PER_CRATE',
  palletUnit: null,
  current: null,
  history: [],
  ...o,
});
const all = rate({ code: 'TR-ALL' });
const ranged = rate({ code: 'TR-750', postalFrom: '75000', postalTo: '75099' });
const back = rate({ code: 'TR-BACK', direction: 'RETURN' });
const sk = rate({ code: 'TR-SK', countryCode: 'SK' });
const rates = [all, ranged, back, sk];
const zone = {
  direction: 'OUTBOUND',
  siteCode: 'CZ-PREROV-01',
  countryCode: 'CZ',
  postalFrom: '',
  postalTo: '',
};

describe('ratesForZone', () => {
  it('the whole country: only whole-country rates of that direction, site and country', () => {
    expect(ratesForZone(rates, zone).options.map((r) => r.code)).toEqual(['TR-ALL']);
  });
  it('a postal range inside a ranged rate: both fit; outside it only the country rate', () => {
    expect(
      ratesForZone(rates, { ...zone, postalFrom: '75000', postalTo: '75049' }).options.map(
        (r) => r.code,
      ),
    ).toEqual(['TR-ALL', 'TR-750']);
    expect(
      ratesForZone(rates, { ...zone, postalFrom: '11000', postalTo: '11099' }).options.map(
        (r) => r.code,
      ),
    ).toEqual(['TR-ALL']);
  });
  it('the reason when nothing fits: direction, site/country, postal range', () => {
    expect(ratesForZone([all], { ...zone, direction: 'RETURN' }).reason).toEqual({
      kind: 'DIRECTION',
    });
    expect(ratesForZone(rates, { ...zone, countryCode: 'AT' }).reason).toEqual({ kind: 'SITE' });
    expect(
      ratesForZone([ranged], { ...zone, postalFrom: '11000', postalTo: '11099' }).reason,
    ).toEqual({
      kind: 'POSTAL',
    });
  });
});

describe('ratesForHotel', () => {
  const hotel = { siteCode: 'CZ-PREROV-01', countryCode: 'CZ', postalCode: '750 02' };
  it("the hotel's site, country and postal code; the direction apart", () => {
    expect(ratesForHotel(rates, hotel, 'OUTBOUND').options.map((r) => r.code)).toEqual([
      'TR-ALL',
      'TR-750',
    ]);
    expect(ratesForHotel(rates, hotel, 'RETURN').options.map((r) => r.code)).toEqual(['TR-BACK']);
    expect(
      ratesForHotel(rates, { ...hotel, postalCode: '110 00' }, 'OUTBOUND').options.map(
        (r) => r.code,
      ),
    ).toEqual(['TR-ALL']);
  });
  it('the reason: unknown site, another site, no rate for the zone', () => {
    expect(ratesForHotel(rates, { ...hotel, siteCode: null }, 'OUTBOUND').reason).toEqual({
      kind: 'NO_SITE',
    });
    expect(ratesForHotel(rates, { ...hotel, siteCode: 'E2E-DE' }, 'OUTBOUND').reason).toEqual({
      kind: 'HOTEL_SITE',
    });
    expect(ratesForHotel([ranged], { ...hotel, postalCode: '110 00' }, 'OUTBOUND').reason).toEqual({
      kind: 'HOTEL_ZONE',
    });
  });
});
