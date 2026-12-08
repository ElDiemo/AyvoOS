// AYVO digital bottle passport — illustrative demo (/demo/). Progressive enhancement only: the
// page is complete in English without it. The passport texts are those of the real public
// passport (apps/web components/passport/passport-texts.ts). The language is chosen from the browser's preferred
// languages (Czech → Czech, anything else → English) and can be switched by hand. Nothing is
// stored, sent or tracked.
(() => {
  const TEXT = {
    en: {
      // The labels are the real passport's (apps/web components/passport/passport-texts.ts).
      language: 'Language',
      eyebrow: 'Reusable AYVO bottle',
      title: 'This bottle has a story.',
      visualAlt: 'Illustration of a reusable AYVO bottle (not a specific product)',
      visualCaption: 'Illustration',
      counter: 'Completed reuse cycles',
      statusLabel: 'Last confirmed status',
      placeLabel: 'Last confirmed hotel',
      co2Label: 'Estimated CO₂e saving',
      codeLabel: 'Bottle code',
      unavailable: 'Not available yet',
      // Demo only: the flag, the marked illustrative values.
      flag: 'Illustrative demo data',
      statusValue: 'In a hotel',
      demoChip: 'Demo',
      fictitiousChip: 'Fictitious',
    },
    cs: {
      language: 'Jazyk',
      eyebrow: 'Vratná lahev AYVO',
      title: 'Tahle lahev má svůj příběh.',
      visualAlt: 'Ilustrace vratné lahve AYVO (nejde o konkrétní produkt)',
      visualCaption: 'Ilustrace',
      counter: 'Dokončené cykly použití',
      statusLabel: 'Poslední potvrzený stav',
      placeLabel: 'Poslední potvrzený hotel',
      co2Label: 'Odhad úspory CO₂e',
      codeLabel: 'Kód lahve',
      unavailable: 'Zatím nedostupné',
      flag: 'Ilustrativní ukázková data',
      statusValue: 'V hotelu',
      demoChip: 'Ukázka',
      fictitiousChip: 'Fiktivní',
    },
  };

  /** Czech for a Czech preference, English for everything else (the fallback). */
  const detect = () => {
    const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
    for (const p of prefs) {
      const code = String(p).toLowerCase().split('-')[0];
      if (code === 'cs') return 'cs';
      if (code === 'en') return 'en';
    }
    return 'en';
  };

  const apply = (lang) => {
    const t = TEXT[lang] ?? TEXT.en;
    document.documentElement.lang = lang in TEXT ? lang : 'en';
    for (const el of document.querySelectorAll('[data-i18n]')) {
      const v = t[el.dataset.i18n];
      if (v !== undefined) el.textContent = v;
    }
    for (const el of document.querySelectorAll('[data-i18n-alt]')) {
      const v = t[el.dataset.i18nAlt];
      if (v !== undefined) el.setAttribute('alt', v);
    }
    for (const el of document.querySelectorAll('[data-i18n-label]')) {
      const v = t[el.dataset.i18nLabel];
      if (v !== undefined) el.setAttribute('aria-label', v);
    }
    for (const b of document.querySelectorAll('[data-set-lang]'))
      b.setAttribute('aria-pressed', String(b.dataset.setLang === document.documentElement.lang));
    document.title =
      document.documentElement.lang === 'cs'
        ? 'AYVO – Tahle lahev má svůj příběh (ilustrativní ukázka)'
        : 'AYVO – This bottle has a story (illustrative demo)';
  };

  for (const b of document.querySelectorAll('[data-set-lang]'))
    b.addEventListener('click', () => apply(b.dataset.setLang));
  apply(detect());
})();
