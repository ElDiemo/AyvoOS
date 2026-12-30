import { z } from 'zod';

/**
 * Obchod → Akvizice: interní kalkulace (first cut, PROPOSAL-SALES-CALC-TO-CONTRACT §4a; read only,
 * nothing stored). Finance computes it from what it owns — the default price list per currency and
 * the approved transport routes (ADR 0051) — plus inputs the user enters, each with its origin.
 * An unknown value is MISSING (never 0); amounts are exact decimal strings; no currency conversion.
 */
const amount = z.string().regex(/^\d{1,13}(\.\d{1,4})?$/, 'a decimal ≥ 0, at most 4 decimals');
const percent = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'a percentage, at most 2 decimals')
  .refine((v) => Number(v) <= 100, 'at most 100 %');

export const acquisitionPreviewRequestSchema = z.strictObject({
  /** The month priced: the price list and rate versions in force on its 1st. */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  rooms: z.int().min(1).max(100000).nullable(),
  /** A price per room and month typed by the user; null = Finance's default price list. */
  manualPricePerRoomMonth: amount.nullable(),
  /** Direct costs per month in CZK — a manual estimate in this cut (null = missing). */
  directCostMonth: amount.nullable(),
  transport: z.strictObject({
    siteCode: z
      .string()
      .regex(/^[A-Z0-9-]{2,40}$/)
      .nullable(),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable(),
    postalCode: z.string().trim().max(12).nullable(),
    /** Manual estimates of crates per month delivered and collected back. */
    cratesPerMonth: z.int().min(0).max(100000).nullable(),
    returnCratesPerMonth: z.int().min(0).max(100000).nullable(),
    /**
     * Optional estimate of the carrier's visits per month — the shipments of Dodání, needed only
     * by a rate with a PER_SHIPMENT surcharge. null = not estimated.
     */
    visitsPerMonth: z.int().min(0).max(100000).nullable().default(null),
    /** How returns travel and are billed (see ACQUISITION_RETURN_MODES). */
    returnMode: z
      .enum(['WITH_DELIVERY', 'WITH_DELIVERY_JOINT_PRICE', 'SEPARATE'])
      .default('WITH_DELIVERY'),
    /** SEPARATE only: the return's own visits per month (null = not estimated). */
    returnVisitsPerMonth: z.int().min(0).max(100000).nullable().default(null),
  }),
  /** The commission rate (% of revenue): from the owner's terms, or typed by the user. */
  commission: z.strictObject({
    percent: percent.nullable(),
    origin: z.enum(['TERMS', 'MANUAL']).nullable(),
  }),
});
export type AcquisitionPreviewRequest = z.infer<typeof acquisitionPreviewRequestSchema>;
export type AcquisitionPreviewInput = z.input<typeof acquisitionPreviewRequestSchema>;

/**
 * Returns and the carrier (owner 2026-12-14: in ~99 % of cases the same visit delivers and takes
 * the returns back):
 * - WITH_DELIVERY (default): the return goes with Dodání — the same number of visits — and the
 *   carrier bills both directions APART (each by its own route and rate). Only the count is
 *   shared; a shared physical visit says nothing about the price.
 * - WITH_DELIVERY_JOINT_PRICE: one price for the whole trip, or not known whether the return is
 *   included: not modelled yet (a real price list and a decision first) — the return stays
 *   unpriced, never the trip price entered twice and never a complete result from two rates.
 * - SEPARATE: the return has its own visits (`returnVisitsPerMonth`).
 */
export const ACQUISITION_RETURN_MODES = [
  'WITH_DELIVERY',
  'WITH_DELIVERY_JOINT_PRICE',
  'SEPARATE',
] as const;

/** The shipments per month of each direction from the visits and the return mode. */
export function shipmentsByDirection(t: {
  visitsPerMonth: number | null;
  returnMode: (typeof ACQUISITION_RETURN_MODES)[number];
  returnVisitsPerMonth: number | null;
}): { OUTBOUND: number | null; RETURN: number | null } {
  return {
    OUTBOUND: t.visitsPerMonth,
    RETURN: t.returnMode === 'SEPARATE' ? t.returnVisitsPerMonth : t.visitsPerMonth,
  };
}

/** Why an estimated shipment count does not fit the crates of the same direction. */
export type ShipmentsMisfit = 'NONE_FOR_CRATES' | 'MORE_THAN_CRATES';

/**
 * The one rule for both directions, applied where a count prices something (a PER_SHIPMENT
 * surcharge): with crates > 0 the month has 1 … crates shipments (a crate is never split). With
 * 0 crates the direction's transport is 0 whatever the count (a shared visit count may well be
 * positive). An unknown count or unknown crates is not a misfit — it is missing where needed.
 */
export function shipmentsFit(
  crates: number | null,
  shipments: number | null,
): ShipmentsMisfit | null {
  if (shipments === null || crates === null || crates === 0) return null;
  if (shipments === 0) return 'NONE_FOR_CRATES';
  return shipments > crates ? 'MORE_THAN_CRATES' : null;
}

export const ACQUISITION_ORIGINS = [
  'DEFAULT_PRICE_LIST',
  'MANUAL',
  'MANUAL_ESTIMATE',
  'ROUTE_RATE',
  'COMMISSION_TERMS',
  'MISSING',
] as const;

export const acquisitionLineSchema = z.object({
  key: z.enum(['REVENUE', 'DIRECT', 'TRANSPORT_OUT', 'TRANSPORT_RETURN', 'COMMISSION']),
  origin: z.enum(ACQUISITION_ORIGINS),
  /** Where the figure comes from (a price list revision, a route and rate, a rate %). */
  detail: z.string().nullable(),
  currency: z.string(),
  /** Counted; null = not known (see status). */
  amount: z.string().nullable(),
  /** A price shown apart, never counted: a TEST rate. */
  estimate: z.string().nullable(),
  /**
   * The amount (or estimate) rests on an estimated shipment count with the split of crates among
   * the shipments unknown: a monthly estimate, never an invoiced amount.
   */
  monthlyEstimate: z.boolean().default(false),
  status: z.enum([
    'OK',
    'MISSING',
    'NO_ROUTE',
    'AMBIGUOUS',
    'MISSING_RATE',
    'MISSING_WEIGHT',
    'NO_BAND',
    'TEST_RATE',
    /** The rate charges per shipment or pallet: needs a shipment count the estimate does not have. */
    'SHIPMENTS_UNKNOWN',
    /** The estimated shipments do not fit the crates of the direction (`shipmentsFit`). */
    'SHIPMENTS_INCONSISTENT',
    /** One price for the whole trip, or unknown whether the return is included: not modelled. */
    'JOINT_PRICE',
  ]),
});
export type AcquisitionLine = z.infer<typeof acquisitionLineSchema>;

export const acquisitionPreviewSchema = z.object({
  month: z.string(),
  currency: z.string(),
  lines: z.array(acquisitionLineSchema),
  /** Monthly revenue without VAT (rooms × price), in the calculation's currency. */
  revenue: z.string().nullable(),
  /** Direct costs + transport + commission; null while anything is missing. */
  costs: z.string().nullable(),
  /** Revenue − costs and its % of revenue; null while incomplete or in another currency than CZK. */
  contribution: z.string().nullable(),
  contributionPercent: z.string().nullable(),
  complete: z.boolean(),
  /** The costs are in CZK: another currency is shown, never converted. */
  incomparable: z.boolean(),
});
export type AcquisitionPreview = z.infer<typeof acquisitionPreviewSchema>;
