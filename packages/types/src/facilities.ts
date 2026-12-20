import { z } from 'zod';

/**
 * Zákazníci beside hotels (ADR 0053): facility types are data (never "Hotel") and facilities have
 * their own FC numbering. A place is always named by its kind and code, never by a bare number.
 * Capacity is operational information, never the billed unit (that stays on the future contract
 * service line). No payer, role, portal access, orders, transport or Finance in this step.
 */

/** Facility routes take only an FC code; a bare number would be ambiguous with HT. */
export const facilityCodeSchema = z.string().regex(/^FC-\d{6,}$/, 'e.g. FC-000001');

/** The documented catalogue of capacity units (revize-3) that describe a place's size. */
export const CAPACITY_UNITS = [
  'ROOM',
  'BED',
  'RESIDENT',
  'EMPLOYEE',
  'STUDENT',
  'DISPENSING_POINT',
  'DISPENSER',
  'BATHROOM',
  'SHOWER',
  'BUILDING',
] as const;
export const capacityUnitSchema = z.enum(CAPACITY_UNITS);
export type CapacityUnit = z.infer<typeof capacityUnitSchema>;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null));

export const facilityTypeSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  defaultCapacityUnit: capacityUnitSchema.nullable(),
  active: z.boolean(),
});
export type FacilityType = z.infer<typeof facilityTypeSchema>;

export const createFacilityTypeRequestSchema = z.strictObject({
  requestId: z.uuid(),
  name: text(80).refine((v) => v.toLocaleLowerCase('cs') !== 'hotel', {
    message: 'Hotel is not a facility type',
  }),
  defaultCapacityUnit: capacityUnitSchema.nullable(),
});
export type CreateFacilityTypeRequest = z.infer<typeof createFacilityTypeRequestSchema>;

export const facilityTypeStatusRequestSchema = z.strictObject({
  requestId: z.uuid(),
  active: z.boolean(),
  reason: z.string().trim().min(3).max(500),
});
export type FacilityTypeStatusRequest = z.infer<typeof facilityTypeStatusRequestSchema>;

export const createFacilityRequestSchema = z
  .strictObject({
    requestId: z.uuid(),
    facilityTypeId: z.uuid(),
    name: text(160),
    addressLine1: text(200),
    addressLine2: optionalText(200),
    postalCode: text(20),
    city: text(120),
    countryCode: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2'),
    fulfillmentSiteId: z.uuid(),
    capacity: z.number().int().min(1).max(1_000_000).nullable(),
    capacityUnit: capacityUnitSchema.nullable(),
  })
  .refine((v) => (v.capacity === null) === (v.capacityUnit === null), {
    message: 'Capacity and its unit go together',
    path: ['capacityUnit'],
  });
export type CreateFacilityRequest = z.infer<typeof createFacilityRequestSchema>;

const siteRef = z.object({ code: z.string(), name: z.string() });

export const facilitySummarySchema = z.object({
  code: z.string(),
  name: z.string(),
  city: z.string(),
  countryCode: z.string(),
  fulfillmentSite: siteRef,
  /** Its own type, also when that type is inactive now (shown as such, never as a hotel). */
  type: z.object({ id: z.uuid(), name: z.string(), active: z.boolean() }),
  capacity: z.number().int().nullable(),
  capacityUnit: capacityUnitSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export type FacilitySummary = z.infer<typeof facilitySummarySchema>;

export const facilityDetailSchema = facilitySummarySchema.extend({
  address: z.object({
    addressLine1: z.string(),
    addressLine2: z.string().nullable(),
    postalCode: z.string(),
    city: z.string(),
    countryCode: z.string(),
  }),
  createdBy: z.string(),
});
export type FacilityDetail = z.infer<typeof facilityDetailSchema>;
