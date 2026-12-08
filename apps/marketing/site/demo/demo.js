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
      title: 'Three journeys. One bottle.',
      visualAlt: 'Illustration of a reusable AYVO bottle (not a specific product)',
      visualCaption: 'Illustration',
      inviteLead: 'You’re part of this bottle’s reuse journey.',
      inviteText:
        'Your stay is one stop along the way. When the bottle is empty, your hotel sends it back to AYVO. We wash and refill it for future guests.',
      counter: 'Completed reuse cycles',
      statusLabel: 'Last confirmed status',
      placeLabel: 'Last confirmed hotel',
      co2Label: 'CO₂e comparison',
      codeLabel: 'Bottle code',
      unavailable: 'Not available yet',
      co2Pending: 'Impact to be quantified with pilot data',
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
      // Demo only: the small example label and the example status / hotel.
      flag: 'Example – illustrative data',
      exampleStatus: 'In a hotel',
      exampleHotel: 'Hotel Aurora (example)',
    },
    cs: {
      language: 'Jazyk',
      eyebrow: 'Vratná lahev AYVO',
      title: 'Tři oběhy. Pořád stejná lahev.',
      visualAlt: 'Ilustrace vratné lahve AYVO (nejde o konkrétní produkt)',
      visualCaption: 'Ilustrace',
      inviteLead: 'I váš pobyt je součástí příběhu téhle lahve.',
      inviteText:
        'Když se vyprázdní, hotel ji vrátí do AYVO. Umyjeme ji a znovu naplníme pro další hosty.',
      counter: 'Dokončené cykly použití',
      statusLabel: 'Poslední potvrzený stav',
      placeLabel: 'Poslední potvrzený hotel',
      co2Label: 'Srovnání emisí CO₂e',
      codeLabel: 'Kód lahve',
      unavailable: 'Zatím nedostupné',
      co2Pending: 'Dopad vyčíslíme s daty z pilotu',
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
      flag: 'Ukázková data',
      exampleStatus: 'V hotelu',
      exampleHotel: 'Hotel Aurora (ukázka)',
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
        ? 'AYVO Body Wash – digitální pas lahve (ilustrativní ukázka)'
        : 'AYVO Body Wash – digital bottle passport (illustrative demo)';
  };

  for (const b of document.querySelectorAll('[data-set-lang]'))
    b.addEventListener('click', () => apply(b.dataset.setLang));
  apply(detect());
})();
