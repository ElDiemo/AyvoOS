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
});
export type FinanceOperatingQuantities = z.infer<typeof financeOperatingQuantitiesSchema>;
