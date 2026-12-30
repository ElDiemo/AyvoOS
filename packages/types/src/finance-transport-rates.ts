import { z } from 'zod';
import { isoDateSchema } from './procurement.js';

/**
 * Finance → Nastavení → Dopravní sazby (ADR 0050 §5, transport cut). Finance owns the rates; the
 * core only names the W1 reference weights. A rate LINE is its identity (carrier, service, site,
 * country / postal zone, direction, price model); its prices live in append-only VERSIONS with the
 * day they apply from. Manual only: no carrier API, no live order, no import (later steps). A rate
 * marked TEST (e.g. a carrier's test price list) is never presented as a production price.
 */
export const TRANSPORT_CARRIERS = ['PPL', 'GEIS', 'OTHER'] as const;
export const TRANSPORT_DIRECTIONS = ['OUTBOUND', 'RETURN'] as const;
/** PER_CRATE: one crate = one parcel = one price. PALLET_BAND: price by chargeable kg bands. */
export const TRANSPORT_MODELS = ['PER_CRATE', 'PALLET_BAND'] as const;
/** For PALLET_BAND: a band price per pallet, or one band price for the whole shipment. */
export const TRANSPORT_PALLET_UNITS = ['PER_PALLET', 'PER_SHIPMENT'] as const;
export const TRANSPORT_SOURCES = ['QUOTE', 'CONTRACT', 'TEST'] as const;
/** PERCENT of the base price; PER_UNIT per crate (PER_CRATE) or per pallet; PER_SHIPMENT once. */
export const TRANSPORT_SURCHARGE_KINDS = ['PERCENT', 'PER_UNIT', 'PER_SHIPMENT'] as const;

const amount = z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, 'a decimal ≥ 0, at most 4 decimals');
const kg = z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, 'kg ≥ 0, at most 3 decimals');
const postal = z.string().regex(/^\d{3,10}$/, 'digits only, e.g. 11000');

export const transportRateVersionInputSchema = z.strictObject({
  effectiveFrom: isoDateSchema,
  source: z.enum(TRANSPORT_SOURCES),
  /** PER_CRATE only: CZK per crate (one parcel). */
  cratePrice: amount.nullable(),
  /** PALLET_BAND only: the documented capacity — crates per pallet (the pallet count's basis). */
  cratesPerPallet: z.int().min(1).max(500).nullable(),
  /** PALLET_BAND only: the empty pallet's mass in kg (part of the physical weight). */
  palletTareKg: kg.nullable(),
  /** PALLET_BAND only: the tariff's pallet dimensions (volumetric weight) and stacking. */
  palletLengthMm: z.int().min(1).max(10000).nullable(),
  palletWidthMm: z.int().min(1).max(10000).nullable(),
  palletHeightMm: z.int().min(1).max(10000).nullable(),
  stackable: z.boolean().nullable(),
  /** The tariff's rules for chargeable kg: kg per m³ (volumetric), a minimum, a rounding step. */
  volumetricKgPerM3: kg.nullable(),
  /**
   * Where those rules apply: PER_PALLET (each pallet: max(physical, volumetric, minimum), then the
   * step) or PER_SHIPMENT (once on the whole shipment). Required for a price per shipment when any
   * rule is set — the tariff must say it; a price per pallet takes them per pallet. Pallet
   * STACKING is informational: the documented crates per pallet already carry the capacity, and a
   * tariff priced by loading metres is not supported (use a confirmed chargeable kg).
   */
  chargeableRuleScope: z.enum(['PER_PALLET', 'PER_SHIPMENT']).nullable().default(null),
  minChargeableKg: kg.nullable(),
  chargeableStepKg: kg.nullable(),
  /** PALLET_BAND only: price per chargeable-kg band [fromKg, toKg]. */
  bands: z.array(z.strictObject({ fromKg: kg, toKg: kg, price: amount })).max(50),
  surcharges: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(120),
        kind: z.enum(TRANSPORT_SURCHARGE_KINDS),
        value: amount,
      }),
    )
    .max(20),
  reason: z.string().trim().min(1).max(500),
});
export type TransportRateVersionInput = z.infer<typeof transportRateVersionInputSchema>;

export const createTransportRateSchema = z.strictObject({
  requestId: z.uuid(),
  carrier: z.enum(TRANSPORT_CARRIERS),
  service: z.string().trim().min(1).max(80),
  /** The site (provozovna) the shipment leaves from / returns to, by its code. */
  siteCode: z.string().regex(/^[A-Z0-9-]{2,40}$/),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  /** A postal zone inside the country (both or neither); null = the whole country. */
  postalFrom: postal.nullable(),
  postalTo: postal.nullable(),
  direction: z.enum(TRANSPORT_DIRECTIONS),
  model: z.enum(TRANSPORT_MODELS),
  palletUnit: z.enum(TRANSPORT_PALLET_UNITS).nullable(),
  version: transportRateVersionInputSchema,
});
export type CreateTransportRateRequest = z.infer<typeof createTransportRateSchema>;

export const newTransportRateVersionSchema = z.strictObject({
  requestId: z.uuid(),
  /** The newest revision of this rate line the user saw (concurrency). */
  expectedRevision: z.int().min(1),
  version: transportRateVersionInputSchema,
});
export type NewTransportRateVersionRequest = z.infer<typeof newTransportRateVersionSchema>;

export const transportRateVersionSchema = transportRateVersionInputSchema
  .omit({ reason: true })
  .extend({
    id: z.uuid(),
    revision: z.int(),
    reason: z.string(),
    recordedAt: z.iso.datetime({ offset: true }),
    recordedByName: z.string(),
  });
export type TransportRateVersion = z.infer<typeof transportRateVersionSchema>;

export const transportRateSchema = z.object({
  code: z.string(),
  carrier: z.enum(TRANSPORT_CARRIERS),
  service: z.string(),
  siteCode: z.string(),
  countryCode: z.string(),
  postalFrom: z.string().nullable(),
  postalTo: z.string().nullable(),
  direction: z.enum(TRANSPORT_DIRECTIONS),
  model: z.enum(TRANSPORT_MODELS),
  palletUnit: z.enum(TRANSPORT_PALLET_UNITS).nullable(),
  /** The version in force today (Europe/Prague); null = no price yet ("Chybí sazba"). */
  current: transportRateVersionSchema.nullable(),
  history: z.array(transportRateVersionSchema),
});
export type TransportRate = z.infer<typeof transportRateSchema>;

// --- quote (read only) --------------------------------------------------------------------------

export const transportQuoteRequestSchema = z.strictObject({
  rateCode: z.string().regex(/^TR-\d{6,}$/),
  /** The day whose rate version applies (default today in Prague). */
  day: isoDateSchema.optional(),
  crates: z.int().min(1).max(10000),
  /** The product whose W1 reference gives one crate's physical (gross) weight. */
  productCode: z.string().min(1).max(80).nullable(),
  /**
   * A chargeable kg confirmed by the carrier's offer (per pallet, or for the whole shipment with
   * PER_SHIPMENT): used instead of the tariff's rule, and labelled CONFIRMED.
   */
  confirmedChargeableKg: kg.nullable().default(null),
});
export type TransportQuoteRequest = z.infer<typeof transportQuoteRequestSchema>;

export const transportQuoteSchema = z.object({
  rateCode: z.string(),
  direction: z.enum(TRANSPORT_DIRECTIONS),
  model: z.enum(TRANSPORT_MODELS),
  source: z.enum(TRANSPORT_SOURCES).nullable(),
  /**
   * OK; MISSING_RATE (no version on the day); MISSING_WEIGHT (no W1 crate weight and nothing
   * confirmed); NO_BAND (a chargeable kg outside every band) — never a price of 0.
   */
  status: z.enum(['OK', 'MISSING_RATE', 'MISSING_WEIGHT', 'NO_BAND']),
  crates: z.int(),
  /** Parcels (PER_CRATE) or pallets (PALLET_BAND). */
  units: z.int().nullable(),
  /**
   * The physical gross weight (crates × crate reference + pallet tare), kg — OUTBOUND only, from
   * W1's full packed crate; null for a return (W1 has no weight of returned content) or when the
   * pallet tare is unknown. Never a guess.
   */
  physicalKg: z.string().nullable(),
  /** What the tariff charges (per pallet summed, or the shipment), kg; CONFIRMED when given. */
  chargeableKg: z.string().nullable(),
  chargeableBasis: z.enum(['TARIFF_RULE', 'CONFIRMED']).nullable(),
  base: z.string().nullable(),
  surcharges: z.array(z.object({ label: z.string(), amount: z.string() })),
  total: z.string().nullable(),
  /** The W1 crate reference used (g) and where it comes from. */
  crateGrossG: z.string().nullable(),
});
export type TransportQuote = z.infer<typeof transportQuoteSchema>;

// --- core → Finance: W1 shipping references (POST /api/internal/v1/finance/catalog/shipping-references)

export const financeShippingReferencesRequestSchema = z.strictObject({
  productCodes: z.array(z.string().min(1).max(80)).min(1).max(100),
});
/** Per product, the expected gross weight of ONE shipping package (a full crate) from W1. */
export const financeShippingReferencesSchema = z.array(
  z.object({
    productCode: z.string(),
    /** Null = not measured yet (missing W1 references); never estimated. */
    expectedPackageG: z.string().nullable(),
    missing: z.array(z.string()),
    /**
     * Optional (an older core omits them; Finance then treats them as unknown). The capacity of
     * the active recipe's crate type the weights are for (ADR 0021: 40, data — never a constant).
     */
    crateCapacity: z.number().int().min(1).nullable().optional(),
    /**
     * The returned crate (owner 2026-12-29): tare + capacity × the empty bottle (body + pump +
     * label of the active recipe, from the W1 component references; no liquid, no extra
     * packaging). Null = some part not measured; `returnMissing` names it. Never estimated.
     */
    expectedReturnG: z.string().nullable().optional(),
    returnMissing: z.array(z.string()).optional(),
  }),
);
export type FinanceShippingReferences = z.infer<typeof financeShippingReferencesSchema>;

/**
 * Finance → Dopravní trasy (ADR 0051): which rate prices a movement, per direction. A HOTEL
 * exception goes first; else the ZONE default of the serving site + the delivery country (+ an
 * optional postal range — a range beats the whole country). What a route points to is an
 * append-only version from a day, so a later change never reprices an earlier month.
 */
export const TRANSPORT_ROUTE_SCOPES = ['ZONE', 'HOTEL'] as const;

export const transportRouteVersionInputSchema = z.strictObject({
  effectiveFrom: isoDateSchema,
  rateCode: z.string().regex(/^TR-\d{6,}$/),
  reason: z.string().trim().min(1).max(500),
});

export const createTransportRouteRequestSchema = z.strictObject({
  requestId: z.uuid(),
  scope: z.enum(TRANSPORT_ROUTE_SCOPES),
  direction: z.enum(TRANSPORT_DIRECTIONS),
  /** ZONE only: the serving site and the delivery country (+ optional postal range). */
  siteCode: z
    .string()
    .regex(/^[A-Z0-9-]{2,40}$/)
    .nullable(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  postalFrom: postal.nullable(),
  postalTo: postal.nullable(),
  /** HOTEL only: the core's hotel id. */
  hotelId: z.uuid().nullable(),
  version: transportRouteVersionInputSchema,
});
export type CreateTransportRouteRequest = z.infer<typeof createTransportRouteRequestSchema>;

export const newTransportRouteVersionRequestSchema = z.strictObject({
  requestId: z.uuid(),
  /** The newest revision the user saw (CONCURRENT_CHANGE otherwise). */
  expectedRevision: z.int().min(0),
  version: transportRouteVersionInputSchema,
});
export type NewTransportRouteVersionRequest = z.infer<typeof newTransportRouteVersionRequestSchema>;

export const transportRouteVersionSchema = z.object({
  id: z.uuid(),
  revision: z.int(),
  effectiveFrom: isoDateSchema,
  rateCode: z.string(),
  reason: z.string(),
  recordedAt: z.iso.datetime({ offset: true }),
  recordedByName: z.string(),
});

export const transportRouteSchema = z.object({
  code: z.string(),
  scope: z.enum(TRANSPORT_ROUTE_SCOPES),
  direction: z.enum(TRANSPORT_DIRECTIONS),
  siteCode: z.string().nullable(),
  countryCode: z.string().nullable(),
  postalFrom: z.string().nullable(),
  postalTo: z.string().nullable(),
  hotelId: z.string().nullable(),
  hotelCode: z.string().nullable(),
  /** The version in force today, or null (not yet / no version). */
  current: transportRouteVersionSchema.nullable(),
  history: z.array(transportRouteVersionSchema),
});
export type TransportRoute = z.infer<typeof transportRouteSchema>;

/**
 * What prices a hotel's transport on a day, per direction (ADR 0051) — the same choice as the
 * result: the hotel's exception first, else the zone default of its serving site and address.
 * NO_SITE: the core did not say which site serves the hotel. `rateInForce` false: the route's rate
 * has no version on that day (the result would say MISSING_RATE).
 */
export const transportRouteEffectiveSchema = z.object({
  hotelId: z.uuid(),
  hotelCode: z.string(),
  hotelName: z.string(),
  siteCode: z.string().nullable(),
  countryCode: z.string(),
  postalCode: z.string(),
  day: isoDateSchema,
  directions: z.array(
    z.object({
      direction: z.enum(TRANSPORT_DIRECTIONS),
      status: z.enum(['OK', 'NO_ROUTE', 'AMBIGUOUS', 'RATE_ELSEWHERE', 'NO_SITE']),
      source: z.enum(TRANSPORT_ROUTE_SCOPES).nullable(),
      routeCode: z.string().nullable(),
      /** AMBIGUOUS: the zone routes that all fit. */
      candidates: z.array(z.string()),
      rate: z
        .object({
          code: z.string(),
          carrier: z.enum(TRANSPORT_CARRIERS),
          service: z.string(),
          model: z.enum(TRANSPORT_MODELS),
          rateInForce: z.boolean(),
          test: z.boolean(),
        })
        .nullable(),
    }),
  ),
});
export type TransportRouteEffective = z.infer<typeof transportRouteEffectiveSchema>;
