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
  /** The cosmetics price: `amount` in `currency` per `perLitres` litres; null = missing. */
  price: z
    .strictObject({
      amount: decimal,
      currency: z.enum(OFFER_QUOTE_CURRENCIES),
      perLitres: decimal,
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
  normsMl: z.strictObject({ LOW: decimal, MID: decimal, PLAN: decimal, HIGH: decimal }),
  normsSource: z.string().trim().min(1).max(200),
  normsStatus: z.enum(OFFER_VALUE_STATES),
});

/** Simulation-only estimates (never stored, never a system rate). Each null = not given. */
export const offerEstimatesSchema = z
  .strictObject({
    program: z
      .strictObject({
        code: z.string().regex(/^[A-Z0-9-]{1,30}$/),
        label: z.string().trim().min(1).max(80),
        recipes: z.array(offerRecipeSchema).min(1).max(20),
        products: z.array(offerProgramProductSchema).min(1).max(20),
      })
      .refine(
        (p) => new Set(p.recipes.map((r) => r.ref)).size === p.recipes.length,
        'Each recipe once',
      )
      .refine(
        (p) => p.products.every((x) => p.recipes.some((r) => r.ref === x.recipeRef)),
        'Every product names a listed recipe',
      )
      .refine(
        (p) => new Set(p.products.map((x) => x.key)).size === p.products.length,
        'Each position once',
      )
      .nullable()
      .default(null),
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
    occupancyPercent: decimal,
    guestsPerOccupiedRoom: decimal,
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

export const offerQuoteRequestSchema = z.strictObject({
  currency: z.enum(OFFER_QUOTE_CURRENCIES),
  scenario: z.enum(OFFER_SCENARIOS).default('PLAN'),
  stress: z.boolean().default(false),
  pricing: z.strictObject({
    /** TARGET: the recommended price; MANUAL: the economics of a typed price. */
    mode: z.enum(['TARGET', 'MANUAL']),
    /** ECONOMIC: margin after all included costs; CONTRIBUTION: after direct costs. */
    method: z.enum(['ECONOMIC', 'CONTRIBUTION']).default('ECONOMIC'),
    manualPricePerRoomMonth: decimal.nullable().default(null),
    /** Further prices to compare side by side (offer currency). */
    comparePrices: z.array(decimal).max(6).default([]),
  }),
  hotels: z.array(offerHotelSchema).min(1).max(20),
  estimates: offerEstimatesSchema,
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
  usedLitresYear: decimal,
  exchangesMonth: decimal,
  purchasedLitresMonth: decimal,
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
    usedLitresYear: decimal,
    exchangesMonth: decimal,
    purchasedLitresMonth: decimal,
    /** Revenue at the evaluated price (offer currency), known without the costs. */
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
  warnings: z.array(z.string()),
});
export type OfferQuote = z.infer<typeof offerQuoteSchema>;
export type OfferHotelResult = z.infer<typeof offerHotelResultSchema>;
