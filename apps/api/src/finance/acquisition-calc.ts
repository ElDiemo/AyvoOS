import {
  shipmentsByDirection,
  shipmentsFit,
  type AcquisitionLine,
  type AcquisitionPreview,
  type AcquisitionPreviewRequest,
  type TransportRate,
} from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { effectiveAt } from './billing-settings.service.js';
import { selectRoute, type RouteRow } from './transport-route-select.js';
import { quoteTransport } from './transport-quote.js';
import { toVersion, type RateRow } from './transport-rates.service.js';

const D = (v: string | number) => new Prisma.Decimal(v);
const money = (d: Prisma.Decimal) => d.toDecimalPlaces(2).toFixed(2);

export interface PriceRow {
  revision: bigint;
  currency: string;
  pricePerRoomMonth: Prisma.Decimal;
  effectiveFrom: Date;
  recordedAt: Date;
}

/**
 * The internal acquisition calculation of one month (pure; unit tested). Revenue = rooms × the
 * price per room and month (the user's own, or Finance's default price list for the currency in
 * force on the 1st, as known at `asOf`). Costs in CZK: direct costs (a manual estimate in this
 * cut), transport there and back (the crates estimated per month × the rate of the ZONE default
 * route of the site and the prospect's address — a prospect has no hotel exception), commission
 * (% of revenue). Anything unknown is MISSING and leaves costs and contribution null — never a
 * partial figure as the result. A TEST rate is an estimate apart, never counted. Another currency
 * than CZK is shown, never converted: the contribution is then not computed (incomparable).
 */
export function computeAcquisition(
  req: AcquisitionPreviewRequest,
  data: {
    priceList: readonly PriceRow[];
    routes: readonly RouteRow[];
    rates: readonly RateRow[];
    asOf: Date;
  },
): AcquisitionPreview {
  const first = `${req.month}-01`;
  const firstDate = new Date(`${first}T00:00:00.000Z`);
  const lines: AcquisitionLine[] = [];
  const line = (
    l: Omit<AcquisitionLine, 'estimate' | 'monthlyEstimate'> & {
      estimate?: string | null;
      monthlyEstimate?: boolean;
    },
  ) => lines.push({ estimate: null, monthlyEstimate: false, ...l });

  // Revenue.
  const listed = effectiveAt(
    data.priceList.filter((p) => p.currency === req.currency),
    firstDate,
    data.asOf,
  );
  const price =
    req.manualPricePerRoomMonth !== null
      ? { amount: D(req.manualPricePerRoomMonth), origin: 'MANUAL' as const, detail: null }
      : listed
        ? {
            amount: listed.pricePerRoomMonth,
            origin: 'DEFAULT_PRICE_LIST' as const,
            detail: `výchozí ceník ${req.currency}, revize ${listed.revision} od ${listed.effectiveFrom
              .toISOString()
              .slice(0, 7)}`,
          }
        : null;
  const revenue = price && req.rooms !== null ? price.amount.times(req.rooms) : null;
  line({
    key: 'REVENUE',
    origin: price ? price.origin : 'MISSING',
    detail: price
      ? `${req.rooms ?? '?'} pokojů × ${money(price.amount).replace('.', ',')} ${req.currency}${price.detail ? ` (${price.detail})` : ''}`
      : `chybí cena za pokoj (výchozí ceník ${req.currency} nemá platnou verzi)`,
    currency: req.currency,
    amount: revenue ? money(revenue) : null,
    status: revenue ? 'OK' : 'MISSING',
  });

  // Direct costs: a manual estimate in this cut.
  line({
    key: 'DIRECT',
    origin: req.directCostMonth !== null ? 'MANUAL_ESTIMATE' : 'MISSING',
    detail: null,
    currency: 'CZK',
    amount: req.directCostMonth !== null ? money(D(req.directCostMonth)) : null,
    status: req.directCostMonth !== null ? 'OK' : 'MISSING',
  });

  // Transport there and back: the zone default route of the site and the prospect's address.
  const tr = req.transport;
  const rateByCode = new Map(data.rates.map((r) => [r.code, r]));
  const visits = shipmentsByDirection(tr);
  for (const [key, direction, crates] of [
    ['TRANSPORT_OUT', 'OUTBOUND', tr.cratesPerMonth],
    ['TRANSPORT_RETURN', 'RETURN', tr.returnCratesPerMonth],
  ] as const) {
    const shipments = visits[direction];
    if (tr.siteCode === null || tr.countryCode === null || !tr.postalCode || crates === null) {
      line({
        key,
        origin: 'MISSING',
        detail: crates === null ? 'chybí odhad beden za měsíc' : 'chybí provozovna nebo adresa',
        currency: 'CZK',
        amount: null,
        status: 'MISSING',
      });
      continue;
    }
    if (crates === 0) {
      line({
        key,
        origin: 'MANUAL_ESTIMATE',
        detail: '0 beden',
        currency: 'CZK',
        amount: '0.00',
        status: 'OK',
      });
      continue;
    }
    // One price for the whole trip (or unknown whether the return is in it): the return is not
    // priced from a second rate — never a complete result from two tariffs for one trip.
    if (direction === 'RETURN' && tr.returnMode === 'WITH_DELIVERY_JOINT_PRICE') {
      line({
        key,
        origin: 'MISSING',
        detail:
          'svoz při dodání za jednu cenu celé cesty (nebo nevíme, zda je svoz v ceně) – společný tarif zatím kalkulace neumí; cenu cesty nezadávejte do obou směrů',
        currency: 'CZK',
        amount: null,
        status: 'JOINT_PRICE',
      });
      continue;
    }
    const choice = selectRoute(
      {
        direction,
        hotelId: '',
        siteCode: tr.siteCode,
        countryCode: tr.countryCode,
        postalCode: tr.postalCode,
      },
      data.routes,
      first,
      data.asOf,
    );
    if (choice.status !== 'OK') {
      line({
        key,
        origin: 'ROUTE_RATE',
        detail:
          choice.status === 'AMBIGUOUS'
            ? 'více výchozích tras se překrývá'
            : 'chybí výchozí trasa provozovny a zóny',
        currency: 'CZK',
        amount: null,
        status: choice.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'NO_ROUTE',
      });
      continue;
    }
    const row = rateByCode.get(choice.rateCode);
    const v = row ? effectiveAt(row.versions, firstDate, data.asOf) : null;
    const detail = `${crates} beden × ${choice.routeCode} → ${choice.rateCode}`;
    if (!row || !v) {
      line({
        key,
        origin: 'ROUTE_RATE',
        detail,
        currency: 'CZK',
        amount: null,
        status: 'MISSING_RATE',
      });
      continue;
    }
    // A pallet tariff depends on the pallets and weights of each shipment — not in the estimate:
    // unpriced. A price per crate is linear in the crates; a PER_SHIPMENT surcharge counts once
    // per shipment, so it needs the month's estimated shipments (never one for the whole month).
    const perShipment = v.surcharges.filter((s) => s.kind === 'PER_SHIPMENT');
    const labels = perShipment.map((s) => s.label).join(', ');
    if (row.model !== 'PER_CRATE' || (perShipment.length > 0 && shipments === null)) {
      line({
        key,
        origin: 'ROUTE_RATE',
        detail:
          row.model !== 'PER_CRATE'
            ? `${detail}: paletový tarif – cena závisí na počtu zásilek a palet v měsíci, který odhad beden neobsahuje`
            : `${detail}: tarif účtuje i za zásilku (${labels}) – zadejte odhad počtu ${
                direction === 'RETURN' && tr.returnMode === 'SEPARATE'
                  ? 'samostatných svozů'
                  : 'návštěv'
              } za měsíc`,
        currency: 'CZK',
        amount: null,
        status: 'SHIPMENTS_UNKNOWN',
      });
      continue;
    }
    const byShipment = perShipment.length > 0;
    // The same rule for both directions, where the count prices the fee: 1 … crates shipments.
    const misfit = byShipment ? shipmentsFit(crates, shipments) : null;
    if (misfit) {
      const shared = direction === 'RETURN' && tr.returnMode === 'WITH_DELIVERY';
      line({
        key,
        origin: 'ROUTE_RATE',
        detail:
          misfit === 'NONE_FOR_CRATES'
            ? `${detail}: 0 návštěv při ${crates} bednách – bedny potřebují aspoň 1 zásilku`
            : `${detail}: ${shipments} návštěv při ${crates} bednách – zásilek může být nejvýše tolik jako beden${
                shared ? ' (svoz při dodání sdílí počet návštěv; jinak zvolte samostatný svoz)' : ''
              }`,
        currency: 'CZK',
        amount: null,
        status: 'SHIPMENTS_INCONSISTENT',
      });
      continue;
    }
    const shown = byShipment
      ? `${detail}, ${shipments} × ${labels} (rozložení beden mezi zásilky nezadané)`
      : detail;
    const q = quoteTransport({
      rate: {
        code: row.code,
        direction: row.direction as TransportRate['direction'],
        model: row.model as TransportRate['model'],
        palletUnit: row.palletUnit as TransportRate['palletUnit'],
      },
      version: toVersion(v),
      crates,
      crateGrossG: null,
      confirmedChargeableKg: null,
      // Finance's own quote: PER_SHIPMENT once per estimated shipment (only when the rate has one).
      shipments: byShipment ? shipments! : 1,
    });
    if (q.status !== 'OK' || q.total === null) {
      line({
        key,
        origin: 'ROUTE_RATE',
        detail: shown,
        currency: 'CZK',
        amount: null,
        status: q.status,
      });
      continue;
    }
    if (v.source === 'TEST') {
      line({
        key,
        origin: 'ROUTE_RATE',
        detail: `${shown} (TESTOVACÍ sazba)`,
        currency: 'CZK',
        amount: null,
        estimate: q.total,
        monthlyEstimate: byShipment,
        status: 'TEST_RATE',
      });
      continue;
    }
    line({
      key,
      origin: 'ROUTE_RATE',
      detail: shown,
      currency: 'CZK',
      amount: q.total,
      monthlyEstimate: byShipment,
      status: 'OK',
    });
  }

  // Commission: % of revenue (in the revenue's currency).
  const pct = req.commission.percent;
  line({
    key: 'COMMISSION',
    origin:
      pct === null ? 'MISSING' : req.commission.origin === 'TERMS' ? 'COMMISSION_TERMS' : 'MANUAL',
    detail: pct === null ? 'chybí sazba provize' : `${pct.replace('.', ',')} % z obratu`,
    currency: req.currency,
    amount: pct !== null && revenue ? money(revenue.times(pct).div(100)) : null,
    status: pct !== null && revenue ? 'OK' : 'MISSING',
  });

  const incomparable = req.currency !== 'CZK';
  const costLines = lines.filter((l) => l.key !== 'REVENUE');
  const complete = lines.every((l) => l.amount !== null);
  const costs =
    !incomparable && costLines.every((l) => l.amount !== null)
      ? costLines.reduce((s, l) => s.plus(l.amount!), D(0))
      : null;
  const contribution = complete && !incomparable && revenue && costs ? revenue.minus(costs) : null;
  return {
    month: req.month,
    currency: req.currency,
    lines,
    revenue: revenue ? money(revenue) : null,
    costs: costs ? money(costs) : null,
    contribution: contribution ? money(contribution) : null,
    contributionPercent:
      contribution && revenue && !revenue.isZero()
        ? contribution.div(revenue).times(100).toDecimalPlaces(2).toFixed(2)
        : null,
    complete: complete && !incomparable,
    incomparable,
  };
}
