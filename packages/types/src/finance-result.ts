import { z } from 'zod';
import { isoDateSchema } from './procurement.js';

/**
 * Finance → Výsledek AYVO (ADR 0050 §5, first reading cut): one month, computed on read from
 * Finance's own invoices and cost rates and the core's measured operating quantities. Every amount
 * says where it comes from; a missing rate or quantity marks the line (and the result) incomplete —
 * never 0. No plan yet (later from an approved acquisition), no transport rates yet, no FX.
 */
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/);

export const financeResultQuerySchema = z.object({
  month,
  /**
   * Reproduce the answer as known at this moment (e.g. a past closing): only rates recorded by
   * then. Default: now. Quantities and invoices are the recorded ones of the month.
   */
  asOf: z.iso.datetime({ offset: true }).optional(),
});
export type FinanceResultQuery = z.infer<typeof financeResultQuerySchema>;

/**
 * - INVOICED: actually invoiced revenue (Finance invoices of the month; on DEV only TEST invoices);
 * - CALCULATED: a rate × a quantity measured by the core;
 * - CONFIRMED: a cost confirmed by hand (not in this cut);
 * - PLANNED: from a plan (not in this cut).
 */
export const FINANCE_RESULT_ORIGINS = ['INVOICED', 'CALCULATED', 'CONFIRMED', 'PLANNED'] as const;

export const financeResultLineSchema = z.object({
  /** TEST_REVENUE: TEST invoices — shown apart, never part of the result (review of #246). */
  group: z.enum(['REVENUE', 'TEST_REVENUE', 'DIRECT', 'OVERHEAD']),
  origin: z.enum(FINANCE_RESULT_ORIGINS),
  /** What the line is: a product's fill, a component, a processing step, an overhead item … */
  kind: z.enum(['INVOICES', 'FILL', 'COMPONENT', 'PROCESSING', 'OVERHEAD_ITEM', 'TRANSPORT']),
  key: z.string(),
  label: z.string(),
  /** The measured quantity and its unit (null for invoices and overhead). */
  quantity: decimal.nullable(),
  unit: z.string().nullable(),
  /** CZK; null = not available (a rate missing for some day, no transport rate yet …), never 0. */
  amount: decimal.nullable(),
  status: z.enum(['OK', 'MISSING_RATE', 'NOT_AVAILABLE']),
});
export type FinanceResultLine = z.infer<typeof financeResultLineSchema>;

/**
 * How one transport movement was priced (ADR 0051): the route chosen (a hotel exception or the
 * zone default), the rate and its source, or why it stays unpriced — NO_ROUTE (no route in force),
 * AMBIGUOUS (several zone routes fit), RATE_ELSEWHERE (the exception's rate does not serve the
 * movement's site, country or postal code), the quote's own MISSING_RATE / MISSING_WEIGHT /
 * NO_BAND, TEST_RATE (only a TEST price — an estimate apart) or UNCONFIRMED_RETURN (a scanned
 * return, no documented transport — an estimate apart). Never a price of 0.
 */
export const financeTransportDetailSchema = z.object({
  direction: z.enum(['OUTBOUND', 'RETURN']),
  day: isoDateSchema,
  ref: z.string(),
  hotelCode: z.string(),
  siteCode: z.string(),
  zone: z.string(),
  crates: z.int(),
  routeSource: z.enum(['HOTEL', 'ZONE']).nullable(),
  routeCode: z.string().nullable(),
  rateCode: z.string().nullable(),
  test: z.boolean(),
  status: z.enum([
    'OK',
    'NO_ROUTE',
    'AMBIGUOUS',
    'RATE_ELSEWHERE',
    'MISSING_RATE',
    'MISSING_WEIGHT',
    'NO_BAND',
    'TEST_RATE',
    'UNCONFIRMED_RETURN',
  ]),
  /** Counted in the economics: only a handed-over OUTBOUND movement priced by a non-TEST rate. */
  amount: decimal.nullable(),
  /**
   * An explicit estimate never counted (no line, total or completeness): the price by a TEST rate
   * (TEST_RATE), or a return without proof of a paid transport (UNCONFIRMED_RETURN).
   */
  estimate: decimal.nullable(),
});
export type FinanceTransportDetail = z.infer<typeof financeTransportDetailSchema>;

export const financeResultSchema = z.object({
  month,
  asOf: z.iso.datetime({ offset: true }),
  /** True only when every line has an amount (no missing rate, nothing not available). */
  complete: z.boolean(),
  /** The month has TEST invoices: shown apart (TEST_REVENUE), never in revenue or the result. */
  hasTestInvoices: z.boolean(),
  lines: z.array(financeResultLineSchema),
  /** Invoiced in another currency than CZK: shown apart, never converted (no FX). */
  otherCurrencies: z.array(z.object({ currency: z.string(), amount: decimal })),
  /** How each transport movement was priced (ADR 0051); empty while not available. */
  transport: z.array(financeTransportDetailSchema).default([]),
  totals: z.object({
    /** Invoiced revenue in CZK without VAT, TEST invoices excluded. */
    revenue: decimal,
    /** TEST invoices in CZK — apart, never added to revenue or any margin. */
    testRevenue: decimal,
    /**
     * Direct costs: the full sum when every direct line has an amount, else null. The sum of the
     * lines that do have one is `directAvailable` — a partial figure, labelled as such.
     */
    direct: decimal.nullable(),
    directAvailable: decimal,
    /** Revenue − direct; null while direct costs are incomplete (never a partial margin). */
    contribution: decimal.nullable(),
    overhead: decimal,
    /** Contribution − overhead; null while anything is missing. */
    operatingResult: decimal.nullable(),
    /** In % of revenue (2 decimals); null while incomplete or without revenue. */
    operatingPercent: decimal.nullable(),
  }),
});
export type FinanceResult = z.infer<typeof financeResultSchema>;

// --- core → Finance: measured operating quantities of a month (POST …/finance/operations/quantities)

export const financeOperatingQuantitiesRequestSchema = z.strictObject({
  month,
  /** Only what the core had recorded by this moment (ledger and events `recorded_at`). */
  asOf: z.iso.datetime({ offset: true }),
});

/**
 * One transport consignment the core recorded (ADR 0051), never a price:
 * - OUTBOUND: a shipment (not cancelled) whose order was handed to the carrier in the month
 *   (the order's first HANDED_TO_CARRIER event, by its recording moment ≤ asOf); crates = its parcels;
 * - RETURN: the crates of one return receipt scanned in the month that complete a delivered order's
 *   allocation (the crate cycle → its order); crates = those lines.
 * The hotel, the serving site and the delivery zone are the ORDER's own record (the address snapshot
 * of the order) — a hotel that moves later never changes an earlier movement.
 */
export const financeTransportMovementSchema = z.object({
  direction: z.enum(['OUTBOUND', 'RETURN']),
  day: isoDateSchema,
  /** The shipment code (OUTBOUND) or the return receipt code (RETURN). */
  ref: z.string(),
  hotelId: z.uuid(),
  hotelCode: z.string(),
  /** OUTBOUND: the shipment's site; RETURN: the site that received the return. */
  siteCode: z.string(),
  countryCode: z.string(),
  postalCode: z.string(),
  crates: z.int().min(1),
});
export type FinanceTransportMovement = z.infer<typeof financeTransportMovementSchema>;

/**
 * Returned containers the core cannot tie to a delivered order: a box without a crate QR
 * (CONTAINER) or a crate line without an allocation. Counted, never priced (no zone of that time).
 */
export const financeUnattributedReturnSchema = z.object({
  day: isoDateSchema,
  ref: z.string(),
  siteCode: z.string(),
  hotelId: z.uuid().nullable(),
  kind: z.enum(['CONTAINER', 'CRATE_WITHOUT_ORDER']),
  count: z.int().min(1),
});

/**
 * What the core measured in a month (Europe/Prague days), from its ledger and events — quantities
 * only, never a price: fill litres per product (FILL entries in a volume unit), component pieces
 * per item (LABEL_APPLICATION and FILL entries in a COUNT unit), processing steps (FILLED, washed
 * = REUSE_READY, labelled = LABEL_APPLIED).
 */
export const financeOperatingQuantitiesSchema = z.object({
  month,
  fill: z.array(
    z.object({
      day: isoDateSchema,
      productCode: z.string(),
      productName: z.string(),
      litres: decimal,
    }),
  ),
  components: z.array(
    z.object({
      day: isoDateSchema,
      itemCode: z.string(),
      itemName: z.string(),
      unit: z.string(),
      quantity: decimal,
    }),
  ),
  processing: z.array(
    z.object({
      day: isoDateSchema,
      step: z.enum(['FILLING', 'WASHING', 'LABELLING']),
      count: z.int().min(0),
    }),
  ),
  /**
   * Transport movements (ADR 0051). Optional on purpose: a core without it is "not available" for
   * Finance — never read as "no transport".
   */
  transport: z
    .object({
      movements: z.array(financeTransportMovementSchema),
      unattributedReturns: z.array(financeUnattributedReturnSchema),
    })
    .optional(),
});
export type FinanceOperatingQuantities = z.infer<typeof financeOperatingQuantitiesSchema>;
