import { euPassportTexts } from './passport-texts-eu';

/**
 * Texts of the public bottle passport (`/q/<token>`, publicly `https://<QR host>/<token>`). English
 * is the default; another of the 13 European languages is chosen from the browser's
 * Accept-Language or by the visitor's switch.
 * The page shows only the public DTO (bottle code, completed reuse cycles — ADR 0011): no product,
 * hotel, history or CO2e value (doc 011) — those rows say "not available yet".
 */
export const PASSPORT_LANGUAGES = [
  'en',
  'cs',
  'de',
  'fr',
  'es',
  'it',
  'pl',
  'nl',
  'sv',
  'da',
  'nb',
  'pt',
  'fi',
] as const;
export type PassportLanguage = (typeof PASSPORT_LANGUAGES)[number];

/** How each language appears in the switch: its short code and its own name. */
export const LANGUAGE_LABELS: Record<PassportLanguage, { code: string; name: string }> = {
  en: { code: 'EN', name: 'English' },
  cs: { code: 'CZ', name: 'Čeština' },
  de: { code: 'DE', name: 'Deutsch' },
  fr: { code: 'FR', name: 'Français' },
  es: { code: 'ES', name: 'Español' },
  it: { code: 'IT', name: 'Italiano' },
  pl: { code: 'PL', name: 'Polski' },
  nl: { code: 'NL', name: 'Nederlands' },
  sv: { code: 'SV', name: 'Svenska' },
  da: { code: 'DA', name: 'Dansk' },
  nb: { code: 'NO', name: 'Norsk' },
  pt: { code: 'PT', name: 'Português' },
  fi: { code: 'FI', name: 'Suomi' },
};

/** Browser language subtags that mean one of ours (Norwegian: no / nb / nn → nb). */
// A Map, not an object literal: a subtag such as "constructor" or "__proto__" must never resolve
// to an inherited property (review of #235).
const ALIASES: ReadonlyMap<string, PassportLanguage> = new Map([
  ['no', 'nb'],
  ['nn', 'nb'],
]);

export interface PassportTexts {
  /** Label of the language switch. */
  languageSwitch: string;
  eyebrow: string;
  /** The one short title line, from the completed reuse cycles of the DTO (0, 1, plural). */
  headline: (cycles: number) => string;
  /** Alt text and caption of the generic bottle illustration (no product / SKU is claimed). */
  /** The invitation under the title line (owner 2026-12-08), the same as on /demo/. */
  inviteLead: string;
  inviteText: string;
  visualAlt: string;
  /** Alt text of an approved product photo. */
  photoAlt: (product: string, volume: string) => string;
  visualCaption: string;
  cyclesLabel: string;
  statusLabel: string;
  placeLabel: string;
  co2Label: string;
  codeLabel: string;
  /** A value the public contract does not provide (yet): status, hotel. */
  unavailable: string;
  /** CO2e: no figure until measured pilot data and an approved calculation exist. */
  co2Pending: string;
  /** What the CO2e comparison covers (as on /demo/). */
  co2Scope: string;
  methodTitle: string;
  methodText: string;
  methodBasis: string;
  methodWri: string;
  methodContext: string;
  methodStudy: string;
  methodStudyNote: string;
  methodPilot: string;
}

/** The method sources (plain links; the same as on the marketing example /demo/). */
export const METHOD_SOURCES = {
  wri: 'https://www.wri.org/research/estimating-and-reporting-comparative-emissions-impacts-products',
  study: 'https://pub.epsilon.slu.se/25276/1/obersteiner_g_et_al_210908.pdf',
} as const;

/*
 * The same labels, order and "not available" handling as the illustrative demo of the marketing
 * site (apps/marketing/site/demo/): one passport design. Status, hotel and CO2e are not in the
 * public contract (doc 011; CO2e needs an approved methodology), so they show `unavailable`.
 */
/** Small counts as words at the start of the title line; larger ones as digits. */
const EN_NUMBERS: Record<number, string> = {
  2: 'Two',
  3: 'Three',
  4: 'Four',
  5: 'Five',
  6: 'Six',
  7: 'Seven',
  8: 'Eight',
  9: 'Nine',
  10: 'Ten',
};
const CS_NUMBERS: Record<number, string> = {
  2: 'Dva',
  3: 'Tři',
  4: 'Čtyři',
  5: 'Pět',
  6: 'Šest',
  7: 'Sedm',
  8: 'Osm',
  9: 'Devět',
  10: 'Deset',
};

export const passportTexts: Record<PassportLanguage, PassportTexts> = {
  en: {
    languageSwitch: 'Language',
    eyebrow: 'Reusable AYVO bottle',
    headline: (n) =>
      n === 0
        ? 'Made to come back. Again and again.'
        : n === 1
          ? 'One journey. One bottle.'
          : `${EN_NUMBERS[n] ?? String(n)} journeys. One bottle.`,
    inviteLead: 'You’re part of this bottle’s reuse journey.',
    inviteText:
      'Your stay is one stop along the way. When the bottle is empty, your hotel sends it back to AYVO. We wash and refill it for future guests.',
    visualAlt: 'Illustration of a reusable AYVO bottle (not a specific product)',
    photoAlt: (product, volume) => `${product} bottle, ${volume}`,
    visualCaption: 'Illustration',
    cyclesLabel: 'Completed reuse cycles',
    statusLabel: 'Last confirmed status',
    placeLabel: 'Last confirmed hotel',
    co2Label: 'CO₂e comparison',
    codeLabel: 'Bottle code',
    unavailable: 'Not available yet',
    co2Pending: 'To be measured in the pilot',
    co2Scope: 'Packaging · Washing · Transport',
    methodTitle: 'How we calculate impact',
    methodText:
      "We compare the emissions of the hotel's original amenity system with AYVO's for the same amount of delivered product. For AYVO we count the production of the bottle and pump once, washing, refill packaging, transport to the hotel and back, and end of life.",
    methodBasis: 'Method basis:',
    methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
    methodContext: 'Research context:',
    methodStudy: 'Obersteiner et al. – a study from Lisbon and Ponta Delgada',
    methodStudyNote: '(a different plastics system; its values are not transferred to AYVO).',
    methodPilot:
      'No figure is shown until AYVO has measured pilot data and an approved calculation.',
  },
  cs: {
    languageSwitch: 'Jazyk',
    eyebrow: 'Vratná lahev AYVO',
    headline: (n) =>
      n === 0
        ? 'Vyrobená, aby se vracela. Znovu a znovu.'
        : n === 1
          ? 'Jeden oběh. Pořád stejná lahev.'
          : `${CS_NUMBERS[n] ?? String(n)} ${n >= 2 && n <= 4 ? 'oběhy' : 'oběhů'}. Pořád stejná lahev.`,
    inviteLead: 'I váš pobyt je součástí příběhu téhle lahve.',
    inviteText:
      'Když se vyprázdní, hotel ji vrátí do AYVO. Umyjeme ji a znovu naplníme pro další hosty.',
    visualAlt: 'Ilustrace vratné lahve AYVO (nejde o konkrétní produkt)',
    photoAlt: (product, volume) => `Lahev ${product}, ${volume}`,
    visualCaption: 'Ilustrace',
    cyclesLabel: 'Dokončené cykly použití',
    statusLabel: 'Poslední potvrzený stav',
    placeLabel: 'Poslední potvrzený hotel',
    co2Label: 'Srovnání emisí CO₂e',
    codeLabel: 'Kód lahve',
    unavailable: 'Zatím nedostupné',
    co2Pending: 'Změříme v pilotu',
    co2Scope: 'Obaly · Mytí · Doprava',
    methodTitle: 'Jak počítáme dopad',
    methodText:
      'Porovnáváme emise původního systému kosmetiky v hotelu s emisemi AYVO pro stejné množství dodaného produktu. U AYVO započítáváme výrobu lahve a pumpičky jednou, mytí, obaly náplní, dopravu do hotelu a zpět a konec životnosti.',
    methodBasis: 'Základ metodiky:',
    methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
    methodContext: 'Výzkumný kontext:',
    methodStudy: 'Obersteiner a kol. – studie z Lisabonu a Ponta Delgady',
    methodStudyNote: '(jiný systém plastů; jeho hodnoty na AYVO nepřenášíme).',
    methodPilot:
      'Žádné číslo neuvádíme, dokud AYVO nemá naměřená data z pilotu a schválený výpočet.',
  },
  ...euPassportTexts,
};

/**
 * The passport language from an Accept-Language header: the visitor's most preferred supported
 * language (by q-value, then order), English for anything else, a missing or malformed header.
 */
export function passportLanguageFrom(acceptLanguage: string | null | undefined): PassportLanguage {
  if (!acceptLanguage) return 'en';
  const ranked = acceptLanguage
    .split(',')
    .slice(0, 32)
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const qParam = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
      const q = qParam === undefined ? 1 : Number(qParam.slice(2));
      const primary = tag.trim().toLowerCase().split('-')[0] ?? '';
      return { primary, q: Number.isFinite(q) ? q : 0, index };
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { primary } of ranked) {
    if ((PASSPORT_LANGUAGES as readonly string[]).includes(primary)) {
      return primary as PassportLanguage;
    }
    const alias = ALIASES.get(primary);
    if (alias) return alias;
  }
  return 'en';
}
