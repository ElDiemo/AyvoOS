import type {
  FinanceResultLine,
  FinanceTransportDetail,
  FinanceTransportMovement,
  TransportRate,
} from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { effectiveAt } from './billing-settings.service.js';
import { quoteTransport } from './transport-quote.js';
import { toVersion, type RateRow } from './transport-rates.service.js';

const D = (v: string | number) => new Prisma.Decimal(v);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** The digits of a postal code ("750 02" → "75002"); ranges compare only at the same length. */
export const postalDigits = (p: string) => p.replace(/\D/g, '');

export interface RouteVersionRow {
  effectiveFrom: Date;
  recordedAt: Date;
  revision: bigint;
  rate: { id: string; code: string; siteCode: string; countryCode: string };
}
export interface RouteRow {
  code: string;
  scope: string;
  direction: string;
  siteCode: string | null;
  countryCode: string | null;
  postalFrom: string | null;
  postalTo: string | null;
  hotelId: string | null;
  versions: readonly RouteVersionRow[];
}

export type RouteChoice =
  | { status: 'OK'; source: 'HOTEL' | 'ZONE'; routeCode: string; rateCode: string }
  | {
      status: 'NO_ROUTE' | 'AMBIGUOUS' | 'RATE_ELSEWHERE';
      source: 'HOTEL' | 'ZONE' | null;
      routeCode: string | null;
      rateCode: string | null;
    };

type Where = Pick<
  FinanceTransportMovement,
  'direction' | 'hotelId' | 'siteCode' | 'countryCode' | 'postalCode'
>;

/** A zone route covers the postal code: the whole country, or a range of the same length. */
function covers(r: RouteRow, postal: string) {
  if (r.postalFrom === null || r.postalTo === null) return true;
  const p = postalDigits(postal);
  return p.length === r.postalFrom.length && r.postalFrom <= p && p <= r.postalTo;
}

/**
 * The route of one movement on its day, as known at `asOf` (ADR 0051; pure):
 * 1. the hotel's exception for the direction, when a version of it is in force on the day — its
 *    rate must serve the movement's site and country, else RATE_ELSEWHERE (e.g. the hotel moved to
 *    another site): never a silent fall-back to the zone default;
 * 2. else the zone routes of the movement's site + country in force on the day: a postal range
 *    beats the whole country; several at the most specific level are AMBIGUOUS, none NO_ROUTE.
 */
export function selectRoute(
  m: Where,
  routes: readonly RouteRow[],
  day: string,
  asOf: Date,
): RouteChoice {
  const date = dayDate(day);
  const inForce = (r: RouteRow) => effectiveAt(r.versions, date, asOf);
  const hotel = routes.find(
    (r) => r.scope === 'HOTEL' && r.direction === m.direction && r.hotelId === m.hotelId,
  );
  const hv = hotel ? inForce(hotel) : null;
  if (hotel && hv) {
    const ok = hv.rate.siteCode === m.siteCode && hv.rate.countryCode === m.countryCode;
    return ok
      ? { status: 'OK', source: 'HOTEL', routeCode: hotel.code, rateCode: hv.rate.code }
      : {
          status: 'RATE_ELSEWHERE',
          source: 'HOTEL',
          routeCode: hotel.code,
          rateCode: hv.rate.code,
        };
  }
  const zone = routes
    .filter(
      (r) =>
        r.scope === 'ZONE' &&
        r.direction === m.direction &&
        r.siteCode === m.siteCode &&
        r.countryCode === m.countryCode &&
        covers(r, m.postalCode),
    )
    .map((r) => ({ r, v: inForce(r) }))
    .filter((x) => x.v !== null);
  const ranged = zone.filter((x) => x.r.postalFrom !== null);
  const best = ranged.length > 0 ? ranged : zone;
  if (best.length === 0)
    return { status: 'NO_ROUTE', source: null, routeCode: null, rateCode: null };
  if (best.length > 1)
    return { status: 'AMBIGUOUS', source: 'ZONE', routeCode: null, rateCode: null };
  return {
    status: 'OK',
    source: 'ZONE',
    routeCode: best[0]!.r.code,
    rateCode: best[0]!.v!.rate.code,
  };
}

const LABEL = {
  OUTBOUND: 'Doprava tam (předáno dopravci)',
  RETURN: 'Svoz zpět (vrácené bedny)',
} as const;

/**
 * The transport lines of a month (pure; unit tested): each movement by its own route and the rate
 * version in force on its day as known at `asOf`, priced by the shared `quoteTransport`. One line
 * per direction — its amount only when every movement is priced (else MISSING_RATE, amount null);
 * returned containers without an order are a separate unpriced line. A TEST rate is flagged on the
 * line's label and in the details, never presented as a production price. W1 weights are not read
 * here, so a pallet tariff stays MISSING_WEIGHT (visible) until a later step.
 */
export function priceTransport(input: {
  movements: readonly FinanceTransportMovement[];
  unattributedReturns: readonly { count: number }[];
  routes: readonly RouteRow[];
  rates: readonly RateRow[];
  asOf: Date;
}): { lines: FinanceResultLine[]; details: FinanceTransportDetail[] } {
  const rateByCode = new Map(input.rates.map((r) => [r.code, r]));
  const details: FinanceTransportDetail[] = input.movements.map((m) => {
    const choice = selectRoute(m, input.routes, m.day, input.asOf);
    const base = {
      direction: m.direction,
      day: m.day,
      ref: m.ref,
      hotelCode: m.hotelCode,
      siteCode: m.siteCode,
      zone: `${m.countryCode} ${m.postalCode}`,
      crates: m.crates,
      routeSource: choice.source,
      routeCode: choice.routeCode,
      rateCode: choice.rateCode,
      test: false,
      amount: null,
    };
    if (choice.status !== 'OK') return { ...base, status: choice.status };
    const row = rateByCode.get(choice.rateCode);
    const version = row ? effectiveAt(row.versions, dayDate(m.day), input.asOf) : null;
    if (!row || !version) return { ...base, status: 'MISSING_RATE' as const };
    const q = quoteTransport({
      rate: {
        code: row.code,
        direction: row.direction as TransportRate['direction'],
        model: row.model as TransportRate['model'],
        palletUnit: row.palletUnit as TransportRate['palletUnit'],
      },
      version: toVersion(version),
      crates: m.crates,
      crateGrossG: null,
      confirmedChargeableKg: null,
    });
    return {
      ...base,
      test: version.source === 'TEST',
      status: q.status,
      amount: q.status === 'OK' && q.total !== null ? q.total : null,
    };
  });

  const lines: FinanceResultLine[] = (['OUTBOUND', 'RETURN'] as const).map((direction) => {
    const mine = details.filter((d) => d.direction === direction);
    const priced = mine.every((d) => d.amount !== null);
    const test = mine.some((d) => d.test);
    const crates = mine.reduce((s, d) => s + d.crates, 0);
    return {
      group: 'DIRECT',
      origin: 'CALCULATED',
      kind: 'TRANSPORT',
      key: direction,
      label: test ? `${LABEL[direction]} – TESTOVACÍ sazby` : LABEL[direction],
      quantity: String(crates),
      unit: 'bedna',
      amount: priced
        ? mine
            .reduce((s, d) => s.plus(d.amount!), D(0))
            .toDecimalPlaces(2)
            .toFixed(2)
        : null,
      status: priced ? 'OK' : 'MISSING_RATE',
    };
  });
  const other = input.unattributedReturns.reduce((s, u) => s + u.count, 0);
  if (other > 0)
    lines.push({
      group: 'DIRECT',
      origin: 'CALCULATED',
      kind: 'TRANSPORT',
      key: 'RETURN_UNATTRIBUTED',
      label: 'Vrácené obaly bez zakázky – bez zóny, nelze ocenit',
      quantity: String(other),
      unit: 'ks',
      amount: null,
      status: 'NOT_AVAILABLE',
    });
  return { lines, details };
}
