import { z } from 'zod';

/**
 * Finance → Kalkulace nabídky (owner 2026-12-19): a standalone internal offer calculation — no
 * prospect, hotel, contract or invoice; read only, nothing stored, never shown to a client.
 * Finance computes what it can from what it owns (cost rates, transport routes and rates) and the
 * core's catalogue contract; every amount names its source. An input Finance does not have yet
 * (a service norm, the target margin, the commission rate for offers, an exchange rate, the crate
 * capacity, an empty crate's weight) is listed as MISSING with where it would be set — never a
 * default. The recommended price exists only when everything it rests on is known.
 */
const decimal = z.string().regex(/^\d+(\.\d+)?$/);
const productCode = z.string().min(1).max(80);

export const OFFER_QUOTE_CURRENCIES = ['CZK', 'EUR', 'SEK'] as const;

export const offerQuoteRequestSchema = z.strictObject({
  rooms: z.int().min(1).max(100000),
  /** The service programme (its norm per room); null = not chosen (no norms exist yet). */
  programCode: z.string().min(1).max(40).nullable(),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  currency: z.enum(OFFER_QUOTE_CURRENCIES),
  /** One shared monthly frequency for delivery and return (the same visits). */
  visitsPerMonth: z.int().min(1).max(31),
  /** The serving site; null = filled in when the country's national routes name exactly one. */
  siteCode: z
    .string()
    .regex(/^[A-Z0-9-]{2,40}$/)
    .nullable(),
  /**
   * Advanced: a documented estimate of known yearly volumes; it replaces the norm for the same
   * product. Each product once.
   */
  volumeEstimates: z
    .array(
      z.strictObject({
        productCode,
        unitsPerYear: z.int().min(1).max(10_000_000),
        note: z.string().trim().min(1).max(300),
      }),
    )
    .max(50)
    .default([])
    .refine((v) => new Set(v.map((e) => e.productCode)).size === v.length, 'Each product once'),
});
export type OfferQuoteRequest = z.infer<typeof offerQuoteRequestSchema>;
export type OfferQuoteInput = z.input<typeof offerQuoteRequestSchema>;

/** An input the calculation needs and Finance does not have (where it would be set). */
export const OFFER_QUOTE_MISSING = [
  'SERVICE_NORM',
  'TARGET_MARGIN',
  'COMMISSION_RATE',
  'FX_RATE',
  'CRATE_CAPACITY',
  'COMPONENT_BOM',
  'EMPTY_CRATE_WEIGHT',
  'RETURN_PROFILE',
  'NO_NATIONAL_ROUTE',
  'SITE_AMBIGUOUS',
] as const;
export type OfferQuoteMissingKey = (typeof OFFER_QUOTE_MISSING)[number];

export const offerQuoteMissingSchema = z.object({
  key: z.enum(OFFER_QUOTE_MISSING),
  detail: z.string(),
  /** The settings page where it is (or would be) entered; null = no such page yet (ADR). */
  settingsHref: z.string().nullable(),
});

/** One serving site's national routes (whole country, no postal range) for both directions. */
export const offerQuoteTransportOptionSchema = z.object({
  siteCode: z.string(),
  directions: z.array(
    z.object({
      direction: z.enum(['OUTBOUND', 'RETURN']),
      /** OK: one national route; REGIONAL_ONLY: only postal-range routes (a precise zone needed). */
      status: z.enum(['OK', 'NO_ROUTE', 'REGIONAL_ONLY']),
      routeCode: z.string().nullable(),
      rateCode: z.string().nullable(),
      carrier: z.string().nullable(),
      service: z.string().nullable(),
      model: z.string().nullable(),
      test: z.boolean(),
    }),
  ),
});

export const offerQuoteLineSchema = z.object({
  key: z.string(),
  group: z.enum(['UNIT_COST', 'TRANSPORT', 'COMMISSION']),
  label: z.string(),
  /** Where the figure comes from: a rate code and version day, a route, the formula. */
  source: z.string(),
  /** Per month in CZK; null = not available (see status). */
  amount: decimal.nullable(),
  status: z.enum(['OK', 'MISSING', 'TEST_RATE', 'MISSING_RATE', 'MISSING_WEIGHT', 'NO_BAND']),
});

export const offerQuoteSchema = z.object({
  asOf: z.iso.datetime({ offset: true }),
  currency: z.enum(OFFER_QUOTE_CURRENCIES),
  rooms: z.int(),
  visitsPerMonth: z.int(),
  /** The site used (chosen, or the only one the country's routes name), or null. */
  siteCode: z.string().nullable(),
  options: z.array(offerQuoteTransportOptionSchema),
  /**
   * Per product and month: what the hotel consumes (a documented norm or yearly estimate) and what
   * is shipped in whole full crates (crates × capacity) — two different quantities; fill, filling
   * and components are priced on the shipped units. Null = not known (no crate capacity yet).
   */
  quantities: z.array(
    z.object({
      productCode: z.string(),
      consumedPerMonth: decimal,
      cratesPerMonth: z.int().nullable(),
      shippedPerMonth: decimal.nullable(),
      source: z.string(),
    }),
  ),
  /** The plan per visit (whole crates; each visit quoted on its own); empty while not plannable. */
  visits: z.array(
    z.object({
      visit: z.int(),
      crates: z.int(),
      outbound: decimal.nullable(),
      ret: decimal.nullable(),
    }),
  ),
  /** C: the complete monthly direct cost in CZK (transport included, before commission), or null. */
  directCostMonthCzk: decimal.nullable(),
  lines: z.array(offerQuoteLineSchema),
  missing: z.array(offerQuoteMissingSchema),
  /** The recommended price — only when every input is known, else null (never a partial price). */
  price: z
    .object({
      /** The minimum price per room and month, rounded UP to 2 decimals (offer currency). */
      perRoomMonth: decimal,
      /** perRoomMonth × rooms (offer currency). */
      revenueMonth: decimal,
      /** The CZK value of that same final amount. */
      revenueMonthCzk: decimal,
      commissionMonthCzk: decimal,
      contributionMonthCzk: z.string().regex(/^-?\d+(\.\d+)?$/),
      /** The contribution margin the final price reaches (% of revenue, rounded down). */
      achievedMarginPercent: z.string().regex(/^-?\d+(\.\d+)?$/),
    })
    .nullable(),
  complete: z.boolean(),
});
export type OfferQuote = z.infer<typeof offerQuoteSchema>;
export type OfferQuoteLine = z.infer<typeof offerQuoteLineSchema>;
export type OfferQuoteMissing = z.infer<typeof offerQuoteMissingSchema>;
export type OfferQuoteTransportOption = z.infer<typeof offerQuoteTransportOptionSchema>;
