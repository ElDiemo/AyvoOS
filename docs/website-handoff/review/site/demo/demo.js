// AYVO digital bottle passport — illustrative demo (/demo/). Progressive enhancement only: the
// page is complete in English without it. 13 European languages with the texts of the real public
// passport (apps/web components/passport/passport-texts*.ts, the same wording); the language comes
// from the browser's preferred languages (no / nn → nb; anything else → English) and the select.
// Nothing is stored, sent or tracked.
(() => {
  /** The illustrative model bottle (apps/marketing/i18n/esg_demo_model.mjs, bottleModel – a test keeps
   *  these in sync): eight cycles, CO₂e and plastic compared with single-use packs. */
  const MODEL = {
    cycles: 8,
    co2SavedKg: 1.1536,
    co2SavedPct: 58.26262626262626,
    plasticSavedG: 346,
    packs: 66,
  };

  const TEXT = {
    en: {
      language: 'Language',
      eyebrow: 'Reusable AYVO bottle',
      title: 'Eight journeys. One bottle.',
      photoAlt: 'AYVO Hair & Body Wash bottle, 330 ml',
      inviteLead: 'You’re part of this bottle’s reuse journey.',
      inviteText:
        'Your stay is one stop along the way. When the bottle is empty, your hotel sends it back to AYVO. We wash and refill it for future guests.',
      counter: 'Completed reuse cycles',
      statusLabel: 'Last confirmed status',
      placeLabel: 'Last confirmed hotel',
      co2Label: 'CO₂e comparison',
      codeLabel: 'Bottle code',
      unavailable: 'Not available yet',
      co2Pending: 'compared with single-use packs',
      plasticLabel: 'Plastic saved',
      packsLabel: 'Single-use packs replaced',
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
        "Illustrative figures for a model bottle after eight cycles. In operation, a bottle's results are shown once enough cycles and complete calculation inputs are recorded.",
      // Demo only: the band and the example status / hotel.
      flag: 'Example – illustrative data',
      exampleStatus: 'In a hotel',
      exampleHotel: 'Hotel Aurora (example)',
    },
    cs: {
      language: 'Jazyk',
      eyebrow: 'Vratná lahev AYVO',
      title: 'Osm oběhů. Pořád stejná lahev.',
      photoAlt: 'Lahev AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'I váš pobyt je součástí příběhu téhle lahve.',
      inviteText:
        'Když se vyprázdní, hotel ji vrátí do AYVO. Umyjeme ji a znovu naplníme pro další hosty.',
      counter: 'Dokončené cykly použití',
      statusLabel: 'Poslední potvrzený stav',
      placeLabel: 'Poslední potvrzený hotel',
      co2Label: 'Srovnání emisí CO₂e',
      codeLabel: 'Kód lahve',
      unavailable: 'Zatím nedostupné',
      co2Pending: 'oproti jednorázovým balením',
      plasticLabel: 'Ušetřený plast',
      packsLabel: 'Nahrazená jednorázová balení',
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
        'Ilustrativní čísla modelové lahve po osmi obězích. V provozu se výsledky lahve zobrazí, jakmile je zaznamenán dostatek oběhů a úplné vstupy výpočtu.',
      // Demo only: the band and the example status / hotel.
      flag: 'Ukázková data',
      exampleStatus: 'V hotelu',
      exampleHotel: 'Hotel Aurora (ukázka)',
    },
    de: {
      language: 'Sprache',
      eyebrow: 'Mehrweg-Flasche von AYVO',
      title: '8 Reisen. Eine Flasche.',
      photoAlt: 'Flasche AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Sie sind Teil der Mehrweg-Reise dieser Flasche.',
      inviteText:
        'Ihr Aufenthalt ist eine Station auf diesem Weg. Wenn die Flasche leer ist, schickt Ihr Hotel sie an AYVO zurück. Wir waschen sie und füllen sie für künftige Gäste neu auf.',
      counter: 'Abgeschlossene Mehrwegzyklen',
      statusLabel: 'Zuletzt bestätigter Status',
      placeLabel: 'Zuletzt bestätigtes Hotel',
      co2Label: 'CO₂e-Vergleich',
      codeLabel: 'Flaschencode',
      unavailable: 'Noch nicht verfügbar',
      co2Pending: 'im Vergleich zu Einwegverpackungen',
      plasticLabel: 'Eingespartes Plastik',
      packsLabel: 'Ersetzte Einwegverpackungen',
      co2Scope: 'Verpackung · Waschen · Transport',
      methodTitle: 'So berechnen wir die Wirkung',
      methodText:
        'Wir vergleichen die Emissionen des bisherigen Systems des Hotels mit denen von AYVO für dieselbe Menge geliefertes Produkt. Bei AYVO zählen wir die Herstellung von Flasche und Pumpe einmal, das Waschen, die Verpackung der Nachfüllware, den Transport zum Hotel und zurück sowie das Lebensende.',
      methodBasis: 'Methodische Grundlage:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Forschungskontext:',
      methodStudy: 'Obersteiner et al. – eine Studie aus Lissabon und Ponta Delgada',
      methodStudyNote:
        '(ein anderes Kunststoffsystem; die Werte werden nicht auf AYVO übertragen).',
      methodPilot:
        'Illustrative Zahlen einer Modellflasche nach acht Umläufen. Im Betrieb werden die Ergebnisse einer Flasche angezeigt, sobald genügend Umläufe und vollständige Berechnungsdaten erfasst sind.',
      // Demo only: the band and the example status / hotel.
      flag: 'Beispiel – illustrative Daten',
      exampleStatus: 'Im Hotel',
      exampleHotel: 'Hotel Aurora (Beispiel)',
    },
    fr: {
      language: 'Langue',
      eyebrow: 'Bouteille réutilisable AYVO',
      title: '8 voyages. Une bouteille.',
      photoAlt: 'Bouteille AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Vous faites partie du voyage de réutilisation de cette bouteille.',
      inviteText:
        'Votre séjour est une étape du parcours. Une fois la bouteille vide, votre hôtel la renvoie à AYVO. Nous la lavons et la remplissons pour les prochains clients.',
      counter: 'Cycles de réutilisation terminés',
      statusLabel: 'Dernier statut confirmé',
      placeLabel: 'Dernier hôtel confirmé',
      co2Label: 'Comparaison CO₂e',
      codeLabel: 'Code de la bouteille',
      unavailable: 'Pas encore disponible',
      co2Pending: 'par rapport aux emballages à usage unique',
      plasticLabel: 'Plastique économisé',
      packsLabel: 'Emballages à usage unique remplacés',
      co2Scope: 'Emballage · Lavage · Transport',
      methodTitle: 'Comment nous calculons l’impact',
      methodText:
        'Nous comparons les émissions du système d’origine de l’hôtel à celles d’AYVO pour la même quantité de produit livré. Pour AYVO, nous comptons une seule fois la fabrication de la bouteille et de la pompe, ainsi que le lavage, l’emballage des recharges, le transport aller-retour vers l’hôtel et la fin de vie.',
      methodBasis: 'Base méthodologique :',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Contexte de recherche :',
      methodStudy: 'Obersteiner et al. – une étude menée à Lisbonne et Ponta Delgada',
      methodStudyNote:
        '(un autre système de plastiques ; ses valeurs ne sont pas transposées à AYVO).',
      methodPilot:
        "Chiffres illustratifs d'une bouteille modèle après huit cycles. En exploitation, les résultats d'une bouteille s'affichent dès que suffisamment de cycles et des données de calcul complètes sont enregistrés.",
      // Demo only: the band and the example status / hotel.
      flag: 'Exemple – données illustratives',
      exampleStatus: 'À l’hôtel',
      exampleHotel: 'Hôtel Aurora (exemple)',
    },
    es: {
      language: 'Idioma',
      eyebrow: 'Botella reutilizable AYVO',
      title: '8 viajes. Una botella.',
      photoAlt: 'Botella AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Forma parte del viaje de reutilización de esta botella.',
      inviteText:
        'Su estancia es una parada del camino. Cuando la botella se vacía, su hotel la devuelve a AYVO. La lavamos y la volvemos a llenar para futuros huéspedes.',
      counter: 'Ciclos de reutilización completados',
      statusLabel: 'Último estado confirmado',
      placeLabel: 'Último hotel confirmado',
      co2Label: 'Comparación de CO₂e',
      codeLabel: 'Código de la botella',
      unavailable: 'Aún no disponible',
      co2Pending: 'frente a los envases de un solo uso',
      plasticLabel: 'Plástico ahorrado',
      packsLabel: 'Envases de un solo uso sustituidos',
      co2Scope: 'Envases · Lavado · Transporte',
      methodTitle: 'Cómo calculamos el impacto',
      methodText:
        'Comparamos las emisiones del sistema original del hotel con las de AYVO para la misma cantidad de producto entregado. En AYVO contamos una sola vez la fabricación de la botella y la bomba, además del lavado, el envase de las recargas, el transporte de ida y vuelta al hotel y el fin de vida.',
      methodBasis: 'Base metodológica:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Contexto de investigación:',
      methodStudy: 'Obersteiner et al. – un estudio de Lisboa y Ponta Delgada',
      methodStudyNote: '(un sistema de plásticos distinto; sus valores no se trasladan a AYVO).',
      methodPilot:
        'Cifras ilustrativas de una botella modelo tras ocho ciclos. En funcionamiento, los resultados de una botella se muestran cuando se han registrado suficientes ciclos y datos de cálculo completos.',
      // Demo only: the band and the example status / hotel.
      flag: 'Ejemplo – datos ilustrativos',
      exampleStatus: 'En un hotel',
      exampleHotel: 'Hotel Aurora (ejemplo)',
    },
    it: {
      language: 'Lingua',
      eyebrow: 'Bottiglia riutilizzabile AYVO',
      title: '8 viaggi. Una bottiglia.',
      photoAlt: 'Bottiglia AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Fa parte del viaggio di riutilizzo di questa bottiglia.',
      inviteText:
        'Il suo soggiorno è una tappa del percorso. Quando la bottiglia è vuota, l’hotel la rimanda ad AYVO. La laviamo e la riempiamo di nuovo per i prossimi ospiti.',
      counter: 'Cicli di riutilizzo completati',
      statusLabel: 'Ultimo stato confermato',
      placeLabel: 'Ultimo hotel confermato',
      co2Label: 'Confronto CO₂e',
      codeLabel: 'Codice della bottiglia',
      unavailable: 'Non ancora disponibile',
      co2Pending: 'rispetto alle confezioni monouso',
      plasticLabel: 'Plastica risparmiata',
      packsLabel: 'Confezioni monouso sostituite',
      co2Scope: 'Imballaggio · Lavaggio · Trasporto',
      methodTitle: 'Come calcoliamo l’impatto',
      methodText:
        'Confrontiamo le emissioni del sistema originale dell’hotel con quelle di AYVO per la stessa quantità di prodotto consegnato. Per AYVO contiamo una sola volta la produzione della bottiglia e della pompa, poi il lavaggio, l’imballaggio delle ricariche, il trasporto verso l’hotel e ritorno e il fine vita.',
      methodBasis: 'Base metodologica:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Contesto di ricerca:',
      methodStudy: 'Obersteiner et al. – uno studio di Lisbona e Ponta Delgada',
      methodStudyNote:
        '(un sistema di plastiche diverso; i suoi valori non vengono trasferiti ad AYVO).',
      methodPilot:
        'Dati illustrativi di una bottiglia modello dopo otto cicli. In esercizio, i risultati di una bottiglia vengono mostrati quando sono registrati cicli sufficienti e dati di calcolo completi.',
      // Demo only: the band and the example status / hotel.
      flag: 'Esempio – dati illustrativi',
      exampleStatus: 'In hotel',
      exampleHotel: 'Hotel Aurora (esempio)',
    },
    pl: {
      language: 'Język',
      eyebrow: 'Butelka wielokrotnego użytku AYVO',
      title: '8 podróży. Wciąż ta sama butelka.',
      photoAlt: 'Butelka AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Jesteś częścią podróży tej butelki wielokrotnego użytku.',
      inviteText:
        'Twój pobyt to jeden z przystanków na tej drodze. Gdy butelka się opróżni, hotel odsyła ją do AYVO. Myjemy ją i ponownie napełniamy dla kolejnych gości.',
      counter: 'Ukończone cykle ponownego użycia',
      statusLabel: 'Ostatni potwierdzony status',
      placeLabel: 'Ostatni potwierdzony hotel',
      co2Label: 'Porównanie CO₂e',
      codeLabel: 'Kod butelki',
      unavailable: 'Jeszcze niedostępne',
      co2Pending: 'w porównaniu z opakowaniami jednorazowymi',
      plasticLabel: 'Zaoszczędzony plastik',
      packsLabel: 'Zastąpione opakowania jednorazowe',
      co2Scope: 'Opakowania · Mycie · Transport',
      methodTitle: 'Jak obliczamy wpływ',
      methodText:
        'Porównujemy emisje dotychczasowego systemu hotelu z emisjami AYVO dla tej samej ilości dostarczonego produktu. W przypadku AYVO jednorazowo liczymy produkcję butelki i pompki, a także mycie, opakowania uzupełnień, transport do hotelu i z powrotem oraz koniec życia.',
      methodBasis: 'Podstawa metodyczna:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Kontekst badawczy:',
      methodStudy: 'Obersteiner i in. – badanie z Lizbony i Ponta Delgady',
      methodStudyNote:
        '(inny system tworzyw sztucznych; jego wartości nie są przenoszone na AYVO).',
      methodPilot:
        'Przykładowe dane modelowej butelki po ośmiu obiegach. W praktyce wyniki butelki pojawiają się, gdy zarejestrowano wystarczająco wiele obiegów i komplet danych do obliczeń.',
      // Demo only: the band and the example status / hotel.
      flag: 'Przykład – dane poglądowe',
      exampleStatus: 'W hotelu',
      exampleHotel: 'Hotel Aurora (przykład)',
    },
    nl: {
      language: 'Taal',
      eyebrow: 'Herbruikbare AYVO-fles',
      title: '8 reizen. Eén fles.',
      photoAlt: 'Fles AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Je bent onderdeel van de hergebruikreis van deze fles.',
      inviteText:
        'Jouw verblijf is één halte onderweg. Als de fles leeg is, stuurt je hotel hem terug naar AYVO. Wij wassen hem en vullen hem opnieuw voor toekomstige gasten.',
      counter: 'Voltooide hergebruikcycli',
      statusLabel: 'Laatst bevestigde status',
      placeLabel: 'Laatst bevestigd hotel',
      co2Label: 'CO₂e-vergelijking',
      codeLabel: 'Flescode',
      unavailable: 'Nog niet beschikbaar',
      co2Pending: 'vergeleken met wegwerpverpakkingen',
      plasticLabel: 'Bespaard plastic',
      packsLabel: 'Vervangen wegwerpverpakkingen',
      co2Scope: 'Verpakking · Wassen · Transport',
      methodTitle: 'Hoe we de impact berekenen',
      methodText:
        'We vergelijken de uitstoot van het oorspronkelijke systeem van het hotel met die van AYVO voor dezelfde hoeveelheid geleverd product. Voor AYVO tellen we de productie van fles en pomp één keer, plus het wassen, de verpakking van navullingen, het transport naar het hotel en terug en het einde van de levensduur.',
      methodBasis: 'Methodische basis:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Onderzoekscontext:',
      methodStudy: 'Obersteiner et al. – een studie uit Lissabon en Ponta Delgada',
      methodStudyNote: '(een ander kunststofsysteem; de waarden worden niet op AYVO toegepast).',
      methodPilot:
        'Illustratieve cijfers van een modelfles na acht omlopen. In de praktijk verschijnen de resultaten van een fles zodra er genoeg omlopen en volledige rekengegevens zijn vastgelegd.',
      // Demo only: the band and the example status / hotel.
      flag: 'Voorbeeld – illustratieve gegevens',
      exampleStatus: 'In een hotel',
      exampleHotel: 'Hotel Aurora (voorbeeld)',
    },
    sv: {
      language: 'Språk',
      eyebrow: 'Återanvändbar AYVO-flaska',
      title: '8 resor. En flaska.',
      photoAlt: 'Flaska AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Du är en del av den här flaskans återanvändningsresa.',
      inviteText:
        'Din vistelse är ett stopp på vägen. När flaskan är tom skickar hotellet tillbaka den till AYVO. Vi rengör den och fyller den igen för kommande gäster.',
      counter: 'Slutförda återanvändningscykler',
      statusLabel: 'Senast bekräftade status',
      placeLabel: 'Senast bekräftade hotell',
      co2Label: 'CO₂e-jämförelse',
      codeLabel: 'Flaskkod',
      unavailable: 'Inte tillgängligt ännu',
      co2Pending: 'jämfört med engångsförpackningar',
      plasticLabel: 'Sparad plast',
      packsLabel: 'Ersatta engångsförpackningar',
      co2Scope: 'Förpackning · Rengöring · Transport',
      methodTitle: 'Så beräknar vi påverkan',
      methodText:
        'Vi jämför utsläppen från hotellets ursprungliga system med AYVO:s för samma mängd levererad produkt. För AYVO räknar vi tillverkningen av flaska och pump en gång, samt rengöring, förpackning av påfyllning, transport till hotellet och tillbaka och slutet av livscykeln.',
      methodBasis: 'Metodunderlag:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Forskningskontext:',
      methodStudy: 'Obersteiner m.fl. – en studie från Lissabon och Ponta Delgada',
      methodStudyNote: '(ett annat plastsystem; dess värden överförs inte till AYVO).',
      methodPilot:
        'Illustrativa siffror för en modellflaska efter åtta cykler. I drift visas en flaskas resultat när tillräckligt många cykler och fullständiga beräkningsdata har registrerats.',
      // Demo only: the band and the example status / hotel.
      flag: 'Exempel – illustrativa data',
      exampleStatus: 'På ett hotell',
      exampleHotel: 'Hotel Aurora (exempel)',
    },
    da: {
      language: 'Sprog',
      eyebrow: 'Genbrugelig AYVO-flaske',
      title: '8 rejser. Én flaske.',
      photoAlt: 'Flaske AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Du er en del af denne flaskes genbrugsrejse.',
      inviteText:
        'Dit ophold er ét stop på vejen. Når flasken er tom, sender dit hotel den tilbage til AYVO. Vi vasker den og fylder den igen til kommende gæster.',
      counter: 'Gennemførte genbrugscyklusser',
      statusLabel: 'Senest bekræftede status',
      placeLabel: 'Senest bekræftede hotel',
      co2Label: 'CO₂e-sammenligning',
      codeLabel: 'Flaskekode',
      unavailable: 'Endnu ikke tilgængelig',
      co2Pending: 'sammenlignet med engangsemballage',
      plasticLabel: 'Sparet plast',
      packsLabel: 'Erstattede engangsemballager',
      co2Scope: 'Emballage · Vask · Transport',
      methodTitle: 'Sådan beregner vi påvirkningen',
      methodText:
        'Vi sammenligner udledningerne fra hotellets oprindelige system med AYVO’s for den samme mængde leveret produkt. For AYVO tæller vi produktionen af flaske og pumpe én gang samt vask, emballage til genopfyldning, transport til hotellet og tilbage og bortskaffelse.',
      methodBasis: 'Metodisk grundlag:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Forskningskontekst:',
      methodStudy: 'Obersteiner et al. – et studie fra Lissabon og Ponta Delgada',
      methodStudyNote: '(et andet plastsystem; værdierne overføres ikke til AYVO).',
      methodPilot:
        'Illustrative tal for en modelflaske efter otte cyklusser. I drift vises en flaskes resultater, når der er registreret tilstrækkeligt mange cyklusser og komplette beregningsdata.',
      // Demo only: the band and the example status / hotel.
      flag: 'Eksempel – illustrative data',
      exampleStatus: 'På et hotel',
      exampleHotel: 'Hotel Aurora (eksempel)',
    },
    nb: {
      language: 'Språk',
      eyebrow: 'Gjenbrukbar AYVO-flaske',
      title: '8 reiser. Én flaske.',
      photoAlt: 'Flaske AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Du er en del av denne flaskens gjenbruksreise.',
      inviteText:
        'Oppholdet ditt er ett stopp på veien. Når flasken er tom, sender hotellet den tilbake til AYVO. Vi vasker den og fyller den på nytt for nye gjester.',
      counter: 'Fullførte gjenbrukssykluser',
      statusLabel: 'Sist bekreftede status',
      placeLabel: 'Sist bekreftede hotell',
      co2Label: 'CO₂e-sammenligning',
      codeLabel: 'Flaskekode',
      unavailable: 'Ikke tilgjengelig ennå',
      co2Pending: 'sammenlignet med engangsemballasje',
      plasticLabel: 'Spart plast',
      packsLabel: 'Erstattede engangsemballasjer',
      co2Scope: 'Emballasje · Vask · Transport',
      methodTitle: 'Slik beregner vi påvirkningen',
      methodText:
        'Vi sammenligner utslippene fra hotellets opprinnelige system med AYVOs for samme mengde levert produkt. For AYVO teller vi produksjonen av flaske og pumpe én gang, i tillegg til vask, emballasje for påfyll, transport til hotellet og tilbake og avhending.',
      methodBasis: 'Metodisk grunnlag:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Forskningskontekst:',
      methodStudy: 'Obersteiner mfl. – en studie fra Lisboa og Ponta Delgada',
      methodStudyNote: '(et annet plastsystem; verdiene overføres ikke til AYVO).',
      methodPilot:
        'Illustrative tall for en modellflaske etter åtte omløp. I drift vises en flaskes resultater når nok omløp og fullstendige beregningsdata er registrert.',
      // Demo only: the band and the example status / hotel.
      flag: 'Eksempel – illustrerende data',
      exampleStatus: 'På et hotell',
      exampleHotel: 'Hotel Aurora (eksempel)',
    },
    pt: {
      language: 'Idioma',
      eyebrow: 'Garrafa reutilizável AYVO',
      title: '8 viagens. Uma garrafa.',
      photoAlt: 'Garrafa AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Faz parte da viagem de reutilização desta garrafa.',
      inviteText:
        'A sua estadia é uma paragem pelo caminho. Quando a garrafa fica vazia, o hotel devolve-a à AYVO. Lavamo-la e voltamos a enchê-la para os próximos hóspedes.',
      counter: 'Ciclos de reutilização concluídos',
      statusLabel: 'Último estado confirmado',
      placeLabel: 'Último hotel confirmado',
      co2Label: 'Comparação de CO₂e',
      codeLabel: 'Código da garrafa',
      unavailable: 'Ainda não disponível',
      co2Pending: 'em comparação com embalagens de uso único',
      plasticLabel: 'Plástico poupado',
      packsLabel: 'Embalagens de uso único substituídas',
      co2Scope: 'Embalagem · Lavagem · Transporte',
      methodTitle: 'Como calculamos o impacto',
      methodText:
        'Comparamos as emissões do sistema original do hotel com as da AYVO para a mesma quantidade de produto entregue. Na AYVO contamos uma única vez a produção da garrafa e da bomba, bem como a lavagem, a embalagem das recargas, o transporte de ida e volta ao hotel e o fim de vida.',
      methodBasis: 'Base metodológica:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Contexto de investigação:',
      methodStudy: 'Obersteiner et al. – um estudo de Lisboa e Ponta Delgada',
      methodStudyNote:
        '(um sistema de plásticos diferente; os seus valores não são transpostos para a AYVO).',
      methodPilot:
        'Números ilustrativos de uma garrafa modelo após oito ciclos. Em operação, os resultados de uma garrafa são apresentados quando há ciclos suficientes e dados de cálculo completos registados.',
      // Demo only: the band and the example status / hotel.
      flag: 'Exemplo – dados ilustrativos',
      exampleStatus: 'Num hotel',
      exampleHotel: 'Hotel Aurora (exemplo)',
    },
    fi: {
      language: 'Kieli',
      eyebrow: 'Uudelleenkäytettävä AYVO-pullo',
      title: '8 matkaa. Yksi pullo.',
      photoAlt: 'Pullo AYVO Hair & Body Wash, 330 ml',
      inviteLead: 'Olet osa tämän pullon uudelleenkäytön matkaa.',
      inviteText:
        'Vierailusi on yksi pysähdys matkan varrella. Kun pullo on tyhjä, hotelli lähettää sen takaisin AYVOlle. Pesemme sen ja täytämme sen uudelleen tuleville vieraille.',
      counter: 'Päättyneet uudelleenkäyttökierrot',
      statusLabel: 'Viimeksi vahvistettu tila',
      placeLabel: 'Viimeksi vahvistettu hotelli',
      co2Label: 'CO₂e-vertailu',
      codeLabel: 'Pullon koodi',
      unavailable: 'Ei vielä saatavilla',
      co2Pending: 'verrattuna kertakäyttöpakkauksiin',
      plasticLabel: 'Säästetty muovi',
      packsLabel: 'Korvatut kertakäyttöpakkaukset',
      co2Scope: 'Pakkaukset · Pesu · Kuljetus',
      methodTitle: 'Näin laskemme vaikutuksen',
      methodText:
        'Vertaamme hotellin alkuperäisen järjestelmän päästöjä AYVOn päästöihin samalle määrälle toimitettua tuotetta. AYVOn osalta laskemme pullon ja pumpun valmistuksen kerran sekä pesun, täyttöpakkaukset, kuljetuksen hotelliin ja takaisin sekä käytöstä poiston.',
      methodBasis: 'Menetelmän perusta:',
      methodWri: 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products',
      methodContext: 'Tutkimustausta:',
      methodStudy: 'Obersteiner ym. – tutkimus Lissabonista ja Ponta Delgadasta',
      methodStudyNote: '(eri muovijärjestelmä; sen arvoja ei siirretä AYVOon).',
      methodPilot:
        'Havainnollistavat luvut mallipullosta kahdeksan kierron jälkeen. Käytössä pullon tulokset näytetään, kun kiertoja ja laskennan lähtötietoja on kirjattu riittävästi.',
      // Demo only: the band and the example status / hotel.
      flag: 'Esimerkki – havainnollistavat tiedot',
      exampleStatus: 'Hotellissa',
      exampleHotel: 'Hotel Aurora (esimerkki)',
    },
  };

  /** One of our 13 languages: an own key of TEXT, never an inherited name such as "constructor". */
  const supported = (code) => Object.prototype.hasOwnProperty.call(TEXT, code);
  /** Browser language subtags that mean one of ours (a Map: no inherited keys either). */
  const ALIASES = new Map([
    ['no', 'nb'],
    ['nn', 'nb'],
  ]);

  /** The first supported preferred language of the browser; English otherwise (the fallback). */
  const detect = () => {
    const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || ''];
    for (const p of prefs) {
      const code = String(p).toLowerCase().split('-')[0];
      if (supported(code)) return code;
      if (ALIASES.has(code)) return ALIASES.get(code);
    }
    return 'en';
  };

  const select = document.querySelector('[data-lang-select]');

  const apply = (lang) => {
    const code = supported(lang) ? lang : 'en';
    const t = TEXT[code];
    document.documentElement.lang = code;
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
    if (select) select.value = document.documentElement.lang;
    if (brand) brand.setAttribute('href', home(code));
    const nf = (n, d = 0) =>
      new Intl.NumberFormat(code === 'nb' ? 'nb-NO' : code, {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }).format(n);
    const env = {
      cycles: nf(MODEL.cycles),
      co2: `−${nf(MODEL.co2SavedKg, 2)} kg CO₂e · −${nf(MODEL.co2SavedPct, 1)} %`,
      plastic: `${nf(MODEL.plasticSavedG)} g`,
      packs: nf(MODEL.packs),
    };
    for (const el of document.querySelectorAll('[data-env]')) {
      const v = env[el.dataset.env];
      if (v !== undefined) el.textContent = v;
    }
    document.title = `AYVO Hair & Body Wash – ${t.flag}`;
  };

  /** The website's home in a language (the brand link leads back to the visitor's language). */
  const home = (code) => (code === 'en' ? '/' : `/${{ cs: 'cz', nb: 'no' }[code] ?? code}/`);
  const brand = document.querySelector('.pp-brand');
  // Shown inside the website's phone frame (Technology): the way back opens the whole website.
  if (brand && window.self !== window.top) brand.setAttribute('target', '_top');

  /** ?lang= from the website keeps the visitor's language (validated); else the browser's. */
  const asked = String(new URLSearchParams(location.search).get('lang') ?? '').toLowerCase();
  const initial = supported(asked) ? asked : (ALIASES.get(asked) ?? detect());

  select?.addEventListener('change', () => apply(select.value));
  apply(initial);
})();
