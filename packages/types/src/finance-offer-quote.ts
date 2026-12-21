import { z } from 'zod';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19, economic model doc 072): ONE offer calculation
 * for one or more hotels — no prospect, hotel, contract or invoice; read only, nothing stored,
 * never shown to a client; all amounts without VAT. Every input has an origin and a state
 * (CONFIRMED, ESTIMATED, MEASURED, MISSING). Values Finance does not hold yet may be given as
 * SIMULATION ESTIMATES: they apply to this calculation only, never change a system rate and make
 * the result "orientační" (INDICATIVE). A missing input is never 0.
 */
const decimal = z.string().regex(/^\d{1,13}(\.\d{1,6})?$/);
/** A decimal within (or at) bounds: `gt` excludes the lower bound, `lt` the upper one. */
const ranged = (
  o: { gt?: number; gte?: number; lt?: number; lte?: number; dp?: number },
  msg: string,
) =>
  z
    .string()
    .regex(new RegExp(`^\\d{1,13}(\\.\\d{1,${o.dp ?? 6}})?$`), msg)
    .refine((v) => {
      const n = Number(v);
      return (
        (o.gt === undefined || n > o.gt) &&
        (o.gte === undefined || n >= o.gte) &&
        (o.lt === undefined || n < o.lt) &&
        (o.lte === undefined || n <= o.lte)
      );
    }, msg);
/** A price in an offer currency: more than 0, at most 2 decimals (the result's precision). */
const offerPrice = ranged({ gt: 0, dp: 2 }, 'Cena: číslo větší než 0, nejvýše 2 desetinná místa.');
const signed = z.string().regex(/^-?\d+(\.\d+)?$/);

export const OFFER_QUOTE_CURRENCIES = ['CZK', 'EUR', 'SEK'] as const;
export const OFFER_SCENARIOS = ['LOW', 'MID', 'PLAN', 'HIGH'] as const;
export type OfferScenario = (typeof OFFER_SCENARIOS)[number];
export const OFFER_VALUE_STATES = ['CONFIRMED', 'ESTIMATED', 'MEASURED'] as const;

/** One simulation value: what it is worth, where it comes from, how sure it is. */
export const offerEstimateSchema = z.strictObject({
  value: decimal,
  source: z.string().trim().min(1).max(200),
  status: z.enum(OFFER_VALUE_STATES),
});
export type OfferEstimate = z.infer<typeof offerEstimateSchema>;
const est = offerEstimateSchema.nullable().default(null);

/** A recipe and its ONE price: every product position filled from it uses the same price. */
export const offerRecipeSchema = z.strictObject({
  ref: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(80),
  /**
   * The catalogue product whose FILL_LITRE rate (ADR 0050) prices this recipe — an explicit link;
   * used only when no simulation price is given. Null = no proven link.
   */
  catalogProductCode: z.string().trim().min(1).max(80).nullable().default(null),
  /** The cosmetics price: `amount` in `currency` per `perLitres` litres; null = missing. */
  price: z
    .strictObject({
      amount: ranged({ gte: 0, dp: 4 }, 'Cena receptury: číslo 0 nebo více.'),
      currency: z.enum(OFFER_QUOTE_CURRENCIES),
      perLitres: ranged({ gt: 0 }, 'Počet litrů ceny musí být větší než 0.'),
      source: z.string().trim().min(1).max(200),
      status: z.enum(OFFER_VALUE_STATES),
    })
    .nullable()
    .default(null),
});

export const offerProgramProductSchema = z.strictObject({
  /** A position in the programme (the same recipe may fill several positions). */
  key: z.string().regex(/^[A-Z0-9-]{1,30}$/),
  label: z.string().trim().min(1).max(80),
  recipeRef: z.string().trim().min(1).max(40),
  /** ml per guest night per scenario. */
  normsMl: z
    .strictObject({ LOW: decimal, MID: decimal, PLAN: decimal, HIGH: decimal })
    .refine((n) => Number(n.PLAN) > 0, 'Norma pro plán musí být větší než 0.'),
  normsSource: z.string().trim().min(1).max(200),
  normsStatus: z.enum(OFFER_VALUE_STATES),
});

/** The programme code (a simulation programme, or one of Nastavení ekonomiky). */
export const offerProgramCodeSchema = z.string().regex(/^[A-Z0-9-]{1,30}$/);
/**
 * A product programme: recipes (each ONE price) and the positions filled from them, with their
 * norms. The same shape as a simulation programme and as a programme of Nastavení ekonomiky.
 */
export const offerProgramSchema = z
  .strictObject({
    code: offerProgramCodeSchema,
    label: z.string().trim().min(1).max(80),
    recipes: z.array(offerRecipeSchema).min(1).max(20),
    products: z.array(offerProgramProductSchema).min(1).max(20),
  })
  .refine((p) => new Set(p.recipes.map((r) => r.ref)).size === p.recipes.length, 'Each recipe once')
  .refine(
    (p) => p.products.every((x) => p.recipes.some((r) => r.ref === x.recipeRef)),
    'Every product names a listed recipe',
  )
  .refine(
    (p) => new Set(p.products.map((x) => x.key)).size === p.products.length,
    'Each position once',
  );
export type OfferProgram = z.infer<typeof offerProgramSchema>;

/** The allowed range of each simulation value (also checked by the form before computing). */
export const OFFER_ESTIMATE_RULES: Record<
  string,
  { gt?: number; gte?: number; lt?: number; int?: boolean; dp?: number; message: string }
> = {
  bottleMl: { gt: 0, message: 'Objem lahve musí být větší než 0 ml.' },
  residualPercent: { gte: 0, lt: 100, message: 'Zbytek v lahvi: 0 až méně než 100 %.' },
  fillLossPercent: { gte: 0, lt: 100, message: 'Ztráty při plnění: 0 až méně než 100 %.' },
  crateCapacity: { gte: 1, int: true, message: 'Kapacita přepravky: celé číslo, alespoň 1.' },
  crateRoundsInCirculation: { gt: 0, message: 'Přepravek v oběhu: více než 0.' },
  stressExchangesPerRoomMonth: { gt: 0, message: 'Zátěž: více než 0 výměn.' },
  labourPerExchangeCzk: { gte: 0, message: 'Práce: 0 nebo více.' },
  washingTechPerExchangeCzk: { gte: 0, message: 'Mytí: 0 nebo více.' },
  damagePerExchangeCzk: { gte: 0, message: 'Poškození: 0 nebo více.' },
  otherOpsPerRoomMonthCzk: { gte: 0, message: 'Ostatní provoz: 0 nebo více.' },
  inboundFreightPerRoomMonthCzk: { gte: 0, message: 'Příchozí doprava: 0 nebo více.' },
  hotelFixedMonthCzk: { gte: 0, message: 'Fixní režie hotelu: 0 nebo více.' },
  centralOverheadMonthCzk: { gte: 0, message: 'Centrální režie: 0 nebo více.' },
  commercialReservePercent: { gte: 0, lt: 100, message: 'Rezerva: 0 až méně než 100 %.' },
  targetMarginPercent: { gte: 0, lt: 100, message: 'Cílová marže: 0 až méně než 100 %.' },
  commissionPercent: { gte: 0, lt: 100, message: 'Provize: 0 až méně než 100 %.' },
  priceStep: { gt: 0, dp: 2, message: 'Cenový krok: více než 0, nejvýše 2 desetinná místa.' },
  fxCzkPerEur: { gt: 0, message: 'Kurz CZK/EUR musí být větší než 0.' },
  fxCzkPerSek: { gt: 0, message: 'Kurz CZK/SEK musí být větší než 0.' },
  bottleCzk: { gte: 0, message: 'Cena lahve: 0 nebo více.' },
  pumpCzk: { gte: 0, message: 'Cena pumpičky: 0 nebo více.' },
  labelCzk: { gte: 0, message: 'Cena etikety: 0 nebo více.' },
  crateCzk: { gte: 0, message: 'Cena přepravky: 0 nebo více.' },
  holderCzk: { gte: 0, message: 'Cena držáku: 0 nebo více.' },
  holdersPerRoom: { gte: 0, int: true, message: 'Držáků na pokoj: celé číslo, 0 nebo více.' },
  setsInCirculation: { gt: 0, message: 'Sad lahví v oběhu: více než 0.' },
  brandingPerHotelCzk: { gte: 0, message: 'Branding: 0 nebo více.' },
  installationPerRoomCzk: { gte: 0, message: 'Instalace: 0 nebo více.' },
  paybackMonths: {
    gte: 1,
    int: true,
    message: 'Horizont návratnosti: celé číslo, alespoň 1 měsíc.',
  },
};

/** Simulation-only estimates (never stored, never a system rate). Each null = not given. */
export const offerEstimatesSchema = z
  .strictObject({
    program: offerProgramSchema.nullable().default(null),
    bottleMl: est,
    residualPercent: est,
    fillLossPercent: est,
    crateCapacity: est,
    /** Crates in circulation per crates of one delivery (at the hotel, in transit, washing). */
    crateRoundsInCirculation: est,
    /** Stress: bottle exchanges per room and month (all products), instead of the norms. */
    stressExchangesPerRoomMonth: est,
    labourPerExchangeCzk: est,
    washingTechPerExchangeCzk: est,
    damagePerExchangeCzk: est,
    otherOpsPerRoomMonthCzk: est,
    inboundFreightPerRoomMonthCzk: est,
    hotelFixedMonthCzk: est,
    centralOverheadMonthCzk: est,
    commercialReservePercent: est,
    targetMarginPercent: est,
    commissionPercent: est,
    /** The price step in the offer currency (e.g. 0.10). */
    priceStep: est,
    /** CZK per one unit of the offer currency (and of a cosmetics price currency). */
    fxCzkPerEur: est,
    fxCzkPerSek: est,
    bottleCzk: est,
    pumpCzk: est,
    labelCzk: est,
    crateCzk: est,
    holderCzk: est,
    holdersPerRoom: est,
    setsInCirculation: est,
    brandingPerHotelCzk: est,
    installationPerRoomCzk: est,
    paybackMonths: est,
  })
  .superRefine((e, ctx) => {
    for (const [key, rule] of Object.entries(OFFER_ESTIMATE_RULES)) {
      const v = (e as Record<string, OfferEstimate | null>)[key];
      if (!v) continue;
      const n = Number(v.value);
      const decimals = v.value.split('.')[1]?.length ?? 0;
      const ok =
        (rule.gt === undefined || n > rule.gt) &&
        (rule.gte === undefined || n >= rule.gte) &&
        (rule.lt === undefined || n < rule.lt) &&
        (rule.int !== true || Number.isInteger(n)) &&
        (rule.dp === undefined || decimals <= rule.dp);
      if (!ok) ctx.addIssue({ code: 'custom', path: [key, 'value'], message: rule.message });
    }
  })
  .default({} as never);
export type OfferEstimates = z.infer<typeof offerEstimatesSchema>;
export type OfferEstimateKey = Exclude<keyof OfferEstimates, 'program'>;

export const offerHotelSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(80),
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    city: z.string().trim().max(80).nullable().default(null),
    postalCode: z.string().trim().max(12).nullable().default(null),
    /** Identical hotels: each has its own logistics (never one shipment to the sum). */
    count: z.int().min(1).max(100),
    rooms: z.int().min(1).max(5000),
    occupancyPercent: ranged({ gt: 0, lte: 100 }, 'Obsazenost: více než 0 a nejvýše 100 %.'),
    guestsPerOccupiedRoom: ranged({ gt: 0, lte: 10 }, 'Hostů na pokoj: více než 0, nejvýše 10.'),
    operatingDays: z.int().min(1).max(366),
    siteCode: z
      .string()
      .regex(/^[A-Z0-9-]{2,40}$/)
      .nullable()
      .default(null),
    deliveriesPerMonth: z.int().min(1).max(31),
    returnsPerMonth: z.int().min(1).max(31),
    /** Shown only, never used as AYVO consumption (unit and split unknown). */
    historicalUnitsPerYear: z.int().min(0).max(100_000_000).nullable().default(null),
    /**
     * Orientační transport per hotel and month (CZK) when no route prices it: each direction apart,
     * or ONE written price for the whole trip (then counted once, never with the directions).
     */
    transportOutboundEstimate: est,
    transportReturnEstimate: est,
    transportJointEstimate: est,
  })
  .refine(
    (h) =>
      !h.transportJointEstimate || (!h.transportOutboundEstimate && !h.transportReturnEstimate),
    {
      message: 'A whole-trip price is counted once: not together with the directions',
      path: ['transportJointEstimate'],
    },
  );
export type OfferHotel = z.infer<typeof offerHotelSchema>;

/** Labour activities with a time norm (minutes per bottle exchange), method B. */
export const OFFER_LABOUR_ACTIVITIES = [
  'RECEIVING',
  'SORTING',
  'WASHING',
  'FILLING',
  'ASSEMBLY',
  'LABELLING',
  'PACKING',
  'DISPATCH',
] as const;
export type OfferLabourActivity = (typeof OFFER_LABOUR_ACTIVITIES)[number];
export const OFFER_LABOUR_ACTIVITY_LABELS: Record<OfferLabourActivity, string> = {
  RECEIVING: 'Příjem vratek',
  SORTING: 'Třídění a kontrola',
  WASHING: 'Obsluha mytí',
  FILLING: 'Plnění',
  ASSEMBLY: 'Kompletace',
  LABELLING: 'Etiketování',
  PACKING: 'Balení',
  DISPATCH: 'Expedice',
};

/** The contract's decimal format (the same as `decimal`): checked before any exact arithmetic. */
const DECIMAL_FORMAT = /^\d{1,13}(\.\d{1,6})?$/;
export const isOfferDecimal = (v: unknown): v is string =>
  typeof v === 'string' && DECIMAL_FORMAT.test(v);

/**
 * Exact sum of non-negative decimal strings (no float), as a scaled integer and its scale; null
 * when any value is not in the contract's format (never an exception — e.g. '20a' or '20,0').
 */
export function exactDecimalSum(
  values: readonly unknown[],
): { units: bigint; scale: number } | null {
  if (!values.every(isOfferDecimal)) return null;
  const scale = Math.max(0, ...values.map((v) => (v.split('.')[1] ?? '').length));
  const units = values.reduce((t, v) => {
    const [i, f = ''] = v.split('.');
    return t + BigInt(`${i}${f.padEnd(scale, '0')}`);
  }, 0n);
  return { units, scale };
}
/**
 * True when the decimal strings add up to exactly `target` (an integer); null when a value is not
 * a valid decimal (its own format error is reported by the field, not by the sum).
 */
export const decimalsSumTo = (values: readonly unknown[], target: number): boolean | null => {
  const sum = exactDecimalSum(values);
  return sum ? sum.units === BigInt(target) * 10n ** BigInt(sum.scale) : null;
};

/**
 * How labour is costed — one method, never both for the same work: NORMATIVE (a summary rate per
 * exchange) or CAPACITY (time norms × the hourly cost of who does the work: the owner — cash 0,
 * economic = the cost of replacing them by an employee —, employees, externals).
 */
export const offerLabourSchema = z
  .strictObject({
    method: z.enum(['NORMATIVE', 'CAPACITY']).default('NORMATIVE'),
    minutesPerExchange: z
      .strictObject(
        Object.fromEntries(OFFER_LABOUR_ACTIVITIES.map((a) => [a, est])) as Record<
          OfferLabourActivity,
          typeof est
        >,
      )
      .prefault({}),
    employeeHourlyCzk: est,
    externalHourlyCzk: est,
    ownerReplacementHourlyCzk: est,
    ownerSharePercent: est,
    employeeSharePercent: est,
    externalSharePercent: est,
    hoursPerFte: est,
    availableFte: est,
    /** Administration and management per month (company-wide, apart from the central overhead). */
    adminMonthCzk: est,
    managementMonthCzk: est,
  })
  .refine(
    (l) =>
      l.method !== 'CAPACITY' ||
      !l.ownerSharePercent ||
      !l.employeeSharePercent ||
      !l.externalSharePercent ||
      // Zod runs this even after a failed field format: a malformed share is left to its own
      // format error (null → not judged here), never thrown.
      decimalsSumTo(
        [l.ownerSharePercent.value, l.employeeSharePercent.value, l.externalSharePercent.value],
        100,
      ) !== false,
    {
      message: 'Podíly majitele, zaměstnanců a externistů musí dát dohromady 100 %.',
      path: ['ownerSharePercent'],
    },
  )
  .prefault({});

/** Working capital inputs (partial cash flow; no payment schedule yet). */
export const offerWorkingCapitalSchema = z
  .strictObject({
    supplierPaymentDays: est,
    customerPaymentDays: est,
    stockDays: est,
    operatingReserveCzk: est,
  })
  .prefault({});

export const offerQuoteRequestSchema = z.strictObject({
  currency: z.enum(OFFER_QUOTE_CURRENCIES),
  scenario: z.enum(OFFER_SCENARIOS).default('PLAN'),
  stress: z.boolean().default(false),
  pricing: z.strictObject({
    /** TARGET: the recommended price; MANUAL: the economics of a typed price. */
    mode: z.enum(['TARGET', 'MANUAL']),
    /** ECONOMIC: margin after all included costs; CONTRIBUTION: after direct costs. */
    method: z.enum(['ECONOMIC', 'CONTRIBUTION']).default('ECONOMIC'),
    manualPricePerRoomMonth: offerPrice.nullable().default(null),
    /** Further prices to compare side by side (offer currency). */
    comparePrices: z.array(offerPrice).max(6).default([]),
  }),
  hotels: z.array(offerHotelSchema).min(1).max(20),
  /**
   * A programme of Finance → Nastavení → Ekonomika (ADR 0052 rev. 3), used when the request has
   * no simulation programme of its own (`estimates.program` wins, for this preview only).
   */
  programCode: offerProgramCodeSchema.nullable().default(null),
  estimates: offerEstimatesSchema,
  labour: offerLabourSchema,
  workingCapital: offerWorkingCapitalSchema,
  /** Months of the stock simulation (from zero). */
  simulationMonths: z.int().min(1).max(36).default(12),
});
export type OfferQuoteRequest = z.infer<typeof offerQuoteRequestSchema>;
export type OfferQuoteInput = z.input<typeof offerQuoteRequestSchema>;

/** Where a value used by the calculation came from. */
export const offerParamSchema = z.object({
  key: z.string(),
  label: z.string(),
  value: z.string().nullable(),
  unit: z.string(),
  origin: z.enum(['SIMULATION', 'SYSTEM', 'MISSING']),
  status: z.enum(['CONFIRMED', 'ESTIMATED', 'MEASURED', 'MISSING']),
  source: z.string(),
  /** A settings page for it, or null (no setting yet — ADR 0052). */
  settingsHref: z.string().nullable(),
});
export type OfferParam = z.infer<typeof offerParamSchema>;

export const offerCostLineSchema = z.object({
  key: z.string(),
  /** VARIABLE (per exchange / room), TRANSPORT, HOTEL_FIXED, EQUIPMENT, CENTRAL, RESERVE, COMMISSION. */
  group: z.enum([
    'VARIABLE',
    'TRANSPORT',
    'HOTEL_FIXED',
    'EQUIPMENT',
    'CENTRAL',
    'RESERVE',
    'COMMISSION',
  ]),
  label: z.string(),
  /** The calculation: quantity × rate and the sources. */
  source: z.string(),
  quantity: z.string().nullable(),
  unit: z.string().nullable(),
  /** CZK per month; null = not available. */
  amount: z.string().nullable(),
  estimated: z.boolean(),
});
export type OfferCostLine = z.infer<typeof offerCostLineSchema>;

const economics = z.object({
  pricePerRoomMonth: decimal,
  pricePerRoomDay: decimal,
  revenueMonth: decimal,
  revenueYear: decimal,
  revenueMonthCzk: decimal,
  commissionMonthCzk: decimal,
  reserveMonthCzk: decimal,
  contributionMonthCzk: signed,
  contributionPercent: signed,
  resultAfterOverheadMonthCzk: signed,
  economicMarginPercent: signed,
  resultYearCzk: signed,
});
export type OfferEconomics = z.infer<typeof economics>;

export const offerHotelResultSchema = z.object({
  name: z.string(),
  count: z.int(),
  rooms: z.int(),
  guestNightsYear: decimal,
  /** Null while the programme, norms or bottle parameters are missing (never a false 0). */
  usedLitresYear: decimal.nullable(),
  exchangesMonth: decimal.nullable(),
  purchasedLitresMonth: decimal.nullable(),
  /** The serving site used for this hotel's transport, or null (none, or a choice is needed). */
  siteCode: z.string().nullable(),
  cratesPerDelivery: z.int().nullable(),
  historicalUnitsPerYear: z.int().nullable(),
  lines: z.array(offerCostLineSchema),
  /** Per one hotel of this row, per month (CZK); null while incomplete. */
  directMonthCzk: decimal.nullable(),
  /** At the group price, per one hotel: contribution and the result after allocated overhead. */
  atGroupPrice: z
    .object({ contributionMonthCzk: signed, resultMonthCzk: signed, loss: z.boolean() })
    .nullable(),
  investmentCzk: decimal.nullable(),
});

export const offerQuoteSchema = z.object({
  asOf: z.iso.datetime({ offset: true }),
  methodology: z.string(),
  currency: z.enum(OFFER_QUOTE_CURRENCIES),
  scenario: z.enum(OFFER_SCENARIOS),
  stress: z.boolean(),
  pricingMethod: z.enum(['ECONOMIC', 'CONTRIBUTION']),
  /** INCOMPLETE: something missing (no price); INDICATIVE: estimates used; VERIFIED: none. */
  trust: z.enum(['INCOMPLETE', 'INDICATIVE', 'VERIFIED']),
  roomsTotal: z.int(),
  params: z.array(offerParamSchema),
  hotels: z.array(offerHotelResultSchema),
  central: z.array(offerCostLineSchema),
  totals: z.object({
    directMonthCzk: decimal.nullable(),
    centralMonthCzk: decimal.nullable(),
    costsExclCommissionMonthCzk: decimal.nullable(),
    costPerRoomMonthCzk: decimal.nullable(),
    investmentCzk: decimal.nullable(),
    usedLitresYear: decimal.nullable(),
    exchangesMonth: decimal.nullable(),
    purchasedLitresMonth: decimal.nullable(),
    /**
     * Revenue at the PRIMARY price only (the manual price, or the recommended one when it exists),
     * known without the costs; never a comparison price. Null = no primary price.
     */
    revenueMonth: decimal.nullable(),
    revenueYear: decimal.nullable(),
  }),
  recommendedPricePerRoomMonth: decimal.nullable(),
  breakEvenPricePerRoomMonth: decimal.nullable(),
  /** The price evaluated (manual, or the recommended one). */
  economics: economics.nullable(),
  paybackMonths: decimal.nullable(),
  /** Prices × scenarios: the economic margin and monthly result (CZK) of each. */
  comparison: z.array(
    z.object({
      pricePerRoomMonth: decimal,
      scenario: z.enum(OFFER_SCENARIOS),
      resultMonthCzk: signed.nullable(),
      economicMarginPercent: signed.nullable(),
    }),
  ),
  /** The labour budget and capacity (method A or B, never both). */
  labour: z.object({
    method: z.enum(['NORMATIVE', 'CAPACITY']),
    hoursMonth: decimal.nullable(),
    fte: decimal.nullable(),
    utilisationPercent: decimal.nullable(),
    productionEmployeeCzk: decimal.nullable(),
    externalCzk: decimal.nullable(),
    ownerEconomicCzk: decimal.nullable(),
    ownerCashCzk: decimal.nullable(),
    adminCzk: decimal.nullable(),
    managementCzk: decimal.nullable(),
    totalEconomicCzk: decimal.nullable(),
    totalCashCzk: decimal.nullable(),
    costPerBottleCzk: decimal.nullable(),
  }),
  /**
   * Monthly operating cash: the economic result + the equipment allocation + the owner's unpaid
   * work (after the commercial reserve) — the same basis as the payback (null while incomplete).
   */
  operatingCashMonthCzk: signed.nullable(),
  /** Costs actually paid each month: excl. commission, equipment allocation and owner's work. */
  paidCostsMonthCzk: decimal.nullable(),
  /** Partial working capital and the cash before the customer's first payment (partial). */
  workingCapital: z.object({
    receivablesCzk: decimal.nullable(),
    payablesCzk: decimal.nullable(),
    stockCzk: decimal.nullable(),
    operatingReserveCzk: decimal.nullable(),
    costsInCustomerTermCzk: decimal.nullable(),
    supplierCreditCzk: decimal.nullable(),
    stockPaidBeforeFirstPaymentCzk: decimal.nullable(),
    /** A partial estimate under the named assumptions — never the maximum. */
    cashBeforeFirstPaymentCzk: decimal.nullable(),
    assumptions: z.array(z.string()),
    partial: z.literal(true),
  }),
  /** Month by month from zero: whole crates delivered, consumption, stock, returns, washed. */
  simulation: z.array(
    z.object({
      month: z.int(),
      deliveredBottles: z.int(),
      consumedBottles: decimal,
      stockEndBottles: decimal,
      returnedBottles: decimal,
      washedBottles: decimal,
    }),
  ),
  warnings: z.array(z.string()),
  /** System rates seen but not used, and why (e.g. no proven link, content not documented). */
  notes: z.array(z.string()),
});
export type OfferQuote = z.infer<typeof offerQuoteSchema>;
export type OfferHotelResult = z.infer<typeof offerHotelResultSchema>;
