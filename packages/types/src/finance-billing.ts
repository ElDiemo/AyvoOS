import { z } from 'zod';
import { currencySchema } from './finance.js';
import { isoDateSchema } from './procurement.js';

/**
 * Hotel billing settings (doc 040, N3A-1; ADR 0039 §10): the billed company (customer), one
 * billing agreement per hotel with versioned terms, and the default price list. No amounts are
 * computed and no VAT, numbering or invoice exists here (N3A-2). Versions are append-only and
 * bitemporal: `effectiveFrom` = the first month the terms apply to, `recordedAt` = when they were
 * written; a correction is a new version (the newest revision wins — revisions follow the commit
 * order and are never tied).
 */

/** A price per room and month: exact decimal string, 0 or more, at most 2 decimals ("." separator). */
export const billingPriceSchema = z
  .string()
  .trim()
  .regex(
    /^\d{1,17}(\.\d{1,2})?$/,
    'Cena: číslo 0 nebo větší s nejvýše 2 desetinnými místy (tečka).',
  );

/** A billing month "YYYY-MM" (its first day is the effective date). */
export const billingMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Měsíc ve tvaru RRRR-MM.');

const reasonSchema = z.string().trim().min(1, 'Uveďte důvod.').max(500);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const BILLING_TIMINGS = ['ADVANCE', 'ARREARS'] as const;
export const billingTimingSchema = z.enum(BILLING_TIMINGS);
export type BillingTiming = z.infer<typeof billingTimingSchema>;

// --- customers ------------------------------------------------------------------------------

/** The language of a customer's PDF and invoice e-mail (doc 040 §12): chosen, never derived. */
export const DOCUMENT_LANGUAGES = ['cs', 'en', 'de'] as const;
export const documentLanguageSchema = z.enum(DOCUMENT_LANGUAGES);
export type DocumentLanguage = z.infer<typeof documentLanguageSchema>;

export const billingCustomerFieldsSchema = z
  .object({
    legalName: text(200),
    /** As written (a Czech IČO: 8 digits); never an identity of a hotel. */
    companyId: optionalText(30),
    vatId: optionalText(30),
    addressLine1: text(200),
    addressLine2: optionalText(200),
    postalCode: text(20),
    city: text(100),
    countryCode: z
      .string()
      .trim()
      .regex(/^[A-Z]{2}$/, 'Země: dvě velká písmena (např. CZ).'),
    billingEmail: z.email('Neplatný e-mail pro faktury.').max(254),
    documentLanguage: documentLanguageSchema,
  })
  .refine((c) => c.countryCode !== 'CZ' || c.companyId === null || /^\d{8}$/.test(c.companyId), {
    message: 'IČO v ČR má 8 číslic.',
    path: ['companyId'],
  });
export type BillingCustomerFields = z.infer<typeof billingCustomerFieldsSchema>;

export const createBillingCustomerSchema = z.object({
  requestId: z.uuid(),
  customer: billingCustomerFieldsSchema,
});
export type CreateBillingCustomerRequest = z.infer<typeof createBillingCustomerSchema>;

/**
 * The client sends the whole form, so it also names the version it was edited from: if the
 * customer has a newer one meanwhile, the change is refused (409 CONCURRENT_CHANGE) instead of
 * silently writing back the older values (review N3A74-R2).
 */
const expectedVersionSchema = z.number().int().min(1);

export const newBillingCustomerVersionSchema = z.object({
  requestId: z.uuid(),
  /** The current version the form was loaded from. */
  expectedVersion: expectedVersionSchema,
  customer: billingCustomerFieldsSchema,
  reason: reasonSchema,
});
export type NewBillingCustomerVersionRequest = z.infer<typeof newBillingCustomerVersionSchema>;

export const billingCustomerVersionSchema = z.object({
  version: z.number().int(),
  customer: z.object({
    legalName: z.string(),
    companyId: z.string().nullable(),
    vatId: z.string().nullable(),
    addressLine1: z.string(),
    addressLine2: z.string().nullable(),
    postalCode: z.string(),
    city: z.string(),
    countryCode: z.string(),
    billingEmail: z.string(),
    /** null: a version recorded before the choice existed (blocks a new invoice). */
    documentLanguage: documentLanguageSchema.nullable(),
  }),
  reason: z.string().nullable(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});
export type BillingCustomerVersion = z.infer<typeof billingCustomerVersionSchema>;

/**
 * GET /api/admin/finance/billing/summary (doc 042 §3c): only how many customers and hotel
 * agreements exist, counted in the database — for the overview's set-up steps, no list loaded.
 */
export const billingSummarySchema = z.object({
  customers: z.number().int(),
  agreements: z.number().int(),
});
export type BillingSummary = z.infer<typeof billingSummarySchema>;

export const billingCustomerSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  current: billingCustomerVersionSchema,
});
export type BillingCustomer = z.infer<typeof billingCustomerSchema>;

export const billingCustomerDetailSchema = billingCustomerSchema.extend({
  versions: z.array(billingCustomerVersionSchema),
});
export type BillingCustomerDetail = z.infer<typeof billingCustomerDetailSchema>;

// --- default price list -----------------------------------------------------------------------

export const newPriceListVersionSchema = z.object({
  requestId: z.uuid(),
  /** The newest revision of this currency and month the form saw; null = none existed yet. */
  expectedRevision: expectedVersionSchema.nullable(),
  currency: currencySchema,
  pricePerRoomMonth: billingPriceSchema,
  effectiveFrom: billingMonthSchema,
  reason: reasonSchema,
});
export type NewPriceListVersionRequest = z.infer<typeof newPriceListVersionSchema>;

export const priceListVersionSchema = z.object({
  id: z.uuid(),
  /** Unique, in commit order: of two versions effective the same month the higher one applies. */
  revision: z.number().int(),
  currency: z.string(),
  pricePerRoomMonth: z.string(),
  effectiveFrom: billingMonthSchema,
  reason: z.string(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});
export type PriceListVersion = z.infer<typeof priceListVersionSchema>;

// --- hotel billing agreements ---------------------------------------------------------------

export const billingAgreementTermsSchema = z
  .object({
    effectiveFrom: billingMonthSchema,
    customerId: z.uuid(),
    contractNumber: optionalText(100),
    billedRooms: z
      .number()
      .int()
      .min(1, 'Počet účtovaných pokojů musí být alespoň 1.')
      .max(100_000),
    /** null = the default price list of the currency; "0.00" is an explicit price. */
    ownPricePerRoomMonth: billingPriceSchema.nullable(),
    currency: currencySchema,
    paymentTermsDays: z.number().int().min(0).max(365),
    billingTiming: billingTimingSchema,
    validFrom: isoDateSchema,
    validTo: isoDateSchema.nullable(),
    reason: reasonSchema,
  })
  .refine((t) => t.validTo === null || t.validTo >= t.validFrom, {
    message: 'Platnost do nesmí být před platností od.',
    path: ['validTo'],
  });
export type BillingAgreementTerms = z.infer<typeof billingAgreementTermsSchema>;

export const createBillingAgreementSchema = z.object({
  requestId: z.uuid(),
  hotelId: z.uuid(),
  terms: billingAgreementTermsSchema,
});
export type CreateBillingAgreementRequest = z.infer<typeof createBillingAgreementSchema>;

export const newBillingAgreementVersionSchema = z.object({
  requestId: z.uuid(),
  /** The agreement's newest revision the form was loaded from (`versions[0].revision`). */
  expectedRevision: expectedVersionSchema,
  terms: billingAgreementTermsSchema,
});
export type NewBillingAgreementVersionRequest = z.infer<typeof newBillingAgreementVersionSchema>;

/**
 * An explicit restore of a fenced payer's portal operations on the agreement's hotel (v6 §1): a
 * terms revision of intent RESTORE, committed in Finance, naming fences of this agreement's
 * transfers of that payer. The payer's terms must be in effect today. Operations return only with
 * a new check of a grant after it.
 */
export const billingRestoreRequestSchema = z.strictObject({
  requestId: z.uuid(),
  payerCustomerId: z.uuid(),
  fenceIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'each fence once'),
  reason: reasonSchema,
});
export type BillingRestoreRequest = z.infer<typeof billingRestoreRequestSchema>;

export const billingRestoreResultSchema = z.object({
  termsRevision: z.number().int(),
  fenceIds: z.array(z.uuid()),
  /** The core accepted the resolution (false: committed in Finance, to be sent again). */
  sent: z.boolean(),
});
export type BillingRestoreResult = z.infer<typeof billingRestoreResultSchema>;

export const billingAgreementVersionSchema = z.object({
  id: z.uuid(),
  /** Unique, in commit order: of two versions effective the same month the higher one applies. */
  revision: z.number().int(),
  effectiveFrom: billingMonthSchema,
  customer: z.object({ id: z.uuid(), code: z.string() }),
  contractNumber: z.string().nullable(),
  billedRooms: z.number().int(),
  ownPricePerRoomMonth: z.string().nullable(),
  currency: z.string(),
  paymentTermsDays: z.number().int(),
  billingTiming: billingTimingSchema,
  validFrom: isoDateSchema,
  validTo: isoDateSchema.nullable(),
  reason: z.string(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});
export type BillingAgreementVersion = z.infer<typeof billingAgreementVersionSchema>;

export const billingAgreementSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  /** The core hotel (id) with its code and name as of the agreement's creation. */
  hotel: z.object({ id: z.uuid(), code: z.string(), name: z.string() }),
  createdAt: z.iso.datetime(),
  createdByName: z.string(),
});
export type BillingAgreement = z.infer<typeof billingAgreementSchema>;

/**
 * A change that takes the hotel from its payer, reserved and not settled yet (v6, #148): the old
 * payer's portal operations are being fenced. It is finished (the same terms) or abandoned; until
 * then no other terms change of the agreement is accepted.
 */
export const billingPendingTransferSchema = z.object({
  termsRevision: z.number().int(),
  leavingPayer: z.object({ id: z.uuid(), code: z.string() }),
  fenceEndsOn: isoDateSchema,
  reason: z.string(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});
export type BillingPendingTransfer = z.infer<typeof billingPendingTransferSchema>;

export const billingAgreementDetailSchema = billingAgreementSchema.extend({
  /** Every version, newest revision first. */
  versions: z.array(billingAgreementVersionSchema),
  pendingTransfer: billingPendingTransferSchema.nullable(),
});
export type BillingAgreementDetail = z.infer<typeof billingAgreementDetailSchema>;

// --- terms effective for a month (read only; no amounts) ------------------------------------

export const effectiveTermsQuerySchema = z.object({
  month: billingMonthSchema,
  /** Reconstruct the state as it was known at this moment (default: now). */
  asOf: z.iso.datetime().optional(),
});
export type EffectiveTermsQuery = z.infer<typeof effectiveTermsQuerySchema>;

/**
 * Why the terms of a month are not complete. They are listed for completion — a hotel is never
 * skipped silently and nothing is guessed (doc 040 §4).
 */
export const BILLING_GAPS = [
  'NO_EFFECTIVE_VERSION',
  'PRICE_MISSING',
  'PARTIAL_PERIOD_RULE_MISSING',
  'CUSTOMER_LANGUAGE_MISSING',
] as const;
export const billingGapSchema = z.enum(BILLING_GAPS);
export type BillingGap = z.infer<typeof billingGapSchema>;

export const effectiveTermsSchema = z.object({
  agreement: billingAgreementSchema,
  /** IN_EFFECT: the agreement covers the month (fully or partly); NOT_IN_EFFECT: outside its validity. */
  status: z.enum(['IN_EFFECT', 'NOT_IN_EFFECT']),
  version: billingAgreementVersionSchema.nullable(),
  customer: billingCustomerVersionSchema.extend({ id: z.uuid(), code: z.string() }).nullable(),
  price: z.object({
    source: z.enum(['OWN', 'DEFAULT', 'MISSING']),
    perRoomMonth: z.string().nullable(),
    priceListVersionId: z.uuid().nullable(),
  }),
  gaps: z.array(billingGapSchema),
});
export type EffectiveTerms = z.infer<typeof effectiveTermsSchema>;

export const effectiveTermsPageSchema = z.object({
  month: billingMonthSchema,
  asOf: z.iso.datetime(),
  items: z.array(effectiveTermsSchema),
});
export type EffectiveTermsPage = z.infer<typeof effectiveTermsPageSchema>;

/**
 * GET /api/admin/finance/billing/agreements/by-hotel/:hotelId (doc 044 U2): what applies to one hotel
 * in the current month (Prague), from the same computation as `effective`. `terms` null: no agreement.
 */
export const hotelBillingTermsSchema = z.object({
  month: billingMonthSchema,
  asOf: z.iso.datetime(),
  terms: effectiveTermsSchema.nullable(),
});
export type HotelBillingTerms = z.infer<typeof hotelBillingTermsSchema>;

// --- the core's contract: hotels (read only) ---------------------------------------------------

export const financeContractHotelSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable(),
  postalCode: z.string(),
  city: z.string(),
  countryCode: z.string(),
  /**
   * The site that serves the hotel (its code) — for Finance's transport routes (ADR 0051).
   * Optional: an older core does not send it.
   */
  fulfillmentSiteCode: z.string().optional(),
});
export type FinanceContractHotel = z.infer<typeof financeContractHotelSchema>;

export const financeHotelLookupSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(500),
});

/**
 * The settings of the monthly invoicing run (owner 2026-11-02, doc 040 §11 and §13): the day an
 * invoice is issued and which month it bills, relative to the month it is issued in, per the
 * agreement's billing timing. Never a default — without a version the planned run is blocked. The
 * due date is the agreement's payment terms. The newest revision applies.
 */
export const ADVANCE_BILLED_MONTHS = ['ISSUE_MONTH', 'NEXT_MONTH'] as const;
export const ARREARS_BILLED_MONTHS = ['PREVIOUS_MONTH', 'ISSUE_MONTH'] as const;
export const billingRunSettingsSchema = z.object({
  revision: z.number().int(),
  issueDay: z.number().int().min(1).max(28),
  advanceBilledMonth: z.enum(ADVANCE_BILLED_MONTHS),
  arrearsBilledMonth: z.enum(ARREARS_BILLED_MONTHS),
  reason: z.string(),
  recordedAt: z.iso.datetime(),
  recordedByName: z.string(),
});
export type BillingRunSettings = z.infer<typeof billingRunSettingsSchema>;

/** GET /api/admin/finance/billing/run-settings: the newest version (null = none yet) and history. */
export const billingRunSettingsPageSchema = z.object({
  current: billingRunSettingsSchema.nullable(),
  versions: z.array(billingRunSettingsSchema),
});
export type BillingRunSettingsPage = z.infer<typeof billingRunSettingsPageSchema>;

/** POST /api/admin/finance/billing/run-settings: a new version, made from the one the form saw. */
export const newBillingRunSettingsSchema = z.strictObject({
  requestId: z.uuid(),
  /** The newest revision the form saw; null = none existed yet. */
  expectedRevision: z.number().int().min(1).nullable(),
  issueDay: z.number().int().min(1, 'Den 1–28.').max(28, 'Den 1–28.'),
  advanceBilledMonth: z.enum(ADVANCE_BILLED_MONTHS),
  arrearsBilledMonth: z.enum(ARREARS_BILLED_MONTHS),
  reason: reasonSchema,
});
export type NewBillingRunSettingsRequest = z.infer<typeof newBillingRunSettingsSchema>;
