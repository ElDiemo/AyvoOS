import { z } from 'zod';

/**
 * DRAFT for review — routed as GET /api/portal/esg (portal-web only). The hotel portal's ESG read model
 * (handover PORTAL-AUDIT-ESG-20261207 §4): figures assignable to a hotel from recorded sources
 * only, always with their source and coverage.
 *
 * Scope: exactly ONE active grant of the session, named by the request and checked on the server
 * (never the union of a user's grants; hotels of different payers are never combined). Per hotel
 * only events inside its access window (see `PortalEsgWindow`). History outside the window is not
 * read at all — never counted, classified or named (Codex review of 2a944506, ADR 0048: it may be
 * another payer's); only the window's start explains a shorter history. Inside the window, an
 * occurrence without an unambiguous attribution is counted as excluded (AMBIGUOUS).
 *
 * Unit of count: an OCCURRENCE = one bottle in one delivered crate allocation (one circulation).
 * The same bottle delivered again in a later circulation is a new occurrence.
 */
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
/** A decimal string, exact (never a float). */
const decimal = z.string().regex(/^\d+(\.\d+)?$/);

export const portalEsgQuerySchema = z.strictObject({
  grantId: z.uuid(),
  /** The period in Europe/Prague: from the 1st of `from` 00:00 to the end of `to`. */
  from: month,
  to: month,
});
export type PortalEsgQuery = z.infer<typeof portalEsgQuerySchema>;

/** Why an occurrence inside the hotel's access window is not counted. */
export const portalEsgExclusionSchema = z.enum([
  /** Inside the window: an allocation with more than one delivered parcel, or a bottle with several FILLED events in one cycle. */
  'AMBIGUOUS',
]);

/** The window in which this grant's payer may see the hotel's history (server-derived). */
export const portalEsgWindowSchema = z.object({
  /** The first grant of this payer's unbroken replacement chain that held the hotel with OPERATIONS, or the latest fence resolution after it. */
  from: z.iso.datetime({ offset: true }),
  /** Now, or the hotel's `operationsUntil` / a fence's last day if earlier. */
  to: z.iso.datetime({ offset: true }),
});

export const portalEsgLiquidSchema = z.object({
  /**
   * Litres from the FILL ledger, only of units with an exact SI factor (ml, l). `null` = not
   * available: bottles were delivered but none has documented litres — never shown as 0.
   */
  litres: decimal.nullable(),
  /** Occurrences whose FILL entries were converted into `litres`. */
  occurrences: z.int().min(0),
  /** FILL entries in a volume unit without an exact factor: shown per unit, never converted. */
  unconverted: z.array(z.object({ unit: z.string(), quantity: decimal, occurrences: z.int() })),
});

export type PortalEsgExclusion = z.infer<typeof portalEsgExclusionSchema>;

const exclusionsSchema = z.array(
  z.object({ reason: portalEsgExclusionSchema, occurrences: z.int().min(0) }),
);

/** The figures of one hotel, or the sum of the grant's included hotels, for the period. */
export const portalEsgFiguresSchema = z.object({
  /** Occurrences delivered (carrier's delivery event of the crate's own parcel) in the period. */
  delivered: z.object({ crates: z.int().min(0), occurrences: z.int().min(0) }),
  /** Delivered liquid of those occurrences; coverage = occurrences with a FILL ledger entry. */
  deliveredLiquid: portalEsgLiquidSchema.extend({
    /** Delivered occurrences without a FILL entry in their delivered cycle (e.g. repacked after filling). */
    withoutFillLedger: z.int().min(0),
  }),
  /**
   * Delivered in reused bottles (owner 2026-12-09): of the delivered occurrences, those whose ONE
   * FILLED event in the delivered cycle is anchored (insert-only `bottle_fill_circulations`) to a
   * REUSE_READY of the same bottle — the same physical bottle washed and filled again. A FILLED
   * anchored to LABEL_APPLIED is the bottle's first fill. No FILLED or no anchor (e.g. repacked
   * after filling) = not documented: counted in `undocumented`, never guessed. A SORTED is a
   * completed cycle, never a further delivery.
   */
  reuse: z.object({
    /** `null` = bottles were delivered, but none has a documented fill anchor (not 0). */
    occurrences: z.int().min(0).nullable(),
    /** Documented litres of those reused occurrences; `null` = reused ones exist without litres. */
    litres: decimal.nullable(),
    /** Reused occurrences whose litres are included in `litres`. */
    litresOccurrences: z.int().min(0),
    /** Delivered occurrences anchored to LABEL_APPLIED (first fill). */
    firstFill: z.int().min(0),
    /** Delivered occurrences without a documented fill anchor in their delivered cycle. */
    undocumented: z.int().min(0),
  }),
  /** SORTED events dated in the period (Prague) and by asOf, inside the window, after the delivery. */
  completedCyclesInPeriod: z.int().min(0),
  /**
   * The delivered cohort of the period: how many of its occurrences have a SORTED so far — by asOf,
   * inside the window. Never a rate: the cohort may still be returning.
   */
  cohortReturnedSoFar: z.object({ returned: z.int().min(0), delivered: z.int().min(0) }),
  /** Coverage: occurrences delivered in the period that are NOT counted, by reason. */
  excluded: exclusionsSchema,
});

export const portalEsgHotelSchema = z.object({
  hotelId: z.uuid(),
  name: z.string(),
  /**
   * Only hotels the grant opens for OPERATIONS are listed (an INVOICES-only hotel is not part of
   * ESG at all). NOT_OPERATIONAL: operations ended or fenced today — no window and no figures
   * (`figures: null`, "not available"), never part of the total.
   */
  status: z.enum(['INCLUDED', 'NOT_OPERATIONAL']),
  window: portalEsgWindowSchema.nullable(),
  figures: portalEsgFiguresSchema.nullable(),
});

/**
 * The sum over the INCLUDED hotels of the ONE named grant (never across grants or payers), plus how
 * many of the grant's hotels are in it. No included hotel = `figures: null` (not zeros).
 */
export const portalEsgTotalSchema = z.object({
  hotels: z.object({ included: z.int().min(0), notOperational: z.int().min(0) }),
  figures: portalEsgFiguresSchema.nullable(),
});

export const portalEsgSchema = z.object({
  grantId: z.uuid(),
  from: month,
  to: month,
  asOf: z.iso.datetime({ offset: true }),
  hotels: z.array(portalEsgHotelSchema),
  total: portalEsgTotalSchema,
  /** Never computed without a documented basis (002 #11, doc 011). */
  unavailable: z.array(
    z.object({
      metric: z.enum(['consumption', 'plasticSaved', 'co2e', 'returnRate']),
      reason: z.string(),
    }),
  ),
});
export type PortalEsg = z.infer<typeof portalEsgSchema>;
export type PortalEsgHotel = z.infer<typeof portalEsgHotelSchema>;
export type PortalEsgFigures = z.infer<typeof portalEsgFiguresSchema>;
export type PortalEsgTotal = z.infer<typeof portalEsgTotalSchema>;
