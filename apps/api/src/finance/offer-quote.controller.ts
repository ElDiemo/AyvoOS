import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import {
  offerQuoteRequestSchema,
  type OfferQuote,
  type OfferQuoteMissing,
  type OfferQuoteRequest,
  type OfferQuoteTransportOption,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { effectiveAt } from './billing-settings.service.js';
import { CoreClient } from './core-client.js';
import { pragueDay, rateOn } from './cost-rates.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import {
  computeOffer,
  litresPerUnit,
  monthlyUnits,
  type OfferProduct,
  type PricedRate,
  type Sourced,
} from './offer-quote.js';
import { rateInclude, toVersion } from './transport-rates.service.js';

const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const day = (d: Date) => d.toISOString().slice(0, 10);
const ROUTES = '/finance/settings/transport-routes';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19), first server pass: reads Finance's routes,
 * transport rates and cost rates and the core's catalogue subjects as known now; writes nothing.
 * Everything it cannot know yet is listed in `missing` (ADR proposal), never defaulted.
 */
@Injectable()
export class OfferQuoteService {
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly core: CoreClient,
  ) {}

  async preview(req: OfferQuoteRequest, caller: FinanceCaller): Promise<OfferQuote> {
    const asOf = new Date();
    const today = pragueDay(asOf);
    const [routes, rates, costRates, subjects] = await Promise.all([
      this.prisma.transportRoute.findMany({
        where: { scope: 'ZONE', countryCode: req.countryCode },
        include: { versions: { include: { rate: { select: { code: true } } } } },
      }),
      this.prisma.transportRate.findMany({
        where: { countryCode: req.countryCode },
        include: rateInclude,
      }),
      this.prisma.costRateVersion.findMany({
        where: { kind: { in: ['FILL_LITRE', 'PROCESSING_PIECE'] } },
      }),
      req.volumeEstimates.length > 0 ? this.core.costSubjects(caller.sessionToken) : null,
    ]);
    const missing: OfferQuoteMissing[] = [];

    // Transport options: per serving site, the national route of each direction in force today.
    const rateByCode = new Map(rates.map((r) => [r.code, r]));
    const sites = [
      ...new Set(routes.map((r) => r.siteCode).filter((s): s is string => !!s)),
    ].sort();
    const options: OfferQuoteTransportOption[] = sites.map((siteCode) => ({
      siteCode,
      directions: (['OUTBOUND', 'RETURN'] as const).map((direction) => {
        const here = routes
          .filter((r) => r.siteCode === siteCode && r.direction === direction)
          .map((r) => ({ r, v: effectiveAt(r.versions, dayDate(today), asOf) }))
          .filter((x) => x.v !== null);
        const national = here.filter((x) => x.r.postalFrom === null);
        const none = {
          routeCode: null,
          rateCode: null,
          carrier: null,
          service: null,
          model: null,
          test: false,
        };
        if (national.length !== 1)
          return {
            direction,
            status: here.length > 0 ? ('REGIONAL_ONLY' as const) : ('NO_ROUTE' as const),
            ...none,
          };
        const code = national[0]!.v!.rate.code;
        const rate = rateByCode.get(code);
        const version = rate ? effectiveAt(rate.versions, dayDate(today), asOf) : null;
        return {
          direction,
          status: 'OK' as const,
          routeCode: national[0]!.r.code,
          rateCode: code,
          carrier: rate?.carrier ?? null,
          service: rate?.service ?? null,
          model: rate?.model ?? null,
          test: version?.source === 'TEST',
        };
      }),
    }));
    const withNational = options.filter((o) => o.directions.some((d) => d.status === 'OK'));
    let siteCode = req.siteCode;
    if (!siteCode && withNational.length === 1) siteCode = withNational[0]!.siteCode;
    if (withNational.length === 0)
      missing.push({
        key: 'NO_NATIONAL_ROUTE',
        detail:
          options.length > 0
            ? `Pro zemi ${req.countryCode} existují jen regionální trasy: pro zpřesnění je potřeba PSČ.`
            : `Pro zemi ${req.countryCode} není žádná celostátní trasa.`,
        settingsHref: ROUTES,
      });
    else if (!siteCode)
      missing.push({
        key: 'SITE_AMBIGUOUS',
        detail: `Celostátní trasy má více provozoven (${withNational.map((o) => o.siteCode).join(', ')}): vyberte provozovnu.`,
        settingsHref: null,
      });

    // Volumes: the norms of a service do not exist yet; only documented yearly estimates.
    missing.push({
      key: 'SERVICE_NORM',
      detail:
        'Normy služby (spotřeba na pokoj a měsíc po SKU) zatím nejsou evidované; výpočet použije jen zadané roční odhady.',
      settingsHref: null,
    });
    const rateOf = (kind: string, key: string) =>
      rateOn(
        costRates.filter((r) => r.kind === kind && r.subjectKey === key),
        today,
        asOf,
      );
    const sourced = (r: ReturnType<typeof rateOf>, unit: string): Sourced | null =>
      r
        ? {
            amount: r.amount.toFixed(),
            source: `${r.amount.toFixed()} ${unit} (sazba od ${day(r.effectiveFrom)}, rev. ${r.revision})`,
          }
        : null;
    const products: OfferProduct[] = req.volumeEstimates.map((e) => {
      const product = subjects?.products.find((p) => p.code === e.productCode) ?? null;
      return {
        productCode: e.productCode,
        name: product?.name ?? e.productCode,
        catalogMissing: !product,
        consumedPerMonth: monthlyUnits(e.unitsPerYear),
        consumptionSource: `Roční odhad ${e.unitsPerYear} ks ÷ 12 (${e.note})`,
        // Not in the Finance contract yet (ADR 0052): capacity, BOM, return profile, W1 weights.
        capacity: null,
        litresPerUnit: product ? litresPerUnit(product.nominalQuantity, product.nominalUnit) : null,
        fillRate: sourced(rateOf('FILL_LITRE', e.productCode), 'Kč/l'),
        componentsPerUnit: null,
        returnedPerMonth: null,
        grossCrateG: null,
        emptyCrateG: null,
      };
    });
    missing.push(
      {
        key: 'COMPONENT_BOM',
        detail:
          'Složení výrobku (receptura s komponentami) Finance zatím přes interní rozhraní nečte: komponenty nelze ocenit.',
        settingsHref: null,
      },
      {
        key: 'CRATE_CAPACITY',
        detail:
          'Kapacita bedny podle receptury není ve Financích dostupná: odeslané kusy, plán závozů a doprava zatím nelze spočítat.',
        settingsHref: null,
      },
      {
        key: 'EMPTY_CRATE_WEIGHT',
        detail:
          'Hmotnost plné a prázdné bedny (W1) pro jednotlivé palety není ve Financích dostupná.',
        settingsHref: null,
      },
      {
        key: 'RETURN_PROFILE',
        detail:
          'Schválený profil vratek (kolik kusů se vrací k mytí) neexistuje: mytí nelze ocenit.',
        settingsHref: null,
      },
      // Commission and target margin for offers: no approved AYVO price profile exists yet.
      {
        key: 'COMMISSION_RATE',
        detail: 'Plánovaná provize cenového profilu AYVO pro nabídky není nastavená.',
        settingsHref: null,
      },
      {
        key: 'TARGET_MARGIN',
        detail: 'Cílová příspěvková marže cenového profilu AYVO není nastavená.',
        settingsHref: null,
      },
    );
    if (req.currency !== 'CZK')
      missing.push({
        key: 'FX_RATE',
        detail: `Kurz CZK ↔ ${req.currency} s datem platnosti není ve Financích nastavený (nikdy 1:1).`,
        settingsHref: null,
      });

    // Transport by the chosen site's national routes (rates as known now).
    const option = options.find((o) => o.siteCode === siteCode) ?? null;
    const priced = (direction: 'OUTBOUND' | 'RETURN'): PricedRate | null => {
      const d = option?.directions.find((x) => x.direction === direction);
      const row = d?.rateCode ? rateByCode.get(d.rateCode) : undefined;
      if (!row) return null;
      const v = effectiveAt(row.versions, dayDate(today), asOf);
      return {
        rate: {
          code: row.code,
          direction: row.direction as 'OUTBOUND' | 'RETURN',
          model: row.model as 'PER_CRATE' | 'PALLET_BAND',
          palletUnit: row.palletUnit as 'PER_PALLET' | 'PER_SHIPMENT' | null,
        },
        version: v ? toVersion(v) : null,
      };
    };
    const routeSource = (direction: 'OUTBOUND' | 'RETURN') => {
      const d = option?.directions.find((x) => x.direction === direction);
      return d?.status === 'OK'
        ? `Trasa ${d.routeCode} → sazba ${d.rateCode} (${d.carrier} ${d.service}, ${d.model}${d.test ? ', TEST' : ''})`
        : 'Bez celostátní trasy pro tuto provozovnu a směr';
    };
    const r = computeOffer({
      rooms: req.rooms,
      visits: req.visitsPerMonth,
      currency: req.currency,
      fx: null,
      products,
      fillingRate: sourced(rateOf('PROCESSING_PIECE', 'FILLING'), 'Kč/ks plnění'),
      washingRate: sourced(rateOf('PROCESSING_PIECE', 'WASHING'), 'Kč/ks mytí'),
      outbound: priced('OUTBOUND'),
      ret: priced('RETURN'),
      joint: null,
      routeSource: { OUTBOUND: routeSource('OUTBOUND'), RETURN: routeSource('RETURN') },
      // No approved AYVO price profile yet (ADR 0052): never taken from the request.
      commission: null,
      targetMargin: null,
    });

    const unique = missing.filter(
      (m, i) => missing.findIndex((x) => x.key === m.key && x.detail === m.detail) === i,
    );
    return {
      asOf: asOf.toISOString(),
      currency: req.currency,
      rooms: req.rooms,
      visitsPerMonth: req.visitsPerMonth,
      siteCode,
      options,
      quantities: r.quantities,
      visits: r.visits,
      lines: r.lines,
      directCostMonthCzk: r.directCostMonthCzk,
      missing: unique,
      price: r.price
        ? {
            perRoomMonth: r.price.perRoomMonth,
            revenueMonth: r.price.revenueMonth,
            revenueMonthCzk: r.price.revenueMonthCzk,
            commissionMonthCzk: r.price.commissionMonthCzk,
            contributionMonthCzk: r.price.contributionMonthCzk,
            achievedMarginPercent: r.price.achievedMarginPercent,
          }
        : null,
      complete: r.complete,
    };
  }
}

/**
 * Finance → Kalkulace nabídky: a standalone internal offer calculation — no prospect, hotel,
 * contract or invoice; nothing stored. The existing finance:cost_rates_read (ADMIN), as Akvizice.
 */
@Controller(`${ADMIN_PREFIX}/finance/offer-quote`)
export class OfferQuoteController {
  constructor(private readonly quotes: OfferQuoteService) {}

  @RequirePermission('finance:cost_rates_read')
  @Post('preview')
  @HttpCode(200)
  preview(
    @Body(new ZodValidationPipe(offerQuoteRequestSchema)) body: OfferQuoteRequest,
    @Caller() caller: FinanceCaller,
  ): Promise<OfferQuote> {
    return this.quotes.preview(body, caller);
  }
}
