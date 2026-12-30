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
  rate: {
    id: string;
    code: string;
    siteCode: string;
    countryCode: string;
    postalFrom: string | null;
    postalTo: string | null;
  };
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
      /** AMBIGUOUS: the zone routes that all fit (for the settings screen). */
      candidates?: string[];
    };

type Where = Pick<
  FinanceTransportMovement,
  'direction' | 'hotelId' | 'siteCode' | 'countryCode' | 'postalCode'
>;

/**
 * A zone route or a rate covers the postal code: the whole country, or a range of the same length
 * (one rule for both).
 */
function covers(r: { postalFrom: string | null; postalTo: string | null }, postal: string) {
  if (r.postalFrom === null || r.postalTo === null) return true;
  const p = postalDigits(postal);
  return p.length === r.postalFrom.length && r.postalFrom <= p && p <= r.postalTo;
}

/**
 * The route of one movement on its day, as known at `asOf` (ADR 0051; pure):
 * 1. the hotel's exception for the direction, when a version of it is in force on the day — its
 *    rate must serve the movement's site, country AND the order's postal code (the rate's own
 *    range, the zone rule), else RATE_ELSEWHERE (e.g. the hotel moved within the country): never
 *    a silent fall-back to the zone default;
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
    const ok =
      hv.rate.siteCode === m.siteCode &&
      hv.rate.countryCode === m.countryCode &&
      covers(hv.rate, m.postalCode);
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
    return {
      status: 'AMBIGUOUS',
      source: 'ZONE',
      routeCode: null,
      rateCode: null,
      candidates: best.map((x) => x.r.code).sort(),
    };
  return {
    status: 'OK',
    source: 'ZONE',
    routeCode: best[0]!.r.code,
    rateCode: best[0]!.v!.rate.code,
  };
}

const LABEL = {
  OUTBOUND: 'Doprava tam (předáno dopravci)',
  RETURN: 'Svoz zpět – bez dokladu přepravy (nepotvrzeno)',
} as const;

/**
 * The transport lines of a month (pure; unit tested). Each movement by its own route and the rate
 * version in force on its day as known at `asOf`, priced by the shared `quoteTransport`:
 * - only an OUTBOUND movement handed to the carrier, priced by a non-TEST rate, has an `amount`
 *   counted in the economics;
 * - a TEST rate gives only an `estimate` (status TEST_RATE): shown in the breakdown, never in a
 *   line, a total or the completeness — the movement counts as unpriced;
 * - a RETURN is a scanned crate, not a proven paid transport (the hotel may have brought it): its
 *   price is only an explicit `estimate` (UNCONFIRMED_RETURN); the RETURN line keeps the crate
 *   count and stays NOT_AVAILABLE until a transport is documented (a later step) — 0.00 only
 *   when nothing came back.
 * One OUTBOUND line: its amount only when every movement has one (else MISSING_RATE). Returned
 * containers without an order are a separate unpriced line. W1 weights are not read here, so a
 * pallet tariff stays MISSING_WEIGHT (visible) until a later step.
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
      estimate: null,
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
    const test = version.source === 'TEST';
    if (q.status !== 'OK' || q.total === null) return { ...base, test, status: q.status };
    if (m.direction === 'RETURN')
      return { ...base, test, status: 'UNCONFIRMED_RETURN' as const, estimate: q.total };
    if (test) return { ...base, test, status: 'TEST_RATE' as const, estimate: q.total };
    return { ...base, status: 'OK' as const, amount: q.total };
  });

  const out = details.filter((d) => d.direction === 'OUTBOUND');
  const back = details.filter((d) => d.direction === 'RETURN');
  const crates = (ds: FinanceTransportDetail[]) => String(ds.reduce((s, d) => s + d.crates, 0));
  const outPriced = out.every((d) => d.amount !== null);
  const lines: FinanceResultLine[] = [
    {
      group: 'DIRECT',
      origin: 'CALCULATED',
      kind: 'TRANSPORT',
      key: 'OUTBOUND',
      label: LABEL.OUTBOUND,
      quantity: crates(out),
      unit: 'bedna',
      amount: outPriced
        ? out
            .reduce((s, d) => s.plus(d.amount!), D(0))
            .toDecimalPlaces(2)
            .toFixed(2)
        : null,
      status: outPriced ? 'OK' : 'MISSING_RATE',
    },
    {
      group: 'DIRECT',
      origin: 'CALCULATED',
      kind: 'TRANSPORT',
      key: 'RETURN',
      label: LABEL.RETURN,
      quantity: crates(back),
      unit: 'bedna',
      amount: back.length === 0 ? '0.00' : null,
      status: back.length === 0 ? 'OK' : 'NOT_AVAILABLE',
    },
  ];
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
