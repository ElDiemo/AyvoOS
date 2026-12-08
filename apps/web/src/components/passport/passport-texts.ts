/**
 * Texts of the public bottle passport (`/q/<token>`, publicly `https://<QR host>/<token>`). English
 * is the default; Czech is chosen from the browser's Accept-Language or by the visitor's switch.
 * The page shows only the public DTO (bottle code, completed reuse cycles — ADR 0011): no product,
 * hotel, history or CO2e value (doc 011) — those rows say "not available yet".
 */
export const PASSPORT_LANGUAGES = ['en', 'cs'] as const;
export type PassportLanguage = (typeof PASSPORT_LANGUAGES)[number];

export interface PassportTexts {
  /** Label of the language switch (a group of two buttons). */
  languageSwitch: string;
  eyebrow: string;
  /** The one short title line, from the completed reuse cycles of the DTO (0, 1, plural). */
  headline: (cycles: number) => string;
  /** Alt text and caption of the generic bottle illustration (no product / SKU is claimed). */
  visualAlt: string;
  visualCaption: string;
  cyclesLabel: string;
  statusLabel: string;
  placeLabel: string;
  co2Label: string;
  codeLabel: string;
  /** A value the public contract does not provide (yet): status, hotel, CO2e. */
  unavailable: string;
}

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
    visualAlt: 'Illustration of a reusable AYVO bottle (not a specific product)',
    visualCaption: 'Illustration',
    cyclesLabel: 'Completed reuse cycles',
    statusLabel: 'Last confirmed status',
    placeLabel: 'Last confirmed hotel',
    co2Label: 'CO₂e comparison',
    codeLabel: 'Bottle code',
    unavailable: 'Not available yet',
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
    visualAlt: 'Ilustrace vratné lahve AYVO (nejde o konkrétní produkt)',
    visualCaption: 'Ilustrace',
    cyclesLabel: 'Dokončené cykly použití',
    statusLabel: 'Poslední potvrzený stav',
    placeLabel: 'Poslední potvrzený hotel',
    co2Label: 'Srovnání emisí CO₂e',
    codeLabel: 'Kód lahve',
    unavailable: 'Zatím nedostupné',
  },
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
  }
  return 'en';
}
