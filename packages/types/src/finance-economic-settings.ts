import { z } from 'zod';
import {
  OFFER_ESTIMATE_RULES,
  OFFER_VALUE_STATES,
  offerProgramCodeSchema,
  offerProgramSchema,
  type OfferEstimateKey,
} from './finance-offer-quote.js';
import { isoDateSchema } from './procurement.js';

/**
 * Finance → Nastavení → Ekonomika (owner 2026-12-21, ADR 0052 revision 3 "P0b"): the inputs of
 * Kalkulace nabídky set ONCE in the administration — append-only versions with the day they apply
 * from, unit and currency, source, note and state (CONFIRMED, ESTIMATED, MEASURED). The calculation
 * reads the version in force; a value typed in the calculation itself overrides it for that preview
 * only. Missing is never 0. finance:cost_rates_read to read, finance:cost_rates_manage to record.
 *
 * Nothing here is a second price of something another setting owns: the central overhead stays in
 * Nákladové sazby (shown with a link), transport in Dopravní sazby/trasy; a bottle, pump or label
 * may LINK to its catalogue component's COMPONENT_PIECE rate instead of a value of its own, and a
 * programme's recipe has ONE fill price — its own or the link to its product's FILL_LITRE rate.
 */
export const ECONOMIC_SETTING_GROUPS = ['bottles', 'ops', 'equipment', 'commercial'] as const;
export type EconomicSettingGroup = (typeof ECONOMIC_SETTING_GROUPS)[number];

type SettingMeta = {
  group: EconomicSettingGroup;
  label: string;
  unit: string;
  /** The currency of an amount (CZK), null for counts, shares and rates. */
  currency: 'CZK' | null;
  /** May link to a catalogue component's COMPONENT_PIECE rate instead of a value of its own. */
  link?: true;
};

/** The catalogue of settings (the order of the screen). Their ranges are OFFER_ESTIMATE_RULES. */
export const ECONOMIC_SETTINGS = {
  bottleMl: { group: 'bottles', label: 'Objem lahve', unit: 'ml', currency: null },
  residualPercent: {
    group: 'bottles',
    label: 'Nevyužitelný zbytek v lahvi',
    unit: '%',
    currency: null,
  },
  fillLossPercent: { group: 'bottles', label: 'Ztráty při plnění', unit: '%', currency: null },
  crateCapacity: { group: 'bottles', label: 'Kapacita přepravky', unit: 'lahví', currency: null },
  crateRoundsInCirculation: {
    group: 'bottles',
    label: 'Přepravek v oběhu na jednu expedici',
    unit: '×',
    currency: null,
  },
  setsInCirculation: { group: 'bottles', label: 'Sad lahví v oběhu', unit: 'sad', currency: null },
  labourPerExchangeCzk: {
    group: 'ops',
    label: 'Práce na výměnu (souhrnná sazba, metoda A)',
    unit: 'Kč/výměna',
    currency: 'CZK',
  },
  washingTechPerExchangeCzk: {
    group: 'ops',
    label: 'Mytí – technologie bez práce',
    unit: 'Kč/výměna',
    currency: 'CZK',
  },
  damagePerExchangeCzk: {
    group: 'ops',
    label: 'Poškození a ztráty',
    unit: 'Kč/výměna',
    currency: 'CZK',
  },
  otherOpsPerRoomMonthCzk: {
    group: 'ops',
    label: 'Ostatní provoz na pokoj',
    unit: 'Kč/pokoj/měsíc',
    currency: 'CZK',
  },
  inboundFreightPerRoomMonthCzk: {
    group: 'ops',
    label: 'Příchozí doprava na pokoj',
    unit: 'Kč/pokoj/měsíc',
    currency: 'CZK',
  },
  hotelFixedMonthCzk: {
    group: 'ops',
    label: 'Fixní režie hotelu',
    unit: 'Kč/hotel/měsíc',
    currency: 'CZK',
  },
  bottleCzk: {
    group: 'equipment',
    label: 'Vratná lahev',
    unit: 'Kč/ks',
    currency: 'CZK',
    link: true,
  },
  pumpCzk: { group: 'equipment', label: 'Pumpička', unit: 'Kč/ks', currency: 'CZK', link: true },
  labelCzk: { group: 'equipment', label: 'Etiketa', unit: 'Kč/ks', currency: 'CZK', link: true },
  crateCzk: { group: 'equipment', label: 'Vratná přepravka', unit: 'Kč/ks', currency: 'CZK' },
  holderCzk: { group: 'equipment', label: 'Zabezpečený držák', unit: 'Kč/ks', currency: 'CZK' },
  holdersPerRoom: {
    group: 'equipment',
    label: 'Držáků na pokoj (výchozí)',
    unit: 'ks/pokoj',
    currency: null,
  },
  brandingPerHotelCzk: {
    group: 'equipment',
    label: 'Branding na hotel',
    unit: 'Kč/hotel',
    currency: 'CZK',
  },
  installationPerRoomCzk: {
    group: 'equipment',
    label: 'Instalace na pokoj',
    unit: 'Kč/pokoj',
    currency: 'CZK',
  },
  paybackMonths: {
    group: 'equipment',
    label: 'Horizont rozpočítání vybavení',
    unit: 'měsíců',
    currency: null,
  },
  targetMarginPercent: {
    group: 'commercial',
    label: 'Cílová ekonomická marže',
    unit: '% z obratu',
    currency: null,
  },
  commercialReservePercent: {
    group: 'commercial',
    label: 'Obchodní rezerva',
    unit: '% z obratu',
    currency: null,
  },
  commissionPercent: {
    group: 'commercial',
    label: 'Provize z obratu',
    unit: '% z obratu',
    currency: null,
  },
  priceStep: {
    group: 'commercial',
    label: 'Cenový krok doporučené ceny',
    unit: 'v měně nabídky',
    currency: null,
  },
  fxCzkPerEur: { group: 'commercial', label: 'Kurz CZK/EUR', unit: 'Kč za 1 EUR', currency: null },
  fxCzkPerSek: { group: 'commercial', label: 'Kurz CZK/SEK', unit: 'Kč za 1 SEK', currency: null },
} as const satisfies Partial<Record<OfferEstimateKey, SettingMeta>>;
export type EconomicSettingKey = keyof typeof ECONOMIC_SETTINGS;
export const ECONOMIC_SETTING_KEYS = Object.keys(ECONOMIC_SETTINGS) as EconomicSettingKey[];
export const economicSettingKeySchema = z.enum(
  ECONOMIC_SETTING_KEYS as [EconomicSettingKey, ...EconomicSettingKey[]],
);
export const isLinkableSetting = (key: EconomicSettingKey) =>
  'link' in ECONOMIC_SETTINGS[key] && ECONOMIC_SETTINGS[key].link === true;

/** A value of a setting, checked against the calculation's own range of that input. */
export function economicSettingValueError(key: EconomicSettingKey, value: string): string | null {
  const rule = OFFER_ESTIMATE_RULES[key];
  if (!/^\d{1,13}(\.\d{1,6})?$/.test(value))
    return 'Číslo 0 nebo větší, nejvýše 6 desetinných míst.';
  if (!rule) return null;
  const n = Number(value);
  const decimals = value.split('.')[1]?.length ?? 0;
  const ok =
    (rule.gt === undefined || n > rule.gt) &&
    (rule.gte === undefined || n >= rule.gte) &&
    (rule.lt === undefined || n < rule.lt) &&
    (rule.int !== true || Number.isInteger(n)) &&
    (rule.dp === undefined || decimals <= rule.dp);
  return ok ? null : rule.message;
}

const sourceSchema = z.string().trim().min(1).max(200);
const noteSchema = z.string().trim().min(1).max(500).nullable().default(null);

export const newEconomicSettingVersionSchema = z
  .strictObject({
    requestId: z.uuid(),
    key: economicSettingKeySchema,
    /** The value itself (decimal string) … */
    value: z.string().nullable().default(null),
    /** … or, for a bottle, pump or label, the catalogue component whose rate is used. */
    costRateSubject: z.string().trim().min(1).max(80).nullable().default(null),
    status: z.enum(OFFER_VALUE_STATES),
    /** The first day it applies (Europe/Prague calendar day). */
    effectiveFrom: isoDateSchema,
    source: sourceSchema,
    note: noteSchema,
    /** The newest revision of this key × day the user saw; null = none (concurrency). */
    expectedRevision: z.number().int().min(1).nullable(),
  })
  .superRefine((r, ctx) => {
    if ((r.value === null) === (r.costRateSubject === null))
      ctx.addIssue({
        code: 'custom',
        path: ['value'],
        message: 'Zadejte hodnotu, nebo vazbu na sazbu – právě jedno.',
      });
    if (r.costRateSubject !== null && !isLinkableSetting(r.key))
      ctx.addIssue({
        code: 'custom',
        path: ['costRateSubject'],
        message: 'Vazbu na sazbu komponenty lze zadat jen u lahve, pumpičky a etikety.',
      });
    if (r.value !== null) {
      const error = economicSettingValueError(r.key, r.value);
      if (error) ctx.addIssue({ code: 'custom', path: ['value'], message: error });
    }
  });
export type NewEconomicSettingVersionRequest = z.infer<typeof newEconomicSettingVersionSchema>;

export const economicSettingVersionSchema = z.object({
  id: z.uuid(),
  revision: z.number().int(),
  key: economicSettingKeySchema,
  value: z.string().nullable(),
  costRateSubject: z.string().nullable(),
  unit: z.string(),
  currency: z.string().nullable(),
  status: z.enum(OFFER_VALUE_STATES),
  effectiveFrom: isoDateSchema,
  source: z.string(),
  note: z.string().nullable(),
  recordedAt: z.iso.datetime({ offset: true }),
  recordedByName: z.string(),
});
export type EconomicSettingVersion = z.infer<typeof economicSettingVersionSchema>;

/**
 * A setting on the day: the version in force and the value it resolves to. A linked one resolves
 * to the component's COMPONENT_PIECE rate in force (null = that rate is missing — never 0).
 */
export const economicSettingRowSchema = z.object({
  key: economicSettingKeySchema,
  group: z.enum(ECONOMIC_SETTING_GROUPS),
  label: z.string(),
  unit: z.string(),
  currency: z.string().nullable(),
  linkable: z.boolean(),
  status: z.enum(['SET', 'MISSING']),
  current: economicSettingVersionSchema.nullable(),
  /** The value the calculation uses today; null = missing (also a link to a missing rate). */
  resolved: z.string().nullable(),
  /** Where a linked value comes from (Nákladové sazby), with a link. */
  linkedRate: z
    .object({ subjectName: z.string(), amount: z.string().nullable(), href: z.string() })
    .nullable(),
  upcoming: economicSettingVersionSchema.nullable(),
  history: z.array(economicSettingVersionSchema),
});
export type EconomicSettingRow = z.infer<typeof economicSettingRowSchema>;

/** A programme as stored: ONE price per recipe — its own, or the link to FILL_LITRE (not both). */
export const economicProgramSchema = offerProgramSchema.superRefine((p, ctx) => {
  p.recipes.forEach((r, i) => {
    if (r.price && r.catalogProductCode)
      ctx.addIssue({
        code: 'custom',
        path: ['recipes', i],
        message: `Receptura ${r.ref}: jedna cena náplně – vlastní, nebo vazba na sazbu produktu, ne obojí.`,
      });
  });
});

export const newOfferProgramVersionSchema = z.strictObject({
  requestId: z.uuid(),
  program: economicProgramSchema,
  effectiveFrom: isoDateSchema,
  source: sourceSchema,
  note: noteSchema,
  /** The newest revision of this programme × day the user saw; null = none (concurrency). */
  expectedRevision: z.number().int().min(1).nullable(),
});
export type NewOfferProgramVersionRequest = z.infer<typeof newOfferProgramVersionSchema>;

export const offerProgramVersionSchema = z.object({
  id: z.uuid(),
  revision: z.number().int(),
  program: offerProgramSchema,
  effectiveFrom: isoDateSchema,
  source: z.string(),
  note: z.string().nullable(),
  recordedAt: z.iso.datetime({ offset: true }),
  recordedByName: z.string(),
});
export type OfferProgramVersion = z.infer<typeof offerProgramVersionSchema>;

export const offerProgramRowSchema = z.object({
  code: offerProgramCodeSchema,
  current: offerProgramVersionSchema.nullable(),
  upcoming: offerProgramVersionSchema.nullable(),
  history: z.array(offerProgramVersionSchema),
});
export type OfferProgramRow = z.infer<typeof offerProgramRowSchema>;

export const economicSettingsOverviewSchema = z.object({
  /** The calendar day (Europe/Prague) the overview resolves for. */
  day: isoDateSchema,
  rows: z.array(economicSettingRowSchema),
  missing: z.int().min(0),
  programs: z.array(offerProgramRowSchema),
  /** Owned by Nákladové sazby, shown here only (never a second value). */
  centralOverhead: z.object({ amount: z.string(), items: z.int().min(0), href: z.string() }),
  /** Catalogue subjects a recipe or an equipment item may link to (names only, never a price). */
  products: z.array(z.object({ code: z.string(), name: z.string() })),
  components: z.array(z.object({ code: z.string(), name: z.string() })),
});
export type EconomicSettingsOverview = z.infer<typeof economicSettingsOverviewSchema>;
