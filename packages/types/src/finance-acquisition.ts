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
     * Optional estimates of shipments per month (each direction apart): needed only by a rate with
     * a PER_SHIPMENT surcharge; must fit the crates (see `shipmentsFit`). null = not estimated.
     */
    shipmentsPerMonth: z.int().min(0).max(100000).nullable().default(null),
    returnShipmentsPerMonth: z.int().min(0).max(100000).nullable().default(null),
  }),
  /** The commission rate (% of revenue): from the owner's terms, or typed by the user. */
  commission: z.strictObject({
    percent: percent.nullable(),
    origin: z.enum(['TERMS', 'MANUAL']).nullable(),
  }),
});
export type AcquisitionPreviewRequest = z.infer<typeof acquisitionPreviewRequestSchema>;
export type AcquisitionPreviewInput = z.input<typeof acquisitionPreviewRequestSchema>;

/** Why an estimated shipment count does not fit the crates of the same direction. */
export type ShipmentsMisfit = 'NONE_FOR_CRATES' | 'MORE_THAN_CRATES' | 'WITHOUT_CRATES';

/**
 * The one rule for both directions (API and form): with crates > 0 the month has 1 … crates
 * shipments (a crate is never split); with 0 crates there is no shipment (transport is 0). An
 * unknown count (null) or unknown crates is not a misfit — it is missing where it is needed.
 */
export function shipmentsFit(
  crates: number | null,
  shipments: number | null,
): ShipmentsMisfit | null {
  if (shipments === null || crates === null) return null;
  if (crates === 0) return shipments === 0 ? null : 'WITHOUT_CRATES';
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
