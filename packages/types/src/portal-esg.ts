import { z } from 'zod';

/**
 * DRAFT for review — not routed, not exported to clients yet. The hotel portal's ESG read model
 * (handover PORTAL-AUDIT-ESG-20261207 §4): figures assignable to a hotel from recorded sources
 * only, always with their source and coverage.
 *
 * Scope: exactly ONE active grant of the session, named by the request and checked on the server
 * (never the union of a user's grants; hotels of different payers are never combined). Per hotel
 * only events inside its access window (see `PortalEsgWindow`); history outside or without an
 * unambiguous attribution is not released, only counted as excluded.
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

/** Why a hotel of the grant has no figures, or why some of its history is not released. */
export const portalEsgExclusionSchema = z.enum([
  /** Events before the hotel's access window (before this payer's grant chain began). */
  'BEFORE_ACCESS_WINDOW',
  /** An allocation with more than one delivered parcel, or a bottle with several FILLED events in one cycle. */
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
  /** Litres from the FILL ledger, only of units with an exact SI factor (ml, l). */
  litres: decimal,
  /** Occurrences whose FILL entries were converted into `litres`. */
  occurrences: z.int().min(0),
  /** FILL entries in a volume unit without an exact factor: shown per unit, never converted. */
  unconverted: z.array(z.object({ unit: z.string(), quantity: decimal, occurrences: z.int() })),
});

export type PortalEsgExclusion = z.infer<typeof portalEsgExclusionSchema>;

const exclusionsSchema = z.array(
  z.object({ reason: portalEsgExclusionSchema, occurrences: z.int().min(0) }),
);

export const portalEsgHotelSchema = z.object({
  hotelId: z.uuid(),
  name: z.string(),
  /**
   * NOT_OPERATIONAL: INVOICES only, or operations ended / fenced today — no window and no figures
   * at all (not even counts of excluded history), and never part of the total.
   */
  status: z.enum(['INCLUDED', 'NOT_OPERATIONAL']),
  window: portalEsgWindowSchema.nullable(),
  /** Occurrences delivered (carrier's delivery event of the crate's own parcel) in the period. */
  delivered: z.object({ crates: z.int().min(0), occurrences: z.int().min(0) }),
  /** Delivered liquid of those occurrences; coverage = occurrences with a FILL ledger entry. */
  deliveredLiquid: portalEsgLiquidSchema.extend({
    withoutFillLedger: z.int().min(0),
  }),
  /** SORTED events dated in the period (Prague), of occurrences delivered inside the window. */
  completedCyclesInPeriod: z.int().min(0),
  /**
   * The delivered cohort of the period: how many of its occurrences have a SORTED so far (asOf).
   * Never a rate: the cohort may still be returning.
   */
  cohortReturnedSoFar: z.object({ returned: z.int().min(0), delivered: z.int().min(0) }),
  /** Coverage: occurrences delivered in the period that are NOT counted, by reason. */
  excluded: exclusionsSchema,
});

/**
 * The sum over the INCLUDED hotels of the ONE named grant (never across grants or payers). The same
 * figures and coverage as a hotel, plus how many of the grant's hotels are in the sum.
 */
export const portalEsgTotalSchema = portalEsgHotelSchema
  .pick({
    delivered: true,
    deliveredLiquid: true,
    completedCyclesInPeriod: true,
    cohortReturnedSoFar: true,
    excluded: true,
  })
  .extend({
    hotels: z.object({ included: z.int().min(0), notOperational: z.int().min(0) }),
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
export type PortalEsgTotal = z.infer<typeof portalEsgTotalSchema>;
