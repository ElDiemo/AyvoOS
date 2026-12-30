import type { OfferCostLine, OfferEconomics, OfferHotel, OfferScenario } from '@ayvo/types';
import { Prisma } from '../generated/finance-prisma/client.js';
import { planVisits, priceTransportPlan, type PricedRate } from './offer-quote.js';

/**
 * The AYVO economic model of an offer (doc 072), pure and exact. One or more hotels; each hotel
 * row has its own consumption, costs and logistics (identical hotels are counted `count` times,
 * never merged into one shipment); central overhead counts ONCE for the company. The steady month
 * prices the PLANNED filling from consumption — whole crates only shape the transport and the
 * hotel's initial stock (never a monthly over-stock). Every line names its calculation.
 */
type Dec = Prisma.Decimal;
const D = (v: string | number | Dec) => new Prisma.Decimal(v);
const ZERO = D(0);
const m2 = (d: Dec) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
const q3 = (d: Dec) => d.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP).toFixed();
const pct = (d: Dec) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN).toFixed(2);

/** A resolved numeric input: its value (null = missing) and whether it is an estimate. */
export interface P {
  value: Dec | null;
  estimated: boolean;
  label: string;
}
export type Params = Record<
  | 'bottleMl'
  | 'residualPercent'
  | 'fillLossPercent'
  | 'crateCapacity'
  | 'crateRoundsInCirculation'
  | 'stressExchangesPerRoomMonth'
  | 'labourPerExchangeCzk'
  | 'washingTechPerExchangeCzk'
  | 'damagePerExchangeCzk'
  | 'otherOpsPerRoomMonthCzk'
  | 'inboundFreightPerRoomMonthCzk'
  | 'hotelFixedMonthCzk'
  | 'centralOverheadMonthCzk'
  | 'commercialReservePercent'
  | 'targetMarginPercent'
  | 'commissionPercent'
  | 'priceStep'
  | 'bottleCzk'
  | 'pumpCzk'
  | 'labelCzk'
  | 'crateCzk'
  | 'holderCzk'
  | 'holdersPerRoom'
  | 'setsInCirculation'
  | 'brandingPerHotelCzk'
  | 'installationPerRoomCzk'
  | 'paybackMonths'
  | 'fxCzkPerEur'
  | 'fxCzkPerSek',
  P
>;

export interface ProgramProduct {
  key: string;
  label: string;
  normsMl: Record<OfferScenario, Dec>;
  estimated: boolean;
  /** CZK per litre of the cosmetics (converted by the set rate), or null. */
  czkPerLitre: Dec | null;
  priceSource: string;
  priceEstimated: boolean;
}

/**
 * Why the real route selection of Kalkulace nabídky found no rate line for a direction (shown in
 * the breakdown; the directions are independent).
 */
export type RouteGap =
  | { reason: 'NO_SITE'; countryCode: string }
  | { reason: 'SITE_CHOICE'; sites: readonly string[] }
  | { reason: 'NO_ROUTE'; site: string; countryCode: string; postalCode: string | null }
  | { reason: 'POSTAL_NEEDED'; site: string; countryCode: string }
  | { reason: 'AMBIGUOUS'; site: string; routes: readonly string[] }
  | { reason: 'RATE_NOT_FOUND'; site: string; rateCode: string };

export interface HotelTransport {
  outbound: PricedRate | null;
  ret: PricedRate | null;
  source: string;
  /** Per direction without a rate line: why (from the route selection). */
  gaps?: Partial<Record<'OUTBOUND' | 'RETURN', RouteGap>>;
}

type Dir = 'OUTBOUND' | 'RETURN';

export interface CrateWeights {
  grossG: ReadonlyMap<string, string | null>;
  emptyG: ReadonlyMap<string, string | null>;
  /** Programme product key → its linked catalogue product (for the breakdown). */
  productCodes: ReadonlyMap<string, string>;
  /** Why a direction lacks a weight for some product (null = every product known). */
  why: Record<Dir, string | null>;
}
const DIR_WORD: Record<Dir, string> = { OUTBOUND: 'tam', RETURN: 'zpět' };

/** The breakdown's reason for a route gap (never a price). */
function gapText(g: RouteGap, dir: Dir): string {
  switch (g.reason) {
    case 'NO_SITE':
      return `Žádná provozovna nemá trasu do ${g.countryCode}`;
    case 'SITE_CHOICE':
      return `Trasy do této země mají provozovny ${g.sites.join(', ')} – vyberte obsluhující provozovnu`;
    case 'NO_ROUTE':
      return `Provozovna ${g.site}: chybí trasa ${DIR_WORD[dir]} do ${g.countryCode}${g.postalCode ? ` pro PSČ ${g.postalCode}` : ''}`;
    case 'POSTAL_NEEDED':
      return `Provozovna ${g.site}: trasy ${DIR_WORD[dir]} do ${g.countryCode} jsou jen pro rozsahy PSČ – zadejte PSČ hotelu`;
    case 'AMBIGUOUS':
      return `Provozovna ${g.site}: trasa ${DIR_WORD[dir]} není jednoznačná (${g.routes.join(', ')}) – upravte trasy v Nastavení dopravy`;
    case 'RATE_NOT_FOUND':
      return `Provozovna ${g.site}: trasa ${DIR_WORD[dir]} odkazuje na sazbu ${g.rateCode}, která chybí`;
  }
}

/** The breakdown's reason why a selected rate line does not price the plan (never a price). */
function rateText(
  p: PricedRate,
  r: { status: string; total: string | null; test: boolean },
  dir: Dir,
  weightWhy: string | null,
): string {
  const code = p.rate.code;
  if (!p.version) return `sazba ${code} nemá verzi platnou k dnešku`;
  const why =
    r.status === 'OK'
      ? null
      : r.status === 'MISSING_WEIGHT'
        ? dir === 'OUTBOUND'
          ? `paletová sazba ${code} potřebuje hmotnost plné bedny (závoz); ${weightWhy ?? 'hmotnosti beden jsou známé, chybí tára palety'}`
          : `paletová sazba ${code} potřebuje hmotnost vratky (bedna s lahvemi); ${weightWhy ?? 'hmotnosti beden jsou známé, chybí tára palety'}`
        : r.status === 'NO_BAND'
          ? `hmotnost je mimo pásma sazby ${code}`
          : `sazba ${code} je neúplná (chybí cena za bednu, pásma nebo údaje palety)`;
  // A TEST tariff stays visible also when it does not price; a figure only when one was computed.
  if (r.test)
    return why
      ? `sazba ${code} je TEST tarif – do kalkulace se nepočítá; navíc ${why}`
      : `sazba ${code} je TEST tarif (orientačně ${m2(D(r.total!).div(12))} Kč/měsíc) – do kalkulace se nepočítá`;
  return why ?? `sazba ${code} nelze ocenit`;
}

/**
 * Labour by capacity (method B): minutes per exchange (Σ activities) × the blended hourly cost of
 * who does the work. `owner` is the economic cost of replacing the owner (cash 0).
 */
export interface LabourCapacity {
  minutesPerExchange: Dec | null;
  /** Hourly cost weighted by shares: employee, external, owner (economic). */
  employeeHourly: Dec | null;
  externalHourly: Dec | null;
  ownerHourly: Dec | null;
  source: string;
  estimated: boolean;
}

export interface EconomicsInput {
  labour?: LabourCapacity | null;
  /** Further company-wide monthly costs shown apart (administration, management): once. */
  extraCentral?: readonly {
    key: string;
    label: string;
    source: string;
    amount: Dec;
    estimated: boolean;
  }[];
  hotels: readonly OfferHotel[];
  scenario: OfferScenario;
  stress: boolean;
  products: readonly ProgramProduct[] | null;
  params: Params;
  /** Per hotel row: the route rates, or null. */
  transport: readonly (HotelTransport | null)[];
  /**
   * Crate weights from the catalogue (W1 via the core contract), per programme product key: the
   * full crate out, the derived returned crate back (owner 2026-12-29). Absent = none taken;
   * an unknown weight is null (never 0) and `why` says why per direction.
   */
  crateWeights?: CrateWeights;
  /** CZK per unit of the offer currency (1 for CZK); null = missing. */
  fx: Dec | null;
  fxEstimated: boolean;
  method: 'ECONOMIC' | 'CONTRIBUTION';
}

interface HotelCalc {
  /** Method B: hours a month and their cost split (CZK), else null. */
  labourHours: Dec | null;
  labourSplit: { employee: Dec; external: Dec; owner: Dec } | null;
  /** Bottles exchanged per product a month (for the stock simulation). */
  perProduct: { key: string; exchanges: Dec }[];
  guestNights: Dec;
  usedLitresYear: Dec | null;
  exchanges: Dec | null;
  purchased: Dec | null;
  cratesPerDelivery: number | null;
  lines: OfferCostLine[];
  direct: Dec | null;
  investment: Dec | null;
  amortisation: Dec | null;
}

const line = (
  key: string,
  group: OfferCostLine['group'],
  label: string,
  source: string,
  amount: Dec | null,
  estimated: boolean,
  quantity: Dec | null = null,
  unit: string | null = null,
): OfferCostLine => ({
  key,
  group,
  label,
  source,
  quantity: quantity === null ? null : q3(quantity),
  unit,
  amount: amount === null ? null : m2(amount),
  estimated,
});

/** One hotel (of a row) for one month under a scenario. */
function hotelMonth(input: EconomicsInput, i: number, scenario: OfferScenario): HotelCalc {
  const h = input.hotels[i]!;
  const p = input.params;
  const v = (k: keyof Params) => p[k].value;
  const est = (...ks: (keyof Params)[]) => ks.some((k) => p[k].estimated);
  const guestNights = D(h.rooms)
    .times(h.operatingDays)
    .times(D(h.occupancyPercent).div(100))
    .times(h.guestsPerOccupiedRoom);
  const lines: OfferCostLine[] = [];
  const products = input.products ?? [];
  const bottleL = v('bottleMl')?.div(1000) ?? null;
  const residual = v('residualPercent')?.div(100) ?? null;
  const loss = v('fillLossPercent')?.div(100) ?? null;
  const usable = bottleL && residual !== null ? bottleL.times(D(1).minus(residual)) : null;

  // Consumption → exchanges → filled and purchased litres, per product.
  const planTotal = products.reduce((s, x) => s.plus(x.normsMl.PLAN), ZERO);
  let usedYear = ZERO;
  let exchanges = ZERO;
  let purchased = ZERO;
  const perProduct: { key: string; exchanges: Dec }[] = [];
  for (const x of products) {
    let ex: Dec | null = null;
    let used: Dec | null = null;
    if (input.stress && v('stressExchangesPerRoomMonth') && usable && !planTotal.isZero()) {
      ex = v('stressExchangesPerRoomMonth')!.times(h.rooms).times(x.normsMl.PLAN).div(planTotal);
      used = ex.times(usable).times(12);
    } else if (!input.stress && usable) {
      used = guestNights.times(x.normsMl[scenario]).div(1000);
      ex = used.div(12).div(usable);
    }
    if (ex === null || used === null || !bottleL || loss === null) {
      lines.push(
        line(
          `COSMETICS:${x.key}`,
          'VARIABLE',
          `Kosmetika – ${x.label}`,
          'Chybí objem lahve, zbytek nebo ztráty při plnění.',
          null,
          false,
        ),
      );
      continue;
    }
    const filled = ex.times(bottleL);
    const bought = filled.div(D(1).minus(loss));
    usedYear = usedYear.plus(used);
    exchanges = exchanges.plus(ex);
    purchased = purchased.plus(bought);
    perProduct.push({ key: x.key, exchanges: ex });
    lines.push(
      line(
        `COSMETICS:${x.key}`,
        'VARIABLE',
        `Kosmetika – ${x.label}`,
        x.czkPerLitre
          ? `${q3(bought)} l nakoupeno (${q3(filled)} l naplněno ÷ (1 − ztráty)) × ${m2(x.czkPerLitre)} Kč/l (${x.priceSource})`
          : 'Chybí cena kosmetiky.',
        x.czkPerLitre ? bought.times(x.czkPerLitre) : null,
        x.priceEstimated || x.estimated || est('bottleMl', 'residualPercent', 'fillLossPercent'),
        bought,
        'l',
      ),
    );
  }
  const exchangesKnown = products.length > 0 && perProduct.length === products.length;
  const perExchange = (k: keyof Params, key: string, label: string) =>
    lines.push(
      line(
        key,
        'VARIABLE',
        label,
        !exchangesKnown
          ? 'Počet výměn není znám (chybí program, normy nebo parametry lahve).'
          : v(k)
            ? `${q3(exchanges)} výměn × ${v(k)!.toFixed()} Kč (${p[k].label})`
            : `Chybí: ${p[k].label}.`,
        v(k) && exchangesKnown ? exchanges.times(v(k)!) : null,
        est(k),
        exchanges,
        'výměna',
      ),
    );
  // Labour: ONE method — the summary rate per exchange (A) or time norms × hourly costs (B).
  let labourHours: Dec | null = null;
  let labourSplit: HotelCalc['labourSplit'] = null;
  const lc = input.labour;
  if (lc) {
    const ok =
      exchangesKnown &&
      lc.minutesPerExchange &&
      lc.employeeHourly &&
      lc.externalHourly &&
      lc.ownerHourly;
    if (ok) {
      labourHours = exchanges.times(lc.minutesPerExchange!).div(60);
      labourSplit = {
        employee: labourHours.times(lc.employeeHourly!),
        external: labourHours.times(lc.externalHourly!),
        owner: labourHours.times(lc.ownerHourly!),
      };
    }
    const cost = labourSplit
      ? labourSplit.employee.plus(labourSplit.external).plus(labourSplit.owner)
      : null;
    lines.push(
      line(
        'LABOUR',
        'VARIABLE',
        'Práce podle časových norem a kapacity (ekonomický náklad)',
        ok
          ? `${q3(labourHours!)} h (${q3(exchanges)} výměn × ${lc.minutesPerExchange!.toFixed()} min) × sazby podle podílů (${lc.source}); práce majitele v ekonomické hodnotě náhrady`
          : 'Chybí časové normy, hodinové sazby nebo podíly (metoda B).',
        cost,
        lc.estimated,
        labourHours,
        'h',
      ),
    );
  } else perExchange('labourPerExchangeCzk', 'LABOUR', 'Práce (souhrnná sazba na výměnu)');
  perExchange(
    'washingTechPerExchangeCzk',
    'WASHING_TECH',
    'Mytí – voda, chemie, energie (bez práce)',
  );
  perExchange('damagePerExchangeCzk', 'DAMAGE', 'Poškození a ztráty');
  const perRoom = (k: keyof Params, key: string, label: string) =>
    lines.push(
      line(
        key,
        'VARIABLE',
        label,
        v(k)
          ? `${h.rooms} pokojů × ${v(k)!.toFixed()} Kč (${p[k].label})`
          : `Chybí: ${p[k].label}.`,
        v(k) ? v(k)!.times(h.rooms) : null,
        est(k),
        D(h.rooms),
        'pokoj',
      ),
    );
  perRoom('otherOpsPerRoomMonthCzk', 'OTHER_OPS', 'Ostatní provoz');
  perRoom('inboundFreightPerRoomMonthCzk', 'INBOUND', 'Příchozí doprava od výrobce');

  // Transport: this hotel's own plan over a year (whole crates per delivery; returns apart).
  // A route price is a planning figure (returns assumed equal to the exchanges) — always marked
  // estimated, never a verified cost.
  const cap = v('crateCapacity');
  let cratesPerDelivery: number | null = null;
  const t = input.transport[i];
  const routed: Record<'OUTBOUND' | 'RETURN', Dec | null> = { OUTBOUND: null, RETURN: null };
  /** Why a selected rate line did not price (per direction), for the breakdown. */
  const unpriced: Record<Dir, string | null> = { OUTBOUND: null, RETURN: null };
  let planned = false;
  const noLink =
    'kalkulace nemá z katalogu hmotnost (receptury programu bez vazby na katalogový produkt)';
  const weights: CrateWeights = input.crateWeights ?? {
    grossG: new Map(),
    emptyG: new Map(),
    productCodes: new Map(),
    why: { OUTBOUND: noLink, RETURN: noLink },
  };
  /**
   * Only for a priced pallet tariff (a per-crate price never uses a weight): per product the
   * catalogue product and kg per crate this direction was weighed with.
   */
  const weighedBy = (dir: Dir): string => {
    const rate = dir === 'OUTBOUND' ? t?.outbound : t?.ret;
    if (rate?.rate.model !== 'PALLET_BAND') return '';
    const m = dir === 'OUTBOUND' ? weights.grossG : weights.emptyG;
    const each = products
      .map((x) => {
        const g = m.get(x.key);
        return g
          ? `${weights.productCodes.get(x.key) ?? x.key} ${D(g).div(1000).toString()} kg`
          : null;
      })
      .filter((x): x is string => x !== null)
      .join(', ');
    return dir === 'OUTBOUND'
      ? `; kg na bednu z katalogu W1 – plná bedna: ${each}`
      : `; kg na bednu z katalogu W1 – vratka odvozená (tára + prázdné lahve s pumpičkou a etiketou, bez zbytků náplně): ${each}`;
  };
  if (cap && perProduct.length === products.length && products.length > 0) {
    const yearly = (visits: number) =>
      planVisits(
        perProduct.map((x) => ({
          productCode: x.key,
          unitsPerMonth: x.exchanges.times(12),
          capacity: cap.toNumber(),
        })),
        visits,
      );
    const out = yearly(12 * h.deliveriesPerMonth);
    cratesPerDelivery = Math.max(...out.map((x) => x.total));
    planned = true;
    if (t?.outbound) {
      const r = priceTransportPlan({
        plan: out,
        outbound: t.outbound,
        ret: null,
        joint: null,
        grossG: weights.grossG,
        emptyG: weights.emptyG,
      });
      if (r.outbound.status === 'OK' && !r.outbound.test && r.outbound.total)
        routed.OUTBOUND = D(r.outbound.total).div(12);
      else unpriced.OUTBOUND = rateText(t.outbound, r.outbound, 'OUTBOUND', weights.why.OUTBOUND);
    }
    if (t?.ret) {
      const back = yearly(12 * h.returnsPerMonth);
      const r = priceTransportPlan({
        plan: back,
        outbound: null,
        ret: t.ret,
        joint: null,
        grossG: weights.grossG,
        emptyG: weights.emptyG,
      });
      if (r.ret.status === 'OK' && !r.ret.test && r.ret.total)
        routed.RETURN = D(r.ret.total).div(12);
      else unpriced.RETURN = rateText(t.ret, r.ret, 'RETURN', weights.why.RETURN);
    }
  }
  const assumption = 'plánovací předpoklad: vratky = výměny';
  /** Why a direction has no route price: the route selection, then the rate line, then the plan. */
  const unpricedWhy = (dir: Dir): string => {
    const gap = t?.gaps?.[dir];
    if (gap) return gapText(gap, dir);
    const rate = dir === 'OUTBOUND' ? t?.outbound : t?.ret;
    if (!t || !rate) return `Bez trasy ${DIR_WORD[dir]} pro zemi a provozovnu`;
    if (!planned)
      return `${t.source} – bedny nelze naplánovat (chybí kapacita přepravky nebo spotřeba programu)`;
    return `${t.source} – ${unpriced[dir] ?? 'nelze ocenit'}`;
  };
  if (h.transportJointEstimate) {
    // One written price for the whole trip: counted once, the directions are not added.
    lines.push(
      line(
        'TRANSPORT_JOINT',
        'TRANSPORT',
        'Doprava – jedna cena celé cesty (tam i zpět)',
        h.transportJointEstimate.source,
        D(h.transportJointEstimate.value),
        true,
      ),
    );
  } else {
    for (const dir of ['OUTBOUND', 'RETURN'] as const) {
      const e = dir === 'OUTBOUND' ? h.transportOutboundEstimate : h.transportReturnEstimate;
      const name = dir === 'OUTBOUND' ? 'Doprava tam (expedice)' : 'Svoz zpět (vratky)';
      const freq = dir === 'OUTBOUND' ? h.deliveriesPerMonth : h.returnsPerMonth;
      const key = `TRANSPORT_${dir}`;
      // A documented simulation estimate overrides the route for this calculation only.
      if (e)
        lines.push(
          line(
            key,
            'TRANSPORT',
            `${name} – odhad pro simulaci`,
            // Only when the route really prices this direction: the estimate replaces that
            // tariff in this simulation only (never the tariff itself).
            `${e.source}${routed[dir] ? ` (nahrazuje trasu – sazbu ${(dir === 'OUTBOUND' ? t!.outbound : t!.ret)!.rate.code} – jen v této simulaci)` : ''}`,
            D(e.value),
            true,
          ),
        );
      else if (routed[dir])
        lines.push(
          line(
            key,
            'TRANSPORT',
            name,
            `${t!.source}; ${freq}× měsíčně; ${assumption}${weighedBy(dir)}`,
            routed[dir],
            true,
          ),
        );
      else
        lines.push(
          line(
            key,
            'TRANSPORT',
            name,
            `${unpricedWhy(dir)}; lze zadat doložený odhad.`,
            null,
            false,
          ),
        );
    }
  }
  const fixed = v('hotelFixedMonthCzk');
  lines.push(
    line(
      'HOTEL_FIXED',
      'HOTEL_FIXED',
      'Fixní náklady hotelu',
      fixed ? p.hotelFixedMonthCzk.label : `Chybí: ${p.hotelFixedMonthCzk.label}.`,
      fixed,
      est('hotelFixedMonthCzk'),
    ),
  );

  // Returnable equipment: an investment, allocated monthly over the payback horizon.
  const bottles = v('setsInCirculation')
    ? v('setsInCirculation')!.times(h.rooms).times(products.length)
    : null;
  const holders = v('holdersPerRoom') ? v('holdersPerRoom')!.times(h.rooms) : null;
  // Crates in circulation: the crates of one delivery × a documented number of rounds.
  const crates =
    cratesPerDelivery === null || !v('crateRoundsInCirculation')
      ? null
      : D(cratesPerDelivery).times(v('crateRoundsInCirculation')!);
  const parts: [string, Dec | null, Dec | null][] = [
    ['Lahve', bottles, v('bottleCzk')],
    ['Pumpičky', bottles, v('pumpCzk')],
    ['Etikety', bottles, v('labelCzk')],
    ['Držáky', holders, v('holderCzk')],
    ['Přepravky v oběhu', crates, v('crateCzk')],
    ['Branding', D(1), v('brandingPerHotelCzk')],
    ['Instalace', D(h.rooms), v('installationPerRoomCzk')],
  ];
  let equipment: Dec | null = ZERO;
  for (const [, qty, price] of parts)
    equipment = equipment && qty && price ? equipment.plus(qty.times(price)) : null;
  const firstFill =
    bottles && bottleL && loss !== null && products.every((x) => x.czkPerLitre)
      ? products.reduce(
          (s, x) =>
            s.plus(
              D(v('setsInCirculation')!)
                .times(h.rooms)
                .times(bottleL)
                .div(D(1).minus(loss))
                .times(x.czkPerLitre!),
            ),
          ZERO,
        )
      : null;
  const payback = v('paybackMonths');
  const amortisation = equipment && payback && !payback.isZero() ? equipment.div(payback) : null;
  lines.push(
    line(
      'EQUIPMENT',
      'EQUIPMENT',
      'Vratné vybavení – měsíční rozpočítání investice',
      amortisation
        ? `${parts.map(([n, qty, price]) => `${n} ${qty ? q3(qty) : '?'} × ${price ? price.toFixed() : '?'} Kč`).join(' · ')} = ${m2(equipment!)} Kč ÷ ${payback!.toFixed()} měsíců (ekonomická návratnost, ne účetní odpis)`
        : 'Chybí ceny, množství nebo horizont návratnosti vybavení.',
      amortisation,
      est(
        'bottleCzk',
        'pumpCzk',
        'labelCzk',
        'holderCzk',
        'crateCzk',
        'brandingPerHotelCzk',
        'installationPerRoomCzk',
        'holdersPerRoom',
        'setsInCirculation',
        'paybackMonths',
      ),
    ),
  );
  const volumesKnown = products.length > 0 && perProduct.length === products.length;
  const direct = lines.every((l) => l.amount !== null)
    ? lines.reduce((s, l) => s.plus(l.amount!), ZERO)
    : null;
  return {
    labourHours,
    labourSplit,
    perProduct,
    guestNights,
    // Volumes only when every position could be computed (never a false 0).
    usedLitresYear: volumesKnown ? usedYear : null,
    exchanges: volumesKnown ? exchanges : null,
    purchased: volumesKnown ? purchased : null,
    cratesPerDelivery,
    lines,
    direct,
    investment: equipment && firstFill ? equipment.plus(firstFill) : null,
    amortisation,
  };
}

/** Round a price UP to the step (exact). */
export const roundUpToStep = (price: Dec, step: Dec) =>
  price.div(step).toDecimalPlaces(0, Prisma.Decimal.ROUND_UP).times(step);

/**
 * The economics of a price per room and month (offer currency) for the group: everything derived
 * from that one price. `direct` = Σ hotels; `central` once.
 */
export function economicsAt(
  price: Dec,
  rooms: number,
  fx: Dec,
  direct: Dec,
  central: Dec,
  commission: Dec,
  reserve: Dec,
): OfferEconomics {
  const revenue = price.times(rooms);
  const revenueCzk = revenue.times(fx);
  const comm = revenueCzk.times(commission);
  const res = revenueCzk.times(reserve);
  const contribution = revenueCzk.minus(direct).minus(comm).minus(res);
  const result = contribution.minus(central);
  return {
    pricePerRoomMonth: price.toFixed(2),
    pricePerRoomDay: m2(price.times(12).div(365)),
    revenueMonth: m2(revenue),
    revenueYear: m2(revenue.times(12)),
    revenueMonthCzk: m2(revenueCzk),
    commissionMonthCzk: m2(comm),
    reserveMonthCzk: m2(res),
    contributionMonthCzk: m2(contribution),
    contributionPercent: revenueCzk.isZero()
      ? '0.00'
      : pct(contribution.div(revenueCzk).times(100)),
    resultAfterOverheadMonthCzk: m2(result),
    economicMarginPercent: revenueCzk.isZero() ? '0.00' : pct(result.div(revenueCzk).times(100)),
    resultYearCzk: m2(result.times(12)),
  };
}

export interface GroupResult {
  hotels: (HotelCalc & {
    atGroupPrice: { contributionMonthCzk: string; resultMonthCzk: string; loss: boolean } | null;
  })[];
  central: OfferCostLine[];
  roomsTotal: number;
  direct: Dec | null;
  centralAmount: Dec | null;
  recommended: Dec | null;
  breakEven: Dec | null;
  economics: OfferEconomics | null;
  payback: Dec | null;
  investment: Dec | null;
  /** Monthly operating cash: result + equipment allocation + owner's unpaid work (reserve kept). */
  operatingCashMonth: Dec | null;
  /** Costs actually paid each month: costs excl. commission − equipment allocation − owner. */
  paidCostsMonth: Dec | null;
  rateSumTooHigh: boolean;
}

/** The scenario's group totals (direct Σ count × hotel, central once). */
function groupCosts(input: EconomicsInput, scenario: OfferScenario) {
  const hotels = input.hotels.map((_, i) => hotelMonth(input, i, scenario));
  const direct = hotels.every((h) => h.direct)
    ? hotels.reduce((s, h, i) => s.plus(h.direct!.times(input.hotels[i]!.count)), ZERO)
    : null;
  return { hotels, direct };
}

export function computeGroup(
  input: EconomicsInput,
  pricing: { mode: 'TARGET' | 'MANUAL'; manual: Dec | null },
): GroupResult {
  const p = input.params;
  const { hotels, direct } = groupCosts(input, input.scenario);
  const roomsTotal = input.hotels.reduce((s, h) => s + h.rooms * h.count, 0);
  const extra = input.extraCentral ?? [];
  const central = p.centralOverheadMonthCzk.value
    ? extra.reduce((s2, x) => s2.plus(x.amount), p.centralOverheadMonthCzk.value)
    : null;
  const centralLines = [
    line(
      'CENTRAL',
      'CENTRAL',
      'Centrální režie společnosti (jednou za firmu, bez obchodní rezervy)',
      p.centralOverheadMonthCzk.value
        ? p.centralOverheadMonthCzk.label
        : `Chybí: ${p.centralOverheadMonthCzk.label}.`,
      p.centralOverheadMonthCzk.value,
      p.centralOverheadMonthCzk.estimated,
    ),
    ...extra.map((x) => line(x.key, 'CENTRAL', x.label, x.source, x.amount, x.estimated)),
  ];
  const c = p.commissionPercent.value?.div(100) ?? null;
  const r = p.commercialReservePercent.value?.div(100) ?? null;
  const m = p.targetMarginPercent.value?.div(100) ?? null;
  const step = p.priceStep.value;
  const fx = input.fx;
  const base =
    direct && central && c !== null && r !== null && fx ? { direct, central, c, r, fx } : null;
  let rateSumTooHigh = false;
  let recommended: Dec | null = null;
  let breakEven: Dec | null = null;
  if (base && step && m !== null) {
    const share = D(1).minus(m).minus(base.c).minus(base.r);
    if (share.lessThanOrEqualTo(0)) rateSumTooHigh = true;
    else {
      const costs = input.method === 'ECONOMIC' ? base.direct.plus(base.central) : base.direct;
      recommended = roundUpToStep(costs.div(D(roomsTotal).times(share)).div(base.fx), step);
    }
  }
  if (base) {
    const share = D(1).minus(base.c).minus(base.r);
    if (share.greaterThan(0))
      breakEven = base.direct
        .plus(base.central)
        .div(D(roomsTotal).times(share))
        .div(base.fx)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_UP);
  }
  const price = pricing.mode === 'MANUAL' ? pricing.manual : recommended;
  const economics =
    base && price
      ? economicsAt(price, roomsTotal, base.fx, base.direct, base.central, base.c, base.r)
      : null;
  const withGroup = hotels.map((h, i) => {
    const hotel = input.hotels[i]!;
    if (!base || !price || !h.direct) return { ...h, atGroupPrice: null };
    const revenue = price.times(hotel.rooms).times(base.fx);
    const contribution = revenue.minus(h.direct).minus(revenue.times(base.c.plus(base.r)));
    const result = contribution.minus(base.central.times(hotel.rooms).div(roomsTotal));
    return {
      ...h,
      atGroupPrice: {
        contributionMonthCzk: m2(contribution),
        resultMonthCzk: m2(result),
        loss: result.isNegative(),
      },
    };
  });
  const investment = hotels.every((h) => h.investment)
    ? hotels.reduce((s, h, i) => s.plus(h.investment!.times(input.hotels[i]!.count)), ZERO)
    : null;
  const amortisation = hotels.every((h) => h.amortisation)
    ? hotels.reduce((s, h, i) => s.plus(h.amortisation!.times(input.hotels[i]!.count)), ZERO)
    : null;
  // One cash basis for the cash flow and the payback: the equipment is only an investment and the
  // owner's replacement wage only economics — neither is paid out month by month.
  const owner = hotels.reduce(
    (s, h, i) => s.plus((h.labourSplit?.owner ?? ZERO).times(input.hotels[i]!.count)),
    ZERO,
  );
  const monthlyCash =
    economics && amortisation
      ? D(economics.resultAfterOverheadMonthCzk).plus(amortisation).plus(owner)
      : null;
  const paidCostsMonth =
    direct && central && amortisation
      ? direct.plus(central).minus(amortisation).minus(owner)
      : null;
  const payback =
    investment && monthlyCash && monthlyCash.greaterThan(0)
      ? investment.div(monthlyCash).toDecimalPlaces(1, Prisma.Decimal.ROUND_UP)
      : null;
  return {
    hotels: withGroup,
    central: centralLines,
    roomsTotal,
    direct,
    centralAmount: central,
    recommended,
    breakEven,
    economics,
    payback,
    investment,
    operatingCashMonth: monthlyCash,
    paidCostsMonth,
    rateSumTooHigh,
  };
}

/**
 * The cash needed before the customer's first payment — a PARTIAL estimate (no payment schedule,
 * no first dispatch), never called a maximum. Its parts are separate and its assumptions named:
 * the investment (equipment + first fill) and the operating reserve are paid up front; the costs
 * actually paid (without the equipment allocation and the owner's unpaid work; commission paid
 * with the customer's payment, the commercial reserve not paid out) run for the customer's payment
 * term; the cosmetics supplier's term defers only the cosmetics bought from him (at most for the
 * customer's term), and the cosmetics stock is paid before the first payment only when his term is
 * shorter than the customer's. null when any input is unknown (never a false 0).
 */
export function cashBeforeFirstPayment(a: {
  investment: Dec | null;
  paidCostsMonth: Dec | null;
  cosmeticsMonth: Dec | null;
  customerDays: Dec | null;
  supplierDays: Dec | null;
  stockDays: Dec | null;
  reserve: Dec | null;
}) {
  const assumptions = [
    'Investice (vybavení a první náplně) a provozní rezerva se platí předem.',
    'Placené náklady = náklady bez provize − rozpočítání vybavení − neplacená práce majitele; běží po dobu splatnosti odběratele.',
    'Provize se platí až z úhrady odběratele, obchodní rezerva se nevyplácí.',
    'Splatnost dodavatele odkládá jen nákup kosmetiky u něj, nejdéle do první úhrady odběratele.',
    'Zásoba kosmetiky se před první úhradou platí, jen když je splatnost dodavatele kratší než odběratele.',
    'Bez splátkového kalendáře a první expedice – dílčí odhad, ne maximum.',
  ];
  const { investment, paidCostsMonth, cosmeticsMonth, customerDays, supplierDays, stockDays } = a;
  if (
    !investment ||
    !paidCostsMonth ||
    !cosmeticsMonth ||
    !customerDays ||
    !supplierDays ||
    !stockDays ||
    !a.reserve
  )
    return { amount: null, costsInTerm: null, supplierCredit: null, stockPaid: null, assumptions };
  const costsInTerm = paidCostsMonth.times(customerDays).div(30);
  const supplierCredit = cosmeticsMonth
    .times(Prisma.Decimal.min(supplierDays, customerDays))
    .div(30);
  const stockPaid = supplierDays.lessThan(customerDays)
    ? cosmeticsMonth.times(stockDays).div(30)
    : ZERO;
  return {
    amount: investment.plus(a.reserve).plus(stockPaid).plus(costsInTerm).minus(supplierCredit),
    costsInTerm,
    supplierCredit,
    stockPaid,
    assumptions,
  };
}

/** Prices × scenarios: the monthly result and economic margin of each (null while incomplete). */
export function comparePrices(
  input: EconomicsInput,
  prices: readonly Dec[],
  scenarios: readonly OfferScenario[],
) {
  const p = input.params;
  const out: {
    pricePerRoomMonth: string;
    scenario: OfferScenario;
    resultMonthCzk: string | null;
    economicMarginPercent: string | null;
  }[] = [];
  const rooms = input.hotels.reduce((s, h) => s + h.rooms * h.count, 0);
  for (const s of scenarios) {
    const { direct } = groupCosts(input, s);
    for (const price of prices) {
      const ok =
        direct &&
        p.centralOverheadMonthCzk.value &&
        p.commissionPercent.value &&
        p.commercialReservePercent.value &&
        input.fx;
      const e = ok
        ? economicsAt(
            price,
            rooms,
            input.fx!,
            direct!,
            (input.extraCentral ?? []).reduce(
              (t, x) => t.plus(x.amount),
              p.centralOverheadMonthCzk.value!,
            ),
            p.commissionPercent.value!.div(100),
            p.commercialReservePercent.value!.div(100),
          )
        : null;
      out.push({
        pricePerRoomMonth: price.toFixed(2),
        scenario: s,
        resultMonthCzk: e?.resultAfterOverheadMonthCzk ?? null,
        economicMarginPercent: e?.economicMarginPercent ?? null,
      });
    }
  }
  return out;
}

/**
 * The hotel's stock month by month (from zero): each month delivers whole crates only when the
 * stock does not cover the month's consumption — the over-stock of a whole crate is carried, never
 * repeated (25 a month in crates of 24: 48, then 24; stock 23, then 22).
 */
export function simulateStock(consumptionPerMonth: Dec, capacity: number, months: number) {
  let stock = ZERO;
  const out: { month: number; delivered: Dec; consumed: Dec; stockEnd: Dec }[] = [];
  for (let m = 1; m <= months; m++) {
    const short = consumptionPerMonth.minus(stock);
    const crates = short.greaterThan(0) ? short.div(capacity).ceil() : ZERO;
    const delivered = crates.times(capacity);
    stock = stock.plus(delivered).minus(consumptionPerMonth);
    out.push({ month: m, delivered, consumed: consumptionPerMonth, stockEnd: stock });
  }
  return out;
}

/**
 * The group's stock month by month from zero (doc 072 §3): per hotel and product whole crates are
 * delivered only when the stock does not cover the month; the empties of a month come back with
 * the next month's visit (planned returns) and are washed. Identical hotels count `count` times.
 * Null when the crate capacity or the exchanges are unknown.
 */
export function simulateGroup(
  hotels: readonly {
    count: number;
    perProduct: readonly { key: string; exchanges: Dec }[];
    known: boolean;
  }[],
  capacity: Dec | null,
  months: number,
) {
  if (!capacity || hotels.some((h) => !h.known)) return [];
  const rows = Array.from({ length: months }, (_, i) => ({
    month: i + 1,
    delivered: ZERO,
    consumed: ZERO,
    stockEnd: ZERO,
    returned: ZERO,
  }));
  for (const h of hotels)
    for (const p of h.perProduct) {
      const s = simulateStock(p.exchanges, capacity.toNumber(), months);
      s.forEach((m, i) => {
        const r = rows[i]!;
        r.delivered = r.delivered.plus(m.delivered.times(h.count));
        r.consumed = r.consumed.plus(m.consumed.times(h.count));
        r.stockEnd = r.stockEnd.plus(m.stockEnd.times(h.count));
        if (i > 0) r.returned = r.returned.plus(s[i - 1]!.consumed.times(h.count));
      });
    }
  return rows.map((r) => ({
    month: r.month,
    deliveredBottles: r.delivered.toNumber(),
    consumedBottles: q3(r.consumed),
    stockEndBottles: q3(r.stockEnd),
    returnedBottles: q3(r.returned),
    washedBottles: q3(r.returned),
  }));
}
