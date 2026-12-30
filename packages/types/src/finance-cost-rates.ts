import { z } from 'zod';
import { isoDateSchema } from './procurement.js';

/**
 * Finance → Nastavení → Nákladové sazby (doc 071 / ADR 0049 from #205, extended by ADR 0050).
 * Finance is the ONE owner of AYVO's cost rates; the core only names the catalogue subjects
 * (products, components) through the internal contract and never stores a rate. Every rate is an
 * append-only version in CZK without VAT with a day it applies from; a change is a new version and
 * never rewrites history, so an earlier month is always reproducible (`asOf`).
 */
export const COST_RATE_KINDS = [
  /** CZK per litre of a product's fill (the product of the catalogue = its liquid). */
  'FILL_LITRE',
  /** CZK per piece of a catalogue component (bottle, pump, label …). */
  'COMPONENT_PIECE',
  /** CZK per piece of a processing step (filling, washing, labelling). */
  'PROCESSING_PIECE',
  /**
   * CZK per month of one named overhead item (rent, accountant …). Every item is its own subject
   * (`OH-…`); AYVO's overhead is their sum, once for the company — never per hotel.
   */
  'OVERHEAD_MONTH',
] as const;
export const costRateKindSchema = z.enum(COST_RATE_KINDS);
export type CostRateKind = z.infer<typeof costRateKindSchema>;

export const PROCESSING_STEPS = ['FILLING', 'WASHING', 'LABELLING'] as const;
export const processingStepSchema = z.enum(PROCESSING_STEPS);
/** The key of a named overhead item: `OH-` + upper-case letters, digits or dashes (e.g. OH-NAJEM). */
export const overheadKeySchema = z.string().regex(/^OH-[A-Z0-9-]{1,40}$/, 'e.g. OH-NAJEM');

/** CZK, exact, ≥ 0, at most 4 decimals — a decimal string, never a float, never rounded. */
export const costRateAmountSchema = z
  .string()
  .regex(/^\d{1,15}(\.\d{1,4})?$/, 'a decimal ≥ 0 with at most 4 decimals');

export const newCostRateVersionSchema = z.strictObject({
  requestId: z.uuid(),
  kind: costRateKindSchema,
  /** Product code (FILL_LITRE), component code (COMPONENT_PIECE), step (PROCESSING_PIECE), OH-… */
  subjectKey: z.string().min(1).max(80),
  /**
   * The name of an overhead item (OVERHEAD_MONTH only: "Nájem", "Účetní"); the other kinds take
   * their name from the catalogue or the fixed list and must not send one.
   */
  subjectName: z.string().trim().min(1).max(200).nullable().default(null),
  amount: costRateAmountSchema,
  /** The first day the amount applies (Europe/Prague calendar day). */
  effectiveFrom: isoDateSchema,
  reason: z.string().trim().min(1).max(500),
  /** The newest revision of this kind × subject × day the user saw; null = none (concurrency). */
  expectedRevision: z.number().int().min(1).nullable(),
});
export type NewCostRateVersionRequest = z.infer<typeof newCostRateVersionSchema>;

export const costRateVersionSchema = z.object({
  id: z.uuid(),
  revision: z.number().int(),
  kind: costRateKindSchema,
  subjectKey: z.string(),
  /** The subject's name when the version was recorded (a snapshot for the history). */
  subjectName: z.string(),
  amount: z.string(),
  currency: z.literal('CZK'),
  effectiveFrom: isoDateSchema,
  reason: z.string(),
  recordedAt: z.iso.datetime({ offset: true }),
  recordedByName: z.string(),
});
export type CostRateVersion = z.infer<typeof costRateVersionSchema>;

/**
 * One line of the overview: a subject with the rate in force on `asOf`'s day.
 * - PRICED: a version applies today;
 * - MISSING: an active subject without any version in force ("Chybí cena") — never 0;
 * - INACTIVE: an archived subject that still has history (shown for the record).
 */
export const costRateRowSchema = z.object({
  kind: costRateKindSchema,
  subjectKey: z.string(),
  subjectName: z.string(),
  /** LITRE, PIECE or MONTH. */
  unit: z.enum(['LITRE', 'PIECE', 'MONTH']),
  status: z.enum(['PRICED', 'MISSING', 'INACTIVE']),
  current: costRateVersionSchema.nullable(),
  /** The next version with a later day (already recorded), if any. */
  upcoming: costRateVersionSchema.nullable(),
  history: z.array(costRateVersionSchema),
});
export type CostRateRow = z.infer<typeof costRateRowSchema>;

export const costRatesOverviewSchema = z.object({
  /** The calendar day (Europe/Prague) the overview resolves the rates for. */
  day: isoDateSchema,
  rows: z.array(costRateRowSchema),
  missing: z.int().min(0),
  /** AYVO's monthly overhead on `day`: the sum of the items in force, counted once for the firm. */
  overhead: z.object({ amount: z.string(), items: z.int().min(0) }),
});
export type CostRatesOverview = z.infer<typeof costRatesOverviewSchema>;

// --- core → Finance: the catalogue subjects (GET /api/internal/v1/finance/catalog/cost-subjects) --

/** The catalogue subjects Finance prices — names only, never a price (finance:cost_rates_read). */
export const financeCostSubjectsSchema = z.object({
  products: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      active: z.boolean(),
      /** The nominal fill per bottle, as the catalogue has it (e.g. "330.000" ml). */
      nominalQuantity: z.string(),
      nominalUnit: z.string(),
    }),
  ),
  components: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      kind: z.string(),
      unit: z.string(),
      /**
       * Priced per piece: a unit of the COUNT dimension and not a bulk liquid. A liquid (e.g. in ml)
       * is priced only as its product's fill per litre (FILL_LITRE), never a second time per piece.
       */
      perPiece: z.boolean(),
      active: z.boolean(),
    }),
  ),
});
export type FinanceCostSubjects = z.infer<typeof financeCostSubjectsSchema>;
