import { Body, Controller, HttpCode, Injectable, Post } from '@nestjs/common';
import {
  offerQuoteRequestSchema,
  type OfferQuote,
  type OfferQuoteLine,
  type OfferQuoteMissing,
  type OfferQuoteRequest,
  type OfferQuoteTransportOption,
} from '@ayvo/types';
import { ADMIN_PREFIX } from '../common/routes.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { RequirePermission } from '../identity/access.decorators.js';
import { Prisma } from '../generated/finance-prisma/client.js';
import { effectiveAt } from './billing-settings.service.js';
import { CoreClient } from './core-client.js';
import { pragueDay, rateOn } from './cost-rates.service.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { FinancePrismaService } from './finance-prisma.service.js';
import { litresPerUnit, monthlyUnits } from './offer-quote.js';
import { rateInclude } from './transport-rates.service.js';

const money = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const day = (d: Date) => d.toISOString().slice(0, 10);
const ROUTES = '/finance/settings/transport-routes';
/** Processing steps counted per delivered unit in this first cut (open question: the norm decides). */
const PER_UNIT_STEPS = [
  { step: 'FILLING', label: 'Plnění' },
  { step: 'WASHING', label: 'Mytí' },
] as const;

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
    const lines: OfferQuoteLine[] = [];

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
    const volumes = req.volumeEstimates.map((e) => ({
      productCode: e.productCode,
      unitsPerMonth: monthlyUnits(e.unitsPerYear).toDecimalPlaces(4).toFixed(),
      source: `Roční odhad ${e.unitsPerYear} ks ÷ 12 (${e.note})`,
    }));

    // Unit costs per product: the fill by litre and the per-unit processing steps (cost rates).
    const rateOf = (kind: string, key: string) =>
      rateOn(
        costRates.filter((r) => r.kind === kind && r.subjectKey === key),
        today,
        asOf,
      );
    for (const e of req.volumeEstimates) {
      const units = monthlyUnits(e.unitsPerYear);
      const product = subjects?.products.find((p) => p.code === e.productCode) ?? null;
      const litres = product ? litresPerUnit(product.nominalQuantity, product.nominalUnit) : null;
      const fill = rateOf('FILL_LITRE', e.productCode);
      lines.push(
        litres && fill
          ? {
              key: `FILL:${e.productCode}`,
              group: 'UNIT_COST',
              label: `Náplň – ${product!.name}`,
              source: `${units.toDecimalPlaces(2).toFixed()} ks × ${litres.toFixed()} l × sazba ${fill.amount.toFixed()} Kč/l (od ${day(fill.effectiveFrom)}, rev. ${fill.revision})`,
              amount: money(units.times(litres).times(fill.amount)),
              status: 'OK',
            }
          : {
              key: `FILL:${e.productCode}`,
              group: 'UNIT_COST',
              label: `Náplň – ${product?.name ?? e.productCode}`,
              source: !product
                ? 'Produkt není v katalogu.'
                : !litres
                  ? `Jmenovité množství v ${product.nominalUnit} nelze převést na litry.`
                  : 'Chybí sazba náplně za litr.',
              amount: null,
              status: product && litres ? 'MISSING_RATE' : 'MISSING',
            },
      );
      for (const s of PER_UNIT_STEPS) {
        const r = rateOf('PROCESSING_PIECE', s.step);
        lines.push({
          key: `${s.step}:${e.productCode}`,
          group: 'UNIT_COST',
          label: `${s.label} – ${product?.name ?? e.productCode}`,
          source: r
            ? `${units.toDecimalPlaces(2).toFixed()} ks × ${r.amount.toFixed()} Kč/ks (od ${day(r.effectiveFrom)}, rev. ${r.revision})`
            : `Chybí sazba zpracování „${s.label}“.`,
          amount: r ? money(units.times(r.amount)) : null,
          status: r ? 'OK' : 'MISSING_RATE',
        });
      }
    }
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
          'Kapacita bedny podle receptury není ve Financích dostupná: plán závozů a doprava zatím nelze spočítat.',
        settingsHref: null,
      },
      {
        key: 'EMPTY_CRATE_WEIGHT',
        detail: 'Prázdná hmotnost bedny pro svoz zpět není ve Financích dostupná.',
        settingsHref: null,
      },
    );

    // Transport: the chosen site's national routes are shown as the source; the plan needs the
    // crate capacity first (never a crate count typed as a total).
    const option = options.find((o) => o.siteCode === siteCode) ?? null;
    for (const direction of ['OUTBOUND', 'RETURN'] as const) {
      const d = option?.directions.find((x) => x.direction === direction) ?? null;
      lines.push({
        key: `TRANSPORT:${direction}`,
        group: 'TRANSPORT',
        label: direction === 'OUTBOUND' ? 'Doprava tam (plné bedny)' : 'Svoz zpět (prázdné bedny)',
        source:
          d?.status === 'OK'
            ? `Trasa ${d.routeCode} → sazba ${d.rateCode} (${d.carrier} ${d.service}, ${d.model}${d.test ? ', TEST' : ''}); ${req.visitsPerMonth} závozů měsíčně – čeká na kapacitu bedny`
            : 'Bez celostátní trasy pro tuto provozovnu a směr.',
        amount: null,
        status: 'MISSING',
      });
    }

    // Commission and target margin for offers: no documented setting exists yet.
    missing.push(
      {
        key: 'COMMISSION_RATE',
        detail: 'Sazba provize pro nabídky není ve Financích nastavená.',
        settingsHref: null,
      },
      {
        key: 'TARGET_MARGIN',
        detail: 'Cílová příspěvková marže není ve Financích nastavená.',
        settingsHref: null,
      },
    );
    lines.push({
      key: 'COMMISSION',
      group: 'COMMISSION',
      label: 'Provize',
      source: 'Chybí nastavení sazby provize.',
      amount: null,
      status: 'MISSING',
    });
    if (req.currency !== 'CZK')
      missing.push({
        key: 'FX_RATE',
        detail: `Kurz CZK ↔ ${req.currency} s datem platnosti není ve Financích nastavený (nikdy 1:1).`,
        settingsHref: null,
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
      volumes,
      lines,
      missing: unique,
      // Commission, margin and the plan are missing: never a partial price.
      price: null,
      complete: false,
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
