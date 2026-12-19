import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import {
  OFFER_SCENARIOS,
  offerQuoteRequestSchema,
  type OfferEstimate,
  type OfferEstimateKey,
  type OfferParam,
  type OfferQuote,
  type OfferQuoteRequest,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { effectiveAt } from './billing-settings.service.js';
import { pragueDay, rateOn } from './cost-rates.service.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import {
  comparePrices,
  computeGroup,
  type HotelTransport,
  type Params,
  type ProgramProduct,
} from './offer-economics.js';
import type { PricedRate } from './offer-quote.js';
import { rateInclude, toVersion } from './transport-rates.service.js';

const D = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(v);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const COST_RATES = '/finance/settings/cost-rates';

/** Every numeric input of the model: label, unit and a settings page where one exists. */
const PARAMS: Record<OfferEstimateKey, { label: string; unit: string; href?: string }> = {
  bottleMl: { label: 'Objem lahve', unit: 'ml' },
  residualPercent: { label: 'Nevyužitelný zbytek v lahvi', unit: '%' },
  fillLossPercent: { label: 'Ztráty při plnění', unit: '%' },
  crateCapacity: { label: 'Kapacita přepravky', unit: 'lahví' },
  crateRoundsInCirculation: { label: 'Přepravek v oběhu na jednu expedici', unit: '×' },
  stressExchangesPerRoomMonth: { label: 'Zátěž: výměn na pokoj měsíčně', unit: 'výměn' },
  labourPerExchangeCzk: { label: 'Práce na výměnu (souhrnná sazba)', unit: 'Kč/výměna' },
  washingTechPerExchangeCzk: { label: 'Mytí – technologie bez práce', unit: 'Kč/výměna' },
  damagePerExchangeCzk: { label: 'Poškození a ztráty na výměnu', unit: 'Kč/výměna' },
  otherOpsPerRoomMonthCzk: { label: 'Ostatní provoz na pokoj', unit: 'Kč/pokoj/měsíc' },
  inboundFreightPerRoomMonthCzk: { label: 'Příchozí doprava na pokoj', unit: 'Kč/pokoj/měsíc' },
  hotelFixedMonthCzk: { label: 'Fixní režie hotelu', unit: 'Kč/hotel/měsíc' },
  centralOverheadMonthCzk: {
    label: 'Centrální režie (bez obchodní rezervy)',
    unit: 'Kč/měsíc',
    href: COST_RATES,
  },
  commercialReservePercent: { label: 'Obchodní rezerva', unit: '% z obratu' },
  targetMarginPercent: { label: 'Cílová marže', unit: '% z obratu' },
  commissionPercent: { label: 'Provize z obratu', unit: '% z obratu' },
  priceStep: { label: 'Cenový krok', unit: 'měna nabídky' },
  fxCzkPerEur: { label: 'Kurz CZK/EUR', unit: 'Kč' },
  fxCzkPerSek: { label: 'Kurz CZK/SEK', unit: 'Kč' },
  bottleCzk: { label: 'Vratná lahev', unit: 'Kč/ks' },
  pumpCzk: { label: 'Pumpička', unit: 'Kč/ks' },
  labelCzk: { label: 'Etiketa', unit: 'Kč/ks' },
  crateCzk: { label: 'Vratná přepravka', unit: 'Kč/ks' },
  holderCzk: { label: 'Zabezpečený držák', unit: 'Kč/ks' },
  holdersPerRoom: { label: 'Držáků na pokoj', unit: 'ks' },
  setsInCirculation: { label: 'Sad lahví v oběhu', unit: 'sad' },
  brandingPerHotelCzk: { label: 'Branding na hotel', unit: 'Kč' },
  installationPerRoomCzk: { label: 'Instalace na pokoj', unit: 'Kč' },
  paybackMonths: { label: 'Horizont návratnosti', unit: 'měsíců' },
};

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19, doc 072): reads Finance's own data as known now
 * (overhead items, transport routes and rates), takes simulation estimates from the request for
 * what Finance does not hold yet (never stored, never a system rate) and computes the group
 * economics. Writes nothing.
 */
@Injectable()
export class OfferQuoteService {
  constructor(private readonly prisma: FinancePrismaService) {}

  async preview(req: OfferQuoteRequest): Promise<OfferQuote> {
    const asOf = new Date();
    const today = pragueDay(asOf);
    const countries = [...new Set(req.hotels.map((h) => h.countryCode))];
    const [overheads, routes, rates] = await Promise.all([
      this.prisma.costRateVersion.findMany({ where: { kind: 'OVERHEAD_MONTH' } }),
      this.prisma.transportRoute.findMany({
        where: { scope: 'ZONE', countryCode: { in: countries } },
        include: { versions: { include: { rate: { select: { code: true } } } } },
      }),
      this.prisma.transportRate.findMany({
        where: { countryCode: { in: countries } },
        include: rateInclude,
      }),
    ]);
    const e = req.estimates;
    const params = {} as Params;
    const out: OfferParam[] = [];
    const take = (
      key: OfferEstimateKey,
      system: { value: Prisma.Decimal; source: string } | null,
    ) => {
      const meta = PARAMS[key];
      const s = e[key] as OfferEstimate | null;
      const k = key as keyof Params;
      if (s) {
        params[k] = {
          value: D(s.value),
          estimated: s.status === 'ESTIMATED',
          label: `${meta.label}: ${s.source}`,
        };
        out.push({
          key,
          label: meta.label,
          value: s.value,
          unit: meta.unit,
          origin: 'SIMULATION',
          status: s.status,
          source: s.source,
          settingsHref: meta.href ?? null,
        });
      } else if (system) {
        params[k] = {
          value: system.value,
          estimated: false,
          label: `${meta.label}: ${system.source}`,
        };
        out.push({
          key,
          label: meta.label,
          value: system.value.toFixed(),
          unit: meta.unit,
          origin: 'SYSTEM',
          status: 'CONFIRMED',
          source: system.source,
          settingsHref: meta.href ?? null,
        });
      } else {
        params[k] = { value: null, estimated: false, label: meta.label };
        out.push({
          key,
          label: meta.label,
          value: null,
          unit: meta.unit,
          origin: 'MISSING',
          status: 'MISSING',
          source: 'Ve Financích zatím není nastavení (ADR 0052).',
          settingsHref: meta.href ?? null,
        });
      }
    };
    // Central overhead: the named overhead items in force (ADR 0050) — once for the company —
    // unless the simulation replaces them (never added to them).
    const items = [...new Set(overheads.map((o) => o.subjectKey))]
      .map((k) =>
        rateOn(
          overheads.filter((o) => o.subjectKey === k),
          today,
          asOf,
        ),
      )
      .filter((r): r is NonNullable<typeof r> => !!r && !r.amount.isZero());
    const overheadSystem = items.length
      ? {
          value: items.reduce((s, r) => s.plus(r.amount), D(0)),
          source: `Režijní položky v Nákladových sazbách: ${items.map((r) => r.subjectName).join(', ')}`,
        }
      : null;
    // Inputs not needed by this calculation (e.g. the target margin of a manual price) stay null.
    for (const key of Object.keys(PARAMS) as OfferEstimateKey[])
      params[key as keyof Params] = { value: null, estimated: false, label: PARAMS[key].label };
    const priceCurrencies = new Set(e.program?.recipes.map((r) => r.price?.currency) ?? []);
    for (const key of Object.keys(PARAMS) as OfferEstimateKey[]) {
      if (key === 'stressExchangesPerRoomMonth' && !req.stress) continue;
      if ((key === 'targetMarginPercent' || key === 'priceStep') && req.pricing.mode === 'MANUAL')
        continue;
      if (key === 'fxCzkPerSek' && req.currency !== 'SEK' && !priceCurrencies.has('SEK')) continue;
      if (key === 'fxCzkPerEur' && req.currency !== 'EUR' && !priceCurrencies.has('EUR')) continue;
      take(key, key === 'centralOverheadMonthCzk' ? overheadSystem : null);
    }
    const fxOf = (cur: string): Prisma.Decimal | null =>
      cur === 'CZK'
        ? D(1)
        : ((cur === 'EUR' ? params.fxCzkPerEur?.value : params.fxCzkPerSek?.value) ?? null);
    const fx = fxOf(req.currency);
    const fxEstimated =
      req.currency === 'EUR'
        ? !!params.fxCzkPerEur?.estimated
        : req.currency === 'SEK'
          ? !!params.fxCzkPerSek?.estimated
          : false;

    // One price per recipe: every position filled from the same recipe uses it (one change
    // reprices them all; never a duplicate rate).
    const recipeOf = (ref: string) => e.program?.recipes.find((r) => r.ref === ref) ?? null;
    const products: ProgramProduct[] | null = e.program
      ? e.program.products.map((x) => {
          const recipe = recipeOf(x.recipeRef)!;
          const price = recipe.price;
          const f = price ? fxOf(price.currency) : null;
          return {
            key: x.key,
            label: `${x.label} (${recipe.ref})`,
            normsMl: {
              LOW: D(x.normsMl.LOW),
              MID: D(x.normsMl.MID),
              PLAN: D(x.normsMl.PLAN),
              HIGH: D(x.normsMl.HIGH),
            },
            estimated: x.normsStatus === 'ESTIMATED',
            czkPerLitre: price && f ? D(price.amount).div(price.perLitres).times(f) : null,
            priceSource: price
              ? `receptura ${recipe.ref} ${recipe.label}: ${price.amount} ${price.currency}/${price.perLitres} l, ${price.source}`
              : 'chybí',
            priceEstimated:
              price?.status === 'ESTIMATED' ||
              (price?.currency === 'EUR' && !!params.fxCzkPerEur?.estimated) ||
              (price?.currency === 'SEK' && !!params.fxCzkPerSek?.estimated),
          };
        })
      : null;
    out.unshift({
      key: 'program',
      label: 'Produktový program a normy spotřeby',
      value: e.program ? `${e.program.label}: ${e.program.products.length} produktů` : null,
      unit: 'ml/hostonoc',
      origin: e.program ? 'SIMULATION' : 'MISSING',
      status: e.program
        ? e.program.products.some((x) => x.normsStatus === 'ESTIMATED')
          ? 'ESTIMATED'
          : 'CONFIRMED'
        : 'MISSING',
      source: e.program
        ? [...new Set(e.program.products.map((x) => x.normsSource))].join('; ')
        : 'Normy služby zatím nejsou ve Financích (ADR 0052).',
      settingsHref: null,
    });

    // Transport per hotel row: the national route of its country (and site), each its own plan.
    const rateByCode = new Map(rates.map((r) => [r.code, r]));
    const transport: (HotelTransport | null)[] = req.hotels.map((h) => {
      const priced = (direction: 'OUTBOUND' | 'RETURN'): PricedRate | null => {
        const found = routes
          .filter(
            (r) =>
              r.countryCode === h.countryCode &&
              r.direction === direction &&
              r.postalFrom === null &&
              (!h.siteCode || r.siteCode === h.siteCode),
          )
          .map((r) => ({ r, v: effectiveAt(r.versions, dayDate(today), asOf) }))
          .filter((x) => x.v !== null);
        if (found.length !== 1) return null;
        const row = rateByCode.get(found[0]!.v!.rate.code);
        if (!row) return null;
        const v = effectiveAt(row.versions, dayDate(today), asOf);
        return {
          rate: {
            code: row.code,
            direction,
            model: row.model as 'PER_CRATE' | 'PALLET_BAND',
            palletUnit: row.palletUnit as 'PER_PALLET' | 'PER_SHIPMENT' | null,
          },
          version: v ? toVersion(v) : null,
        };
      };
      const o = priced('OUTBOUND');
      const r = priced('RETURN');
      return o || r
        ? {
            outbound: o,
            ret: r,
            source: `Trasy: tam ${o?.rate.code ?? '–'}, zpět ${r?.rate.code ?? '–'}`,
          }
        : null;
    });

    const input = {
      hotels: req.hotels,
      scenario: req.scenario,
      stress: req.stress,
      products,
      params,
      transport,
      fx,
      fxEstimated,
      method: req.pricing.method,
    };
    const manual = req.pricing.manualPricePerRoomMonth
      ? D(req.pricing.manualPricePerRoomMonth)
      : null;
    const g = computeGroup(input, { mode: req.pricing.mode, manual });
    const prices = [
      ...(req.pricing.mode === 'MANUAL' && manual
        ? [manual]
        : g.recommended
          ? [g.recommended]
          : []),
      ...req.pricing.comparePrices.map((p) => D(p)),
    ];
    const comparison = comparePrices(input, prices, req.stress ? [req.scenario] : OFFER_SCENARIOS);

    const allLines = [...g.hotels.flatMap((h) => h.lines), ...g.central];
    const incomplete =
      !products ||
      allLines.some((l) => l.amount === null) ||
      !g.economics ||
      out.some((p) => p.status === 'MISSING');
    // A simulation value is never verified, whatever state it claims: only system data is.
    const estimated =
      out.some((p) => p.origin === 'SIMULATION') ||
      req.hotels.some(
        (h) => h.transportOutboundEstimate || h.transportReturnEstimate || h.transportJointEstimate,
      ) ||
      out.some((p) => p.status === 'ESTIMATED') ||
      allLines.some((l) => l.estimated) ||
      fxEstimated;
    const warnings: string[] = [];
    if (g.rateSumTooHigh)
      warnings.push(
        'Součet cílové marže, provize a rezervy je 100 % nebo víc: doporučenou cenu nelze spočítat.',
      );
    g.hotels.forEach((h, i) => {
      if (h.atGroupPrice?.loss)
        warnings.push(
          `Hotel „${req.hotels[i]!.name}“ je při společné ceně ztrátový (${h.atGroupPrice.resultMonthCzk} Kč měsíčně po alokované režii).`,
        );
    });
    if (!incomplete && g.payback)
      warnings.push(
        'Návratnost je orientační: investice obsahuje vybavení a první náplně, ale ne první expedici ani pracovní kapitál (splatnosti, zásoby) – cash flow je zatím jen částečný.',
      );
    if (req.hotels.some((h) => h.historicalUnitsPerYear !== null))
      warnings.push(
        'Historická spotřeba je jen zobrazená: jednotka, objem a rozpad produktů nejsou potvrzené, do výpočtu se nepřebírá.',
      );
    const sum = (f: (h: (typeof g.hotels)[number]) => Prisma.Decimal) =>
      g.hotels.reduce((s, h, i) => s.plus(f(h).times(req.hotels[i]!.count)), D(0));
    const costsExcl = g.direct && g.centralAmount ? g.direct.plus(g.centralAmount) : null;
    const money = (d: Prisma.Decimal | null) => (d ? d.toDecimalPlaces(2).toFixed(2) : null);
    return {
      asOf: asOf.toISOString(),
      methodology: `doc 072 v1 · ${
        req.pricing.method === 'ECONOMIC'
          ? 'ekonomická marže po všech zahrnutých nákladech: cena = náklady bez provize ÷ (pokoje × (1 − marže − provize − rezerva))'
          : 'příspěvková marže po přímých nákladech: cena = přímé náklady ÷ (pokoje × (1 − marže − provize − rezerva))'
      }; zaokrouhleno nahoru na cenový krok`,
      currency: req.currency,
      scenario: req.scenario,
      stress: req.stress,
      pricingMethod: req.pricing.method,
      trust: incomplete ? 'INCOMPLETE' : estimated ? 'INDICATIVE' : 'VERIFIED',
      roomsTotal: g.roomsTotal,
      params: out,
      hotels: g.hotels.map((h, i) => ({
        name: req.hotels[i]!.name,
        count: req.hotels[i]!.count,
        rooms: req.hotels[i]!.rooms,
        guestNightsYear: h.guestNights.toDecimalPlaces(3).toFixed(),
        usedLitresYear: h.usedLitresYear.toDecimalPlaces(3).toFixed(),
        exchangesMonth: h.exchanges.toDecimalPlaces(3).toFixed(),
        purchasedLitresMonth: h.purchased.toDecimalPlaces(3).toFixed(),
        cratesPerDelivery: h.cratesPerDelivery,
        historicalUnitsPerYear: req.hotels[i]!.historicalUnitsPerYear,
        lines: h.lines,
        directMonthCzk: money(h.direct),
        atGroupPrice: h.atGroupPrice,
        investmentCzk: money(h.investment),
      })),
      // The commercial reserve: a share of revenue, shown apart from the central overhead
      // (never added into it) and apart from costs actually incurred.
      central: [
        ...g.central,
        {
          key: 'RESERVE',
          group: 'RESERVE' as const,
          label: 'Obchodní rezerva (není vynaložený náklad)',
          source: params.commercialReservePercent.value
            ? `${params.commercialReservePercent.value.toFixed()} % z obratu (${params.commercialReservePercent.label})`
            : 'Chybí sazba obchodní rezervy.',
          quantity: null,
          unit: null,
          amount: !incomplete && g.economics ? g.economics.reserveMonthCzk : null,
          estimated: params.commercialReservePercent.estimated,
        },
      ],
      totals: {
        directMonthCzk: money(g.direct),
        centralMonthCzk: money(g.centralAmount),
        costsExclCommissionMonthCzk: money(costsExcl),
        costPerRoomMonthCzk: costsExcl ? money(costsExcl.div(g.roomsTotal)) : null,
        investmentCzk: money(g.investment),
        usedLitresYear: sum((h) => h.usedLitresYear)
          .toDecimalPlaces(3)
          .toFixed(),
        exchangesMonth: sum((h) => h.exchanges)
          .toDecimalPlaces(3)
          .toFixed(),
        purchasedLitresMonth: sum((h) => h.purchased)
          .toDecimalPlaces(3)
          .toFixed(),
        revenueMonth: prices[0] ? money(prices[0].times(g.roomsTotal)) : null,
        revenueYear: prices[0] ? money(prices[0].times(g.roomsTotal).times(12)) : null,
      },
      recommendedPricePerRoomMonth: g.recommended ? g.recommended.toFixed(2) : null,
      breakEvenPricePerRoomMonth: g.breakEven ? g.breakEven.toFixed(2) : null,
      economics: incomplete ? null : g.economics,
      paybackMonths: incomplete || !g.payback ? null : g.payback.toFixed(),
      comparison,
      warnings,
    };
  }
}

/**
 * Finance → Kalkulace nabídky: one calculation for one or more hotels — no prospect, hotel,
 * contract or invoice; nothing stored. The existing finance:cost_rates_read (ADMIN).
 */
@Controller(`${ADMIN_PREFIX}/finance/offer-quote`)
export class OfferQuoteController {
  constructor(private readonly quotes: OfferQuoteService) {}

  @RequirePermission('finance:cost_rates_read')
  @Post('preview')
  @HttpCode(200)
  preview(
    @Body(new ZodValidationPipe(offerQuoteRequestSchema)) body: OfferQuoteRequest,
  ): Promise<OfferQuote> {
    return this.quotes.preview(body);
  }
}
