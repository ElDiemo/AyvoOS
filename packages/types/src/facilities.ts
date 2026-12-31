import { z } from 'zod';

/**
 * Zákazníci beside hotels (ADR 0053): facility types are data (never "Hotel") and facilities have
 * their own FC numbering. A place is always named by its kind and code, never by a bare number.
 * Capacity is operational information, never the billed unit (that stays on the future contract
 * service line). No payer, role, portal access, orders, transport or Finance in this step.
 */

/** Facility routes take only an FC code; a bare number would be ambiguous with HT. */
export const facilityCodeSchema = z.string().regex(/^FC-\d{6,}$/, 'e.g. FC-000001');

/**
 * The officially assigned ISO 3166-1 alpha-2 codes (249 countries and territories), as the
 * verified choice for a new facility's country. Never a market list of our own, and never the
 * browser's extra region codes (EU, UN, ZZ, XK …). The country is the place's own, never derived
 * from the serving site.
 */
export const ISO_COUNTRY_CODES = [
  'AD',
  'AE',
  'AF',
  'AG',
  'AI',
  'AL',
  'AM',
  'AO',
  'AQ',
  'AR',
  'AS',
  'AT',
  'AU',
  'AW',
  'AX',
  'AZ',
  'BA',
  'BB',
  'BD',
  'BE',
  'BF',
  'BG',
  'BH',
  'BI',
  'BJ',
  'BL',
  'BM',
  'BN',
  'BO',
  'BQ',
  'BR',
  'BS',
  'BT',
  'BV',
  'BW',
  'BY',
  'BZ',
  'CA',
  'CC',
  'CD',
  'CF',
  'CG',
  'CH',
  'CI',
  'CK',
  'CL',
  'CM',
  'CN',
  'CO',
  'CR',
  'CU',
  'CV',
  'CW',
  'CX',
  'CY',
  'CZ',
  'DE',
  'DJ',
  'DK',
  'DM',
  'DO',
  'DZ',
  'EC',
  'EE',
  'EG',
  'EH',
  'ER',
  'ES',
  'ET',
  'FI',
  'FJ',
  'FK',
  'FM',
  'FO',
  'FR',
  'GA',
  'GB',
  'GD',
  'GE',
  'GF',
  'GG',
  'GH',
  'GI',
  'GL',
  'GM',
  'GN',
  'GP',
  'GQ',
  'GR',
  'GS',
  'GT',
  'GU',
  'GW',
  'GY',
  'HK',
  'HM',
  'HN',
  'HR',
  'HT',
  'HU',
  'ID',
  'IE',
  'IL',
  'IM',
  'IN',
  'IO',
  'IQ',
  'IR',
  'IS',
  'IT',
  'JE',
  'JM',
  'JO',
  'JP',
  'KE',
  'KG',
  'KH',
  'KI',
  'KM',
  'KN',
  'KP',
  'KR',
  'KW',
  'KY',
  'KZ',
  'LA',
  'LB',
  'LC',
  'LI',
  'LK',
  'LR',
  'LS',
  'LT',
  'LU',
  'LV',
  'LY',
  'MA',
  'MC',
  'MD',
  'ME',
  'MF',
  'MG',
  'MH',
  'MK',
  'ML',
  'MM',
  'MN',
  'MO',
  'MP',
  'MQ',
  'MR',
  'MS',
  'MT',
  'MU',
  'MV',
  'MW',
  'MX',
  'MY',
  'MZ',
  'NA',
  'NC',
  'NE',
  'NF',
  'NG',
  'NI',
  'NL',
  'NO',
  'NP',
  'NR',
  'NU',
  'NZ',
  'OM',
  'PA',
  'PE',
  'PF',
  'PG',
  'PH',
  'PK',
  'PL',
  'PM',
  'PN',
  'PR',
  'PS',
  'PT',
  'PW',
  'PY',
  'QA',
  'RE',
  'RO',
  'RS',
  'RU',
  'RW',
  'SA',
  'SB',
  'SC',
  'SD',
  'SE',
  'SG',
  'SH',
  'SI',
  'SJ',
  'SK',
  'SL',
  'SM',
  'SN',
  'SO',
  'SR',
  'SS',
  'ST',
  'SV',
  'SX',
  'SY',
  'SZ',
  'TC',
  'TD',
  'TF',
  'TG',
  'TH',
  'TJ',
  'TK',
  'TL',
  'TM',
  'TN',
  'TO',
  'TR',
  'TT',
  'TV',
  'TW',
  'TZ',
  'UA',
  'UG',
  'UM',
  'US',
  'UY',
  'UZ',
  'VA',
  'VC',
  'VE',
  'VG',
  'VI',
  'VN',
  'VU',
  'WF',
  'WS',
  'YE',
  'YT',
  'ZA',
  'ZM',
  'ZW',
] as const;
export const isoCountryCodeSchema = z.enum(ISO_COUNTRY_CODES);

/**
 * The unit of a place's size (owner 2026-12-20): ROOM or BED only, the same two units the monthly
 * service is billed by (rooms × price per room and month, or beds × price per bed and month).
 * Here it is the place's own record, only to prefill an offer or contract. It is never billed
 * from here and never converted (rooms are never derived from beds or added to them). The type
 * may suggest a unit; the user decides it.
 */
export const CAPACITY_UNITS = ['ROOM', 'BED'] as const;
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
    countryCode: isoCountryCodeSchema,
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
