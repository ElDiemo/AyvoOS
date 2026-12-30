import type { TransportRate } from '@ayvo/types';

/**
 * Which transport rates a route may point to (ADR 0051) — the same rules the API checks, applied
 * in the form so the user sees only fitting rates and, when none fits, why:
 * - a zone route: the same direction, site and country; a rate with a postal range only for a
 *   route inside it (equal-length digits);
 * - a hotel exception: the same direction, the hotel's serving site and country, and a rate that
 *   covers the hotel's postal code (else the result would say RATE_ELSEWHERE).
 */
export type NoRateReason =
  | { kind: 'DIRECTION' }
  | { kind: 'SITE' }
  | { kind: 'POSTAL' }
  | { kind: 'HOTEL_SITE' }
  | { kind: 'HOTEL_ZONE' }
  | { kind: 'NO_SITE' };

const digits = (p: string) => p.replace(/\D/g, '');
const coversCode = (r: Pick<TransportRate, 'postalFrom' | 'postalTo'>, code: string) =>
  r.postalFrom === null ||
  (code.length === r.postalFrom.length && r.postalFrom <= code && code <= r.postalTo!);

export function ratesForZone(
  rates: readonly TransportRate[],
  z: {
    direction: string;
    siteCode: string;
    countryCode: string;
    postalFrom: string;
    postalTo: string;
  },
): { options: TransportRate[]; reason: NoRateReason | null } {
  const dir = rates.filter((r) => r.direction === z.direction);
  if (dir.length === 0) return { options: [], reason: { kind: 'DIRECTION' } };
  const here = dir.filter((r) => r.siteCode === z.siteCode && r.countryCode === z.countryCode);
  if (here.length === 0) return { options: [], reason: { kind: 'SITE' } };
  const from = z.postalFrom.trim();
  const to = z.postalTo.trim();
  const options = here.filter(
    (r) =>
      r.postalFrom === null ||
      (from !== '' &&
        to !== '' &&
        from.length === r.postalFrom.length &&
        to.length === r.postalFrom.length &&
        r.postalFrom <= from &&
        to <= r.postalTo!),
  );
  return { options, reason: options.length === 0 ? { kind: 'POSTAL' } : null };
}

export function ratesForHotel(
  rates: readonly TransportRate[],
  h: { siteCode: string | null; countryCode: string; postalCode: string },
  direction: string,
): { options: TransportRate[]; reason: NoRateReason | null } {
  if (h.siteCode === null) return { options: [], reason: { kind: 'NO_SITE' } };
  const dir = rates.filter((r) => r.direction === direction);
  if (dir.length === 0) return { options: [], reason: { kind: 'DIRECTION' } };
  const site = dir.filter((r) => r.siteCode === h.siteCode);
  if (site.length === 0) return { options: [], reason: { kind: 'HOTEL_SITE' } };
  const code = digits(h.postalCode);
  const options = site.filter((r) => r.countryCode === h.countryCode && coversCode(r, code));
  return { options, reason: options.length === 0 ? { kind: 'HOTEL_ZONE' } : null };
}

/** One line of a rate in a select or a row: code, carrier and service, its zone; TEST marked. */
export function rateLabel(r: TransportRate, withTest = true) {
  const zone = r.postalFrom ? `${r.countryCode} ${r.postalFrom}–${r.postalTo}` : r.countryCode;
  // A select option cannot hold a badge: there the TEST mark is text (a row shows a badge).
  const test = withTest && r.current?.source === 'TEST' ? ' · TEST' : '';
  return `${r.code} · ${r.carrier} ${r.service} · ${r.siteCode} → ${zone}${test}`;
}
