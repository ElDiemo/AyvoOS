/**
 * Texts of the public bottle passport (`/q/<token>`, publicly `https://<QR host>/<token>`). English
 * is the default; Czech is chosen from the browser's Accept-Language or by the visitor's switch.
 * The page shows only the public DTO (bottle code, completed reuse cycles — ADR 0011): no product,
 * hotel, history or CO2e statement (doc 011).
 */
export const PASSPORT_LANGUAGES = ['en', 'cs'] as const;
export type PassportLanguage = (typeof PASSPORT_LANGUAGES)[number];

export interface PassportTexts {
  /** Label of the language switch (a group of two buttons). */
  languageSwitch: string;
  eyebrow: string;
  headline: string;
  intro: string;
  cyclesLabel: string;
  codeLabel: string;
  circulationTitle: string;
  steps: readonly [string, string, string, string];
  countingTitle: string;
  counting: string;
}

export const passportTexts: Record<PassportLanguage, PassportTexts> = {
  en: {
    languageSwitch: 'Language',
    eyebrow: 'Reusable AYVO bottle',
    headline: 'This bottle has a story.',
    intro:
      'It is not made for a single use. It circulates: filled, delivered to a hotel, returned, washed and refilled.',
    cyclesLabel: 'Completed reuse cycles',
    codeLabel: 'Bottle code',
    circulationTitle: 'The circulation',
    steps: ['Filled', 'Delivered to the hotel', 'Returned & identified', 'Washed & refilled'],
    countingTitle: 'How a cycle is counted',
    counting:
      'A cycle counts only when the bottle has come back and AYVO has identified it individually. Filling or delivery alone does not count.',
  },
  cs: {
    languageSwitch: 'Jazyk',
    eyebrow: 'Vratná lahev AYVO',
    headline: 'Tahle lahev má svůj příběh.',
    intro:
      'Není určená k jedinému použití. Koluje: naplní se, doručí do hotelu, vrátí se, umyje a znovu naplní.',
    cyclesLabel: 'Dokončené cykly použití',
    codeLabel: 'Kód lahve',
    circulationTitle: 'Oběh lahve',
    steps: ['Naplněna', 'Doručena do hotelu', 'Vrácena a identifikována', 'Umyta a znovu naplněna'],
    countingTitle: 'Jak se cyklus počítá',
    counting:
      'Cyklus se započítá, až když se lahev vrátí a AYVO ji jednotlivě identifikuje. Samotné naplnění nebo doručení se nepočítá.',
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
