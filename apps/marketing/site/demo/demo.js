// AYVO digital bottle passport — illustrative demo (/demo/). Progressive enhancement only: the
// page is complete in English without it. The language is chosen from the browser's preferred
// languages (Czech → Czech, anything else → English) and can be switched by hand. Nothing is
// stored, sent or tracked.
(() => {
  const TEXT = {
    en: {
      flag: 'Illustrative demo data',
      language: 'Language',
      photoAlt: 'Product photo: AYVO Shampoo and AYVO Body Wash bottles in a wall holder',
      kicker: 'Digital bottle passport',
      title: 'This bottle has a story.',
      lead: 'This bottle is not thrown away. After use it travels back to AYVO, is identified, washed and filled again for its next stay.',
      counter: 'Completed reuse cycles',
      counterNote:
        'A cycle counts only when the returned bottle has been individually identified by AYVO.',
      stepsTitle: 'One cycle, four steps',
      step1: 'Filled',
      step2: 'Delivered to the hotel',
      step3: 'Returned & identified',
      step4: 'Washed & refilled',
      historyTitle: "This bottle's history",
      historyNote: 'Illustrative demo data, based on a synthetic test run — not a real bottle.',
      evStart: 'Labelled and placed into a crate',
      cycle1: 'Cycle 1',
      cycle2: 'Cycle 2',
      cycle3: 'Cycle 3',
      evFilled: 'Filled',
      evDelivered: 'Delivered to the hotel',
      evReturned: 'Returned & identified — cycle completed',
      evWashed: 'Washed and placed into a crate again',
      evNext: 'Waiting to be washed',
      historyScope:
        "The three cycles and this timeline are an illustrative extension for the demo. A real public passport shows the bottle's real number of completed cycles and its code, as today's passport allows.",
      qrTitle: 'QR code of this demo',
      qrAlt: 'QR code that opens https://ayvo.co/demo/',
      qrNote:
        'Opens this demo page, ayvo.co/demo/ — not the passport of a real bottle. The code printed on the label in the product photo is part of the photo only.',
      qrPng: 'Download PNG',
      qrSvg: 'Download SVG',
      aboutTitle: 'About this demo',
      about:
        'Every real AYVO bottle has its own QR code that opens its own passport. This page only shows how a passport looks. Its data are illustrative and belong to no real bottle, hotel or guest.',
      home: 'ayvo.co',
    },
    cs: {
      flag: 'Ilustrativní ukázková data',
      language: 'Jazyk',
      photoAlt: 'Produktová fotografie: lahve AYVO Shampoo a AYVO Body Wash v nástěnném držáku',
      kicker: 'Digitální pas lahve',
      title: 'Tahle lahev má svůj příběh.',
      lead: 'Tahle lahev nekončí v odpadu. Po použití se vrací do AYVO, kde ji jednotlivě identifikujeme, umyjeme a znovu naplníme pro další pobyt.',
      counter: 'Dokončené cykly použití',
      counterNote: 'Cyklus se započítá, až když AYVO vrácenou lahev jednotlivě identifikuje.',
      stepsTitle: 'Jeden cyklus, čtyři kroky',
      step1: 'Naplněna',
      step2: 'Doručena do hotelu',
      step3: 'Vrácena a identifikována',
      step4: 'Umyta a znovu naplněna',
      historyTitle: 'Historie této lahve',
      historyNote:
        'Ilustrativní ukázková data ze syntetického testovacího průchodu – nejde o skutečnou lahev.',
      evStart: 'Označena etiketou a vložena do bedny',
      cycle1: 'Cyklus 1',
      cycle2: 'Cyklus 2',
      cycle3: 'Cyklus 3',
      evFilled: 'Naplněna',
      evDelivered: 'Doručena do hotelu',
      evReturned: 'Vrácena a identifikována – cyklus dokončen',
      evWashed: 'Umyta a znovu vložena do bedny',
      evNext: 'Čeká na umytí',
      historyScope:
        'Tři cykly a tato časová osa jsou ilustrativní rozšíření pro ukázku. Skutečný veřejný pas ukáže skutečný počet dokončených cyklů a kód lahve, jak to dnešní pas umožňuje.',
      qrTitle: 'QR kód této ukázky',
      qrAlt: 'QR kód, který otevře https://ayvo.co/demo/',
      qrNote:
        'Otevře tuto ukázkovou stránku ayvo.co/demo/ – nejde o pas skutečné lahve. Kód vytištěný na etiketě na fotografii je jen součástí fotografie.',
      qrPng: 'Stáhnout PNG',
      qrSvg: 'Stáhnout SVG',
      aboutTitle: 'O této ukázce',
      about:
        'Každá skutečná lahev AYVO má vlastní QR kód, který otevře její vlastní pas. Tato stránka jen ukazuje, jak pas vypadá. Její údaje jsou ilustrativní a nepatří žádné skutečné lahvi, hotelu ani hostovi.',
      home: 'ayvo.co',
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
