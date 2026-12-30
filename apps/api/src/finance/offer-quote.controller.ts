import { Body, Controller, HttpCode, HttpException, Injectable, Post } from '@nestjs/common';
import {
  OFFER_LABOUR_ACTIVITIES,
  OFFER_LABOUR_ACTIVITY_LABELS,
  OFFER_SCENARIOS,
  offerQuoteRequestSchema,
  type OfferEstimate,
  type OfferEstimateKey,
  type OfferParam,
  type OfferQuote,
  type OfferQuoteRequest,
  ECONOMIC_SETTINGS,
  type EconomicSettingKey,
  type FinanceShippingReferences,
  type OfferProgram,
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
  cashBeforeFirstPayment,
  computeGroup,
  simulateGroup,
  type LabourCapacity,
  type CrateWeights,
  type HotelTransport,
  type RouteGap,
  type Params,
  type ProgramProduct,
} from './offer-economics.js';
import type { PricedRate } from './offer-quote.js';
import { CoreClient } from './core-client.js';
import { Caller, type FinanceCaller } from './finance-access.guard.js';
import { rateInclude, toVersion } from './transport-rates.service.js';
import { ECONOMICS_HREF, EconomicSettingsService } from './economic-settings.service.js';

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
  constructor(
    private readonly prisma: FinancePrismaService,
    private readonly economics: EconomicSettingsService,
    private readonly core: CoreClient,
  ) {}

  async preview(req: OfferQuoteRequest, caller: FinanceCaller): Promise<OfferQuote> {
    const asOf = new Date();
    const today = pragueDay(asOf);
    const countries = [...new Set(req.hotels.map((h) => h.countryCode))];
    const [costRates, routes, rates, settings, settingsProgram] = await Promise.all([
      this.prisma.costRateVersion.findMany({
        where: { kind: { in: ['OVERHEAD_MONTH', 'FILL_LITRE', 'PROCESSING_PIECE'] } },
      }),
      this.prisma.transportRoute.findMany({
        where: { scope: 'ZONE', countryCode: { in: countries } },
        include: { versions: { include: { rate: { select: { code: true } } } } },
      }),
      this.prisma.transportRate.findMany({
        where: { countryCode: { in: countries } },
        include: rateInclude,
      }),
      // Finance → Nastavení → Ekonomika (ADR 0052 rev. 3): the values in force today; a value of
      // the request itself (simulation) overrides one for this preview only.
      this.economics.resolve(today, asOf),
      req.programCode && !req.estimates.program
        ? this.economics.program(req.programCode, today, asOf)
        : Promise.resolve(null),
    ]);
    const overheads = costRates.filter((r) => r.kind === 'OVERHEAD_MONTH');
    const rateOf = (kind: string, key: string) =>
      rateOn(
        costRates.filter((r) => r.kind === kind && r.subjectKey === key),
        today,
        asOf,
      );
    const notes: string[] = [];
    const warnings: string[] = [];
    const e = req.estimates;
    const params = {} as Params;
    const out: OfferParam[] = [];
    const take = (
      key: OfferEstimateKey,
      system: {
        value: Prisma.Decimal | null;
        source: string;
        status?: 'CONFIRMED' | 'ESTIMATED' | 'MEASURED';
      } | null,
    ) => {
      // A value Finance owns in Nastavení ekonomiky links there; the overhead to Nákladové sazby.
      const meta = {
        ...PARAMS[key],
        href: PARAMS[key].href ?? (key in ECONOMIC_SETTINGS ? ECONOMICS_HREF : undefined),
      };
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
      } else if (system?.value) {
        // Finance's own setting (or a system rate): an estimated one keeps the result orientační.
        params[k] = {
          value: system.value,
          estimated: system.status === 'ESTIMATED',
          label: `${meta.label}: ${system.source}`,
        };
        out.push({
          key,
          label: meta.label,
          value: system.value.toFixed(),
          unit: meta.unit,
          origin: 'SYSTEM',
          status: system.status ?? 'CONFIRMED',
          source: system.source,
          settingsHref: meta.href ?? null,
        });
      } else {
        // Missing is never 0: also a setting linked to a missing rate.
        params[k] = { value: null, estimated: false, label: meta.label };
        out.push({
          key,
          label: meta.label,
          value: null,
          unit: meta.unit,
          origin: 'MISSING',
          status: 'MISSING',
          source: system?.source ?? 'Zatím není v Nastavení ekonomiky.',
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
    // The programme: the request's own (simulation) wins; else the chosen one of the settings.
    const program = e.program ?? settingsProgram?.program ?? null;
    if (req.programCode && !e.program && !settingsProgram)
      warnings.push(
        `Program ${req.programCode} v Nastavení ekonomiky k dnešku neplatí: kalkulace je bez programu.`,
      );
    if (req.programCode && e.program && e.program.code !== req.programCode)
      notes.push(
        `Program ${e.program.code} zadaný v této kalkulaci nahrazuje program ${req.programCode} z Nastavení ekonomiky (jen pro tento náhled).`,
      );
    const priceCurrencies = new Set(program?.recipes.map((r) => r.price?.currency) ?? []);
    for (const key of Object.keys(PARAMS) as OfferEstimateKey[]) {
      if (key === 'stressExchangesPerRoomMonth' && !req.stress) continue;
      // Labour by capacity (method B) replaces the summary rate — never both.
      if (key === 'labourPerExchangeCzk' && req.labour.method === 'CAPACITY') continue;
      if ((key === 'targetMarginPercent' || key === 'priceStep') && req.pricing.mode === 'MANUAL')
        continue;
      if (key === 'fxCzkPerSek' && req.currency !== 'SEK' && !priceCurrencies.has('SEK')) continue;
      if (key === 'fxCzkPerEur' && req.currency !== 'EUR' && !priceCurrencies.has('EUR')) continue;
      take(
        key,
        key === 'centralOverheadMonthCzk'
          ? overheadSystem
          : (settings.get(key as EconomicSettingKey) ?? null),
      );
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
    const recipeOf = (ref: string) => program?.recipes.find((r) => r.ref === ref) ?? null;
    const products: ProgramProduct[] | null = program
      ? program.products.map((x) => {
          const recipe = recipeOf(x.recipeRef)!;
          const price = recipe.price;
          const f = price ? fxOf(price.currency) : null;
          // Without a simulation price, the FILL_LITRE rate of the explicitly linked catalogue
          // product (ADR 0050) prices the recipe; no link, no system price.
          const system =
            !price && recipe.catalogProductCode
              ? rateOf('FILL_LITRE', recipe.catalogProductCode)
              : null;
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
            czkPerLitre:
              price && f
                ? D(price.amount).div(price.perLitres).times(f)
                : system
                  ? system.amount
                  : null,
            priceSource: price
              ? `receptura ${recipe.ref} ${recipe.label}: ${price.amount} ${price.currency}/${price.perLitres} l, ${price.source}`
              : system
                ? `sazba náplně ${recipe.catalogProductCode} v Nákladových sazbách (od ${system.effectiveFrom.toISOString().slice(0, 10)}, rev. ${system.revision})`
                : `chybí (receptura ${recipe.ref} nemá cenu ani vazbu na katalogový produkt se sazbou)`,
            priceEstimated:
              price?.status === 'ESTIMATED' ||
              (price?.currency === 'EUR' && !!params.fxCzkPerEur?.estimated) ||
              (price?.currency === 'SEK' && !!params.fxCzkPerSek?.estimated),
          };
        })
      : null;
    // System processing rates: their content (labour vs. technology) is not documented, so they
    // never replace the per-exchange labour and washing technology (no double labour).
    for (const step of ['FILLING', 'WASHING', 'LABELLING']) {
      const r = rateOf('PROCESSING_PIECE', step);
      if (r)
        notes.push(
          `Sazba zpracování ${step} ${r.amount.toFixed()} Kč/ks (Nákladové sazby) není použita: není doloženo, zda obsahuje práci, takže by se práce mohla započítat dvakrát. Kalkulace používá práci a technologii mytí na výměnu.`,
        );
    }
    out.unshift({
      key: 'program',
      label: 'Produktový program a normy spotřeby',
      value: program ? `${program.label}: ${program.products.length} produktů` : null,
      unit: 'ml/hostonoc',
      origin: e.program ? 'SIMULATION' : program ? 'SYSTEM' : 'MISSING',
      status: program
        ? program.products.some((x) => x.normsStatus === 'ESTIMATED')
          ? 'ESTIMATED'
          : 'CONFIRMED'
        : 'MISSING',
      source: program
        ? [
            ...(settingsProgram && !e.program ? [settingsProgram.source] : []),
            ...new Set(program.products.map((x) => x.normsSource)),
          ].join('; ')
        : 'Program zatím není vybraný ani v Nastavení ekonomiky.',
      settingsHref: ECONOMICS_HREF,
    });

    // Transport per hotel row: ONE serving site (chosen, or the only one with routes for the
    // country); per direction the route covering the hotel's postal code (a range beats the whole
    // country), never directions from two sites.
    const rateByCode = new Map(rates.map((r) => [r.code, r]));
    const inForce = routes
      .map((r) => ({ r, v: effectiveAt(r.versions, dayDate(today), asOf) }))
      .filter((x) => x.v !== null);
    const covers = (
      r: { postalFrom: string | null; postalTo: string | null },
      postal: string | null,
    ) => {
      if (r.postalFrom === null || r.postalTo === null) return true;
      if (!postal) return false;
      const d = postal.replace(/\D/g, '');
      return d.length === r.postalFrom.length && r.postalFrom <= d && d <= r.postalTo;
    };
    const hotelSites: (string | null)[] = [];
    const transport: (HotelTransport | null)[] = req.hotels.map((h) => {
      const here = inForce.filter((x) => x.r.countryCode === h.countryCode);
      const sites = [
        ...new Set(here.map((x) => x.r.siteCode).filter((c): c is string => !!c)),
      ].sort();
      const site = h.siteCode ?? (sites.length === 1 ? sites[0]! : null);
      hotelSites.push(site);
      // A direction with a documented estimate (or one price for the whole trip) does not use its
      // route: neither a site nor a postal code is asked for because of it.
      const needed = (['OUTBOUND', 'RETURN'] as const).filter(
        (d) =>
          !h.transportJointEstimate &&
          !(d === 'OUTBOUND' ? h.transportOutboundEstimate : h.transportReturnEstimate),
      );
      const dirsWord = (ds: readonly ('OUTBOUND' | 'RETURN')[]) =>
        ds.length === 2 ? 'tam i zpět' : ds[0] === 'OUTBOUND' ? 'tam' : 'zpět';
      if (!h.siteCode && sites.length > 1 && needed.length > 0)
        warnings.push(
          `Hotel „${h.name}“: trasy do ${h.countryCode} má více provozoven (${sites.join(', ')}) – vyberte obsluhující provozovnu${needed.length === 1 ? ` (směr ${dirsWord(needed)})` : ''}.`,
        );
      if (!site) {
        // No rate line for either direction: say why (no route to the country, or a site to choose).
        const why: RouteGap =
          sites.length > 1
            ? { reason: 'SITE_CHOICE', sites }
            : { reason: 'NO_SITE', countryCode: h.countryCode };
        return { outbound: null, ret: null, source: '', gaps: { OUTBOUND: why, RETURN: why } };
      }
      const priced = (direction: 'OUTBOUND' | 'RETURN'): PricedRate | RouteGap => {
        const atSite = here.filter((x) => x.r.siteCode === site && x.r.direction === direction);
        const fit = atSite.filter((x) => covers(x.r, h.postalCode));
        const ranged = fit.filter((x) => x.r.postalFrom !== null);
        const best = ranged.length ? ranged : fit;
        if (best.length === 0)
          // The postal code is asked for only when it would decide: no route without it, and the
          // site has routes of this direction for postal ranges only.
          return !h.postalCode && atSite.some((x) => x.r.postalFrom !== null)
            ? { reason: 'POSTAL_NEEDED', site, countryCode: h.countryCode }
            : { reason: 'NO_ROUTE', site, countryCode: h.countryCode, postalCode: h.postalCode };
        if (best.length > 1)
          return { reason: 'AMBIGUOUS', site, routes: best.map((x) => x.r.code).sort() };
        const row = rateByCode.get(best[0]!.v!.rate.code);
        if (!row) return { reason: 'RATE_NOT_FOUND', site, rateCode: best[0]!.v!.rate.code };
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
      const isGap = (x: PricedRate | RouteGap): x is RouteGap => 'reason' in x;
      const po = priced('OUTBOUND');
      const pr = priced('RETURN');
      const o = isGap(po) ? null : po;
      const r = isGap(pr) ? null : pr;
      // Only the directions in use whose route needs the postal code are named.
      const postal = needed.filter((d) => {
        const g = d === 'OUTBOUND' ? po : pr;
        return isGap(g) && g.reason === 'POSTAL_NEEDED';
      });
      if (postal.length > 0)
        warnings.push(
          `Hotel „${h.name}“: pro ${site} (směr ${dirsWord(postal)}) existují jen regionální tarify – zadejte PSČ.`,
        );
      const gaps: HotelTransport['gaps'] = {};
      if (isGap(po)) gaps.OUTBOUND = po;
      if (isGap(pr)) gaps.RETURN = pr;
      return {
        outbound: o,
        ret: r,
        source: `Provozovna ${site}; trasy: tam ${o?.rate.code ?? '–'}, zpět ${r?.rate.code ?? '–'}`,
        gaps,
      };
    });

    // Labour, method B: time norms × hourly costs weighted by who does the work.
    const L = req.labour;
    const labourParam = (
      key: string,
      labelText: string,
      unit: string,
      v: OfferEstimate | null,
      required = true,
    ) => {
      // A value that does not change the cost (e.g. the rate of a role with a 0 % share, the
      // FTE hours) is listed only when given — its absence never makes the result incomplete.
      if (!v && !required) return null;
      out.push({
        key: `labour.${key}`,
        label: labelText,
        value: v?.value ?? null,
        unit,
        origin: v ? 'SIMULATION' : 'MISSING',
        status: v ? v.status : 'MISSING',
        source: v?.source ?? 'Nezadáno.',
        settingsHref: null,
      });
      return v ? D(v.value) : null;
    };
    let labour: LabourCapacity | null = null;
    if (L.method === 'CAPACITY') {
      // Every step needs its time or a conscious 0; a missing step makes labour incomplete (never
      // silently dropped), and each norm keeps its own source.
      const missingSteps = OFFER_LABOUR_ACTIVITIES.filter((a) => !L.minutesPerExchange[a]);
      const minutes = missingSteps.length
        ? null
        : OFFER_LABOUR_ACTIVITIES.reduce((t, a) => t.plus(L.minutesPerExchange[a]!.value), D(0));
      out.push({
        key: 'labour.minutes',
        label: 'Časové normy na výměnu (min)',
        value: minutes ? minutes.toFixed() : null,
        unit: 'min',
        origin: minutes ? 'SIMULATION' : 'MISSING',
        status: minutes
          ? OFFER_LABOUR_ACTIVITIES.some((a) => L.minutesPerExchange[a]!.status === 'ESTIMATED')
            ? 'ESTIMATED'
            : 'CONFIRMED'
          : 'MISSING',
        source: [
          ...(missingSteps.length
            ? [
                `Chybí čas (nebo vědomá 0): ${missingSteps.map((a) => OFFER_LABOUR_ACTIVITY_LABELS[a]).join(', ')}.`,
              ]
            : []),
          ...OFFER_LABOUR_ACTIVITIES.filter((a) => L.minutesPerExchange[a]).map((a) => {
            const n = L.minutesPerExchange[a]!;
            return `${OFFER_LABOUR_ACTIVITY_LABELS[a]} ${n.value} min (${n.source})`;
          }),
        ].join(' · '),
        settingsHref: null,
      });
      const share = (v: Prisma.Decimal | null) => (v ? v.div(100) : null);
      const so = share(labourParam('ownerShare', 'Podíl práce majitele', '%', L.ownerSharePercent));
      const se = share(
        labourParam('employeeShare', 'Podíl práce zaměstnanců', '%', L.employeeSharePercent),
      );
      const sx = share(
        labourParam('externalShare', 'Podíl externí práce', '%', L.externalSharePercent),
      );
      const role = (shareV: Prisma.Decimal | null, rate: Prisma.Decimal | null) =>
        shareV === null ? null : shareV.isZero() ? D(0) : rate ? rate.times(shareV) : null;
      const emp = labourParam(
        'employeeHourly',
        'Hodinový náklad zaměstnance',
        'Kč/h',
        L.employeeHourlyCzk,
        !se || !se.isZero(),
      );
      const ext = labourParam(
        'externalHourly',
        'Hodinová sazba externisty',
        'Kč/h',
        L.externalHourlyCzk,
        !sx || !sx.isZero(),
      );
      const own = labourParam(
        'ownerReplacementHourly',
        'Ekonomická hodnota hodiny majitele (náhrada zaměstnancem)',
        'Kč/h',
        L.ownerReplacementHourlyCzk,
        !so || !so.isZero(),
      );
      labour = {
        minutesPerExchange: minutes,
        employeeHourly: role(se, emp),
        externalHourly: role(sx, ext),
        ownerHourly: role(so, own),
        source: `majitel ${L.ownerSharePercent?.value ?? '?'} %, zaměstnanci ${L.employeeSharePercent?.value ?? '?'} %, externisté ${L.externalSharePercent?.value ?? '?'} %`,
        estimated: true,
      };
      labourParam('hoursPerFte', 'Hodin na jeden úvazek (FTE) měsíčně', 'h', L.hoursPerFte, false);
      labourParam('availableFte', 'Dostupná kapacita (FTE)', 'FTE', L.availableFte, false);
    }
    const extraCentral = [
      ...(L.adminMonthCzk
        ? [
            {
              key: 'ADMIN',
              label: 'Administrativa (jednou za firmu)',
              source: L.adminMonthCzk.source,
              amount: D(L.adminMonthCzk.value),
              estimated: true,
            },
          ]
        : []),
      ...(L.managementMonthCzk
        ? [
            {
              key: 'MANAGEMENT',
              label: 'Management a odměna jednatele (bez podílu na zisku)',
              source: L.managementMonthCzk.source,
              amount: D(L.managementMonthCzk.value),
              estimated: true,
            },
          ]
        : []),
    ];
    // Crate weights from the catalogue (owner 2026-12-29): the recipe's linked catalogue product
    // (the same explicit link that prices its fill) gives W1's full crate out and the derived
    // returned crate back, only for the crate capacity this calculation plans with. Asked only
    // after the routes are selected and only when a direction in use has a pallet tariff that
    // needs kilograms — one batch per offer; per-crate tariffs and estimates never wait on it.
    const palletNeedsKg = req.hotels.some((h, i) => {
      const t = transport[i];
      if (!t || h.transportJointEstimate) return false;
      return (
        (!h.transportOutboundEstimate && needsKg(t.outbound)) ||
        (!h.transportReturnEstimate && needsKg(t.ret))
      );
    });
    const crateWeights =
      program && palletNeedsKg
        ? await this.crateWeights(program, caller, params.crateCapacity?.value ?? null)
        : undefined;
    const input = {
      labour,
      extraCentral,
      hotels: req.hotels,
      scenario: req.scenario,
      stress: req.stress,
      products,
      params,
      transport,
      crateWeights,
      fx,
      fxEstimated,
      method: req.pricing.method,
    };
    const manual = req.pricing.manualPricePerRoomMonth
      ? D(req.pricing.manualPricePerRoomMonth)
      : null;
    const g = computeGroup(input, { mode: req.pricing.mode, manual });
    // The primary price (manual, or the recommended one when it exists) is kept apart from the
    // comparison prices: a comparison price is never shown as the offer's revenue.
    const primary = req.pricing.mode === 'MANUAL' ? manual : g.recommended;
    const prices = [
      ...(primary ? [primary] : []),
      ...req.pricing.comparePrices.map((p) => D(p)).filter((p) => !primary || !p.equals(primary)),
    ];
    const comparison = comparePrices(input, prices, req.stress ? [req.scenario] : OFFER_SCENARIOS);

    // Labour budget and capacity (identical hotels × count).
    const byCount = (f: (h: (typeof g.hotels)[number]) => Prisma.Decimal | null) =>
      g.hotels.every((h) => f(h) !== null)
        ? g.hotels.reduce((t, h, i) => t.plus(f(h)!.times(req.hotels[i]!.count)), D(0))
        : null;
    const hours = labour ? byCount((h) => h.labourHours) : null;
    const split = labour
      ? {
          employee: byCount((h) => h.labourSplit?.employee ?? null),
          external: byCount((h) => h.labourSplit?.external ?? null),
          owner: byCount((h) => h.labourSplit?.owner ?? null),
        }
      : null;
    const normative = labour
      ? null
      : byCount((h) => {
          const l = h.lines.find((x) => x.key === 'LABOUR');
          return l?.amount ? D(l.amount) : null;
        });
    const admin = L.adminMonthCzk ? D(L.adminMonthCzk.value) : D(0);
    const management = L.managementMonthCzk ? D(L.managementMonthCzk.value) : D(0);
    const production = split
      ? split.employee && split.external && split.owner
        ? split.employee.plus(split.external).plus(split.owner)
        : null
      : normative;
    const exchangesTotal = byCount((h) => h.exchanges);
    const hpf = L.hoursPerFte ? D(L.hoursPerFte.value) : null;
    const fte = hours && hpf && !hpf.isZero() ? hours.div(hpf) : null;
    const avail = L.availableFte ? D(L.availableFte.value) : null;
    const m2 = (d: Prisma.Decimal | null) => (d ? d.toDecimalPlaces(2).toFixed(2) : null);
    const labourOut = {
      method: L.method,
      hoursMonth: hours ? hours.toDecimalPlaces(1).toFixed() : null,
      fte: fte ? fte.toDecimalPlaces(2).toFixed(2) : null,
      utilisationPercent:
        fte && avail && !avail.isZero()
          ? fte.div(avail).times(100).toDecimalPlaces(1).toFixed()
          : null,
      productionEmployeeCzk: m2(split ? split.employee : null),
      externalCzk: m2(split ? split.external : null),
      ownerEconomicCzk: m2(split ? split.owner : null),
      ownerCashCzk: split ? '0.00' : null,
      adminCzk: m2(admin),
      managementCzk: m2(management),
      totalEconomicCzk: m2(production ? production.plus(admin).plus(management) : null),
      totalCashCzk: m2(
        production
          ? production
              .minus(split?.owner ?? D(0))
              .plus(admin)
              .plus(management)
          : null,
      ),
      costPerBottleCzk:
        production && exchangesTotal && !exchangesTotal.isZero()
          ? production.div(exchangesTotal).toDecimalPlaces(2).toFixed(2)
          : null,
    };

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
    // Capacity (method B), information only: the exact hours needed by all hotels (× count) vs.
    // the hours available in total (all people together: available FTE × hours per FTE), from
    // the unrounded values. Unknown capacity is never 0 (no warning); 0 capacity needs no
    // division. It changes no price, trust, wage, margin or capacity, and never assumes how the
    // missing hours are covered.
    if (L.method === 'CAPACITY' && hours && hpf && avail) {
      const available = avail.times(hpf);
      if (hours.greaterThan(available)) {
        // At most 3 decimals for display; a positive value that would round to 0 is shown as
        // "méně než 0,001" (never "0 h" missing), while a true 0 (no capacity) stays "0".
        const h = (d: Prisma.Decimal) =>
          d.isPositive() && d.lessThan('0.0005')
            ? 'méně než 0,001'
            : d.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP).toFixed().replace('.', ',');
        // The available hours exactly as entered (FTE × hours per FTE, ≤ 12 decimals), so they
        // never look equal to the hours needed.
        const exactly = (d: Prisma.Decimal) => d.toFixed().replace('.', ',');
        warnings.push(
          `Kapacita práce nestačí: potřeba ${h(hours)} h měsíčně, dostupné celkem ${exactly(available)} h, chybí ${h(hours.minus(available))} h.`,
        );
      }
    }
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
        'Návratnost je orientační: investice (vybavení a první náplně) ÷ provozní peněžní tok měsíčně (výsledek + rozpočítání vybavení + neplacená práce majitele, po obchodní rezervě); bez první expedice a pracovního kapitálu.',
      );
    if (req.hotels.some((h) => h.historicalUnitsPerYear !== null))
      warnings.push(
        'Historická spotřeba je jen zobrazená: jednotka, objem a rozpad produktů nejsou potvrzené, do výpočtu se nepřebírá.',
      );
    /** A group volume, or null when any hotel's volume is unknown (never a false 0). */
    const sum = (f: (h: (typeof g.hotels)[number]) => Prisma.Decimal | null) =>
      g.hotels.every((h) => f(h) !== null)
        ? g.hotels
            .reduce((s, h, i) => s.plus(f(h)!.times(req.hotels[i]!.count)), D(0))
            .toDecimalPlaces(3)
            .toFixed()
        : null;
    const vol = (d: Prisma.Decimal | null) => (d ? d.toDecimalPlaces(3).toFixed() : null);
    const costsExcl = g.direct && g.centralAmount ? g.direct.plus(g.centralAmount) : null;
    const money = (d: Prisma.Decimal | null) => (d ? d.toDecimalPlaces(2).toFixed(2) : null);
    // Partial working capital (balances by payment terms, the cosmetics stock, the reserve) and
    // the cash before the customer's first payment — a partial estimate with named assumptions.
    const W = req.workingCapital;
    // Cosmetics per month; null without a programme or with an unknown line (never an empty-sum 0).
    const cosmetics = byCount((h) => {
      const c = h.lines.filter((l) => l.key.startsWith('COSMETICS:'));
      return c.length && c.every((l) => l.amount)
        ? c.reduce((t, l) => t.plus(l.amount!), D(0))
        : null;
    });
    const dec = (v: OfferEstimate | null) => (v ? D(v.value) : null);
    const daysOf = (v: OfferEstimate | null) => (v ? D(v.value).div(30) : null);
    const revenueCzk = g.economics && !incomplete ? D(g.economics.revenueMonthCzk) : null;
    const receivables =
      revenueCzk && W.customerPaymentDays ? revenueCzk.times(daysOf(W.customerPaymentDays)!) : null;
    const payables =
      cosmetics && W.supplierPaymentDays ? cosmetics.times(daysOf(W.supplierPaymentDays)!) : null;
    const stock = cosmetics && W.stockDays ? cosmetics.times(daysOf(W.stockDays)!) : null;
    const reserveCash = dec(W.operatingReserveCzk);
    const cash = cashBeforeFirstPayment({
      investment: incomplete ? null : g.investment,
      paidCostsMonth: incomplete ? null : g.paidCostsMonth,
      cosmeticsMonth: cosmetics,
      customerDays: dec(W.customerPaymentDays),
      supplierDays: dec(W.supplierPaymentDays),
      stockDays: dec(W.stockDays),
      reserve: reserveCash,
    });
    const simulation = simulateGroup(
      g.hotels.map((h, i) => ({
        count: req.hotels[i]!.count,
        perProduct: h.perProduct,
        known: h.exchanges !== null,
      })),
      params.crateCapacity.value,
      req.simulationMonths,
    );
    return {
      labour: labourOut,
      operatingCashMonthCzk:
        g.operatingCashMonth && !incomplete
          ? g.operatingCashMonth.toDecimalPlaces(2).toFixed(2)
          : null,
      paidCostsMonthCzk: m2(incomplete ? null : g.paidCostsMonth),
      workingCapital: {
        receivablesCzk: m2(receivables),
        payablesCzk: m2(payables),
        stockCzk: m2(stock),
        operatingReserveCzk: m2(reserveCash),
        costsInCustomerTermCzk: m2(cash.costsInTerm),
        supplierCreditCzk: m2(cash.supplierCredit),
        stockPaidBeforeFirstPaymentCzk: m2(cash.stockPaid),
        cashBeforeFirstPaymentCzk: m2(cash.amount),
        assumptions: cash.assumptions,
        partial: true as const,
      },
      simulation,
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
        usedLitresYear: vol(h.usedLitresYear),
        exchangesMonth: vol(h.exchanges),
        purchasedLitresMonth: vol(h.purchased),
        siteCode: hotelSites[i] ?? null,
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
        usedLitresYear: sum((h) => h.usedLitresYear),
        exchangesMonth: sum((h) => h.exchanges),
        purchasedLitresMonth: sum((h) => h.purchased),
        revenueMonth: primary ? money(primary.times(g.roomsTotal)) : null,
        revenueYear: primary ? money(primary.times(g.roomsTotal).times(12)) : null,
      },
      recommendedPricePerRoomMonth: g.recommended ? g.recommended.toFixed(2) : null,
      breakEvenPricePerRoomMonth: g.breakEven ? g.breakEven.toFixed(2) : null,
      economics: incomplete ? null : g.economics,
      paybackMonths: incomplete || !g.payback ? null : g.payback.toFixed(),
      comparison,
      warnings,
      notes,
    };
  }

  /**
   * Per programme product: W1's full crate (out) and the derived returned crate (back) of its
   * recipe's linked catalogue product, read from the core contract. Only for the crate capacity
   * planned here (a weight of another crate size is never rescaled); unknown stays null, never 0.
   */
  private async crateWeights(
    program: OfferProgram,
    caller: FinanceCaller,
    capacity: Prisma.Decimal | null,
  ): Promise<CrateWeights | undefined> {
    const link = new Map(
      program.products.map((x) => [
        x.key,
        program.recipes.find((r) => r.ref === x.recipeRef)?.catalogProductCode ?? null,
      ]),
    );
    const codes = [...new Set([...link.values()].filter((c): c is string => c !== null))];
    // No recipe links a catalogue product: nothing is asked of the core (as before).
    if (codes.length === 0) return undefined;
    const grossG = new Map<string, string | null>();
    const emptyG = new Map<string, string | null>();
    const productCodes = new Map<string, string>();
    let rows: FinanceShippingReferences;
    try {
      rows = await this.core.shippingReferences(caller.sessionToken, codes);
    } catch (e) {
      // The core unavailable (timeout, 5xx): no weight for any product — the directions that
      // need kilograms are not priced and say why; everything else stands. 401/403 stay the
      // user's answer (never "a missing weight").
      if (!(e instanceof HttpException) || e.getStatus() !== 503) throw e;
      const text =
        'vážení z katalogu je teď nedostupné (AYVO OS neodpověděl) – směr s paletovou sazbou nelze ocenit';
      return { grossG, emptyG, productCodes, why: { OUTBOUND: text, RETURN: text } };
    }
    const refs = new Map(rows.map((r) => [r.productCode, r]));
    const why: Record<'OUTBOUND' | 'RETURN', string[]> = { OUTBOUND: [], RETURN: [] };
    const neither = (key: string, text: string) => {
      why.OUTBOUND.push(text);
      why.RETURN.push(text);
      grossG.set(key, null);
      emptyG.set(key, null);
    };
    for (const x of program.products) {
      const code = link.get(x.key) ?? null;
      if (!code) {
        neither(x.key, `${x.label}: receptura ${x.recipeRef} nemá vazbu na katalogový produkt`);
        continue;
      }
      const ref = refs.get(code);
      if (!ref) {
        neither(x.key, `${code}: AYVO OS pro produkt nevrátil žádný údaj`);
        continue;
      }
      productCodes.set(x.key, code);
      // The weight is used only for exactly the planned crate size: an unknown capacity (an
      // older core sends none) or another one never prices either direction.
      const cap = ref.crateCapacity ?? null;
      if (cap === null) {
        neither(
          x.key,
          ref.crateCapacity === undefined || ref.returnMissing === undefined
            ? `${code}: AYVO OS neposílá kapacitu bedny k hmotnosti (starší verze jádra) – hmotnost nelze ověřit`
            : `${code}: ${missingWords(ref.missing.length ? ref.missing : ref.returnMissing)}`,
        );
        continue;
      }
      if (capacity === null || !capacity.equals(cap)) {
        neither(
          x.key,
          `${code}: hmotnost z katalogu je pro bednu po ${cap}, kalkulace plánuje po ${capacity?.toFixed() ?? '(chybí kapacita)'}`,
        );
        continue;
      }
      grossG.set(x.key, ref.expectedPackageG);
      if (ref.expectedPackageG === null) why.OUTBOUND.push(`${code}: ${missingWords(ref.missing)}`);
      const back = ref.expectedReturnG ?? null;
      emptyG.set(x.key, back);
      if (back === null)
        why.RETURN.push(
          ref.returnMissing
            ? `${code}: ${missingWords(ref.returnMissing)}`
            : `${code}: jádro hmotnost vratky zatím neposílá`,
        );
    }
    const join = (xs: string[]) =>
      xs.length ? `hmotnost z katalogu chybí – ${xs.join('; ')}` : null;
    return {
      grossG,
      emptyG,
      productCodes,
      why: { OUTBOUND: join(why.OUTBOUND), RETURN: join(why.RETURN) },
    };
  }
}

/**
 * Finance → Kalkulace nabídky: one calculation for one or more hotels — no prospect, hotel,
 * contract or invoice; nothing stored. The existing finance:cost_rates_read (ADMIN).
 */
/** A selected, valid pallet tariff prices by kilograms (a per-crate one never does). */
const needsKg = (p: PricedRate | null) => !!p?.version && p.rate.model === 'PALLET_BAND';

const MISSING_WORDS: Record<string, string> = {
  PRODUCT: 'produkt není v katalogu',
  RECIPE: 'produkt nemá aktivní recepturu s typem bedny',
  BOTTLE: 'chybí vážení hotové lahve',
  TARE: 'chybí tára bedny',
  PACKAGE: 'chybí rozměry přepravního balení',
  PACKAGE_MASS: 'chybí hmotnost přídavného balení',
  BOTTLE_BODY: 'receptura nemá tělo lahve',
};
const missingWords = (codes: readonly string[]) =>
  codes
    .map((c) =>
      c.startsWith('COMPONENT:')
        ? `chybí vážení komponenty ${c.slice(10)}`
        : (MISSING_WORDS[c] ?? c),
    )
    .join(', ');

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
