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
      co2Pending: 'less than single-use packs',
      co2More: 'more than single-use packs',
      co2Same: 'no change compared with single-use packs',
      plasticLabel: 'Plastic saved',
      packsLabel: 'Single-use packs replaced',
      co2Scope: 'Packaging · Washing · Transport',
      methodTitle: 'How we calculate impact',
      methodText:
        "We compare the emissions of the hotel's original amenity system with AYVO's for the same amount of delivered product. For AYVO we count the production of the bottle and pump once, washing, refill packaging, transport to the hotel and back, and end of life.",
      methodBasis: 'Methodology:',
      methodWri: 'How we calculate environmental impact',
      methodPilot:
        "Illustrative figures for a model bottle after eight cycles. In operation, a bottle's results are shown once enough cycles and complete calculation inputs are recorded.",
      // Demo only: the band and the example status / hotel.
      flag: 'Example – illustrative data',
      exampleStatus: 'In a hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'méně než jednorázová balení',
      co2More: 'více než jednorázová balení',
      co2Same: 'beze změny oproti jednorázovým balením',
      plasticLabel: 'Ušetřený plast',
      packsLabel: 'Nahrazená jednorázová balení',
      co2Scope: 'Obaly · Mytí · Doprava',
      methodTitle: 'Jak počítáme dopad',
      methodText:
        'Porovnáváme emise původního systému kosmetiky v hotelu s emisemi AYVO pro stejné množství dodaného produktu. U AYVO započítáváme výrobu lahve a pumpičky jednou, mytí, obaly náplní, dopravu do hotelu a zpět a konec životnosti.',
      methodBasis: 'Metodika:',
      methodWri: 'Jak počítáme environmentální dopad',
      methodPilot:
        'Ilustrativní čísla modelové lahve po osmi obězích z modelových vstupů. Výpočet emisí připravujeme; v provozu se výsledky lahve zobrazí, jakmile je zaznamenán dostatek oběhů a úplné vstupy.',
      // Demo only: the band and the example status / hotel.
      flag: 'Ukázková data',
      exampleStatus: 'V hotelu',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'weniger als Einwegverpackungen',
      co2More: 'mehr als Einwegverpackungen',
      co2Same: 'keine Veränderung gegenüber Einwegverpackungen',
      plasticLabel: 'Eingespartes Plastik',
      packsLabel: 'Ersetzte Einwegverpackungen',
      co2Scope: 'Verpackung · Waschen · Transport',
      methodTitle: 'So berechnen wir die Wirkung',
      methodText:
        'Wir vergleichen die Emissionen des bisherigen Systems des Hotels mit denen von AYVO für dieselbe Menge geliefertes Produkt. Bei AYVO zählen wir die Herstellung von Flasche und Pumpe einmal, das Waschen, die Verpackung der Nachfüllware, den Transport zum Hotel und zurück sowie das Lebensende.',
      methodBasis: 'Methodik:',
      methodWri: 'So berechnen wir die Umweltwirkung',
      methodPilot:
        'Illustrative Zahlen einer Modellflasche nach acht Umläufen, aus Modelldaten. Die Emissionsberechnung bereiten wir vor; im Betrieb erscheinen die Ergebnisse einer Flasche, sobald genügend Umläufe und vollständige Daten erfasst sind.',
      // Demo only: the band and the example status / hotel.
      flag: 'Beispiel – illustrative Daten',
      exampleStatus: 'Im Hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'de moins que les emballages à usage unique',
      co2More: 'de plus que les emballages à usage unique',
      co2Same: 'aucune différence avec les emballages à usage unique',
      plasticLabel: 'Plastique économisé',
      packsLabel: 'Emballages à usage unique remplacés',
      co2Scope: 'Emballage · Lavage · Transport',
      methodTitle: 'Comment nous calculons l’impact',
      methodText:
        'Nous comparons les émissions du système d’origine de l’hôtel à celles d’AYVO pour la même quantité de produit livré. Pour AYVO, nous comptons une seule fois la fabrication de la bouteille et de la pompe, ainsi que le lavage, l’emballage des recharges, le transport aller-retour vers l’hôtel et la fin de vie.',
      methodBasis: 'Méthodologie :',
      methodWri: "Comment nous calculons l'impact environnemental",
      methodPilot:
        "Chiffres illustratifs d'une bouteille modèle après huit cycles. En exploitation, les résultats d'une bouteille s'affichent dès que suffisamment de cycles et des données de calcul complètes sont enregistrés.",
      // Demo only: the band and the example status / hotel.
      flag: 'Exemple – données illustratives',
      exampleStatus: 'À l’hôtel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'menos que los envases de un solo uso',
      co2More: 'más que los envases de un solo uso',
      co2Same: 'sin cambios respecto a los envases de un solo uso',
      plasticLabel: 'Plástico ahorrado',
      packsLabel: 'Envases de un solo uso sustituidos',
      co2Scope: 'Envases · Lavado · Transporte',
      methodTitle: 'Cómo calculamos el impacto',
      methodText:
        'Comparamos las emisiones del sistema original del hotel con las de AYVO para la misma cantidad de producto entregado. En AYVO contamos una sola vez la fabricación de la botella y la bomba, además del lavado, el envase de las recargas, el transporte de ida y vuelta al hotel y el fin de vida.',
      methodBasis: 'Metodología:',
      methodWri: 'Cómo calculamos el impacto ambiental',
      methodPilot:
        'Cifras ilustrativas de una botella modelo tras ocho ciclos, a partir de datos modelo. Estamos preparando el cálculo de emisiones; en funcionamiento, los resultados de una botella aparecen cuando se han registrado suficientes ciclos y datos completos.',
      // Demo only: the band and the example status / hotel.
      flag: 'Ejemplo – datos ilustrativos',
      exampleStatus: 'En un hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'in meno rispetto alle confezioni monouso',
      co2More: 'in più rispetto alle confezioni monouso',
      co2Same: 'nessuna differenza rispetto alle confezioni monouso',
      plasticLabel: 'Plastica risparmiata',
      packsLabel: 'Confezioni monouso sostituite',
      co2Scope: 'Imballaggio · Lavaggio · Trasporto',
      methodTitle: 'Come calcoliamo l’impatto',
      methodText:
        'Confrontiamo le emissioni del sistema originale dell’hotel con quelle di AYVO per la stessa quantità di prodotto consegnato. Per AYVO contiamo una sola volta la produzione della bottiglia e della pompa, poi il lavaggio, l’imballaggio delle ricariche, il trasporto verso l’hotel e ritorno e il fine vita.',
      methodBasis: 'Metodologia:',
      methodWri: "Come calcoliamo l'impatto ambientale",
      methodPilot:
        'Dati illustrativi di una bottiglia modello dopo otto cicli, da input modello. Stiamo preparando il calcolo delle emissioni; in esercizio i risultati di una bottiglia compaiono quando sono registrati cicli sufficienti e dati completi.',
      // Demo only: the band and the example status / hotel.
      flag: 'Esempio – dati illustrativi',
      exampleStatus: 'In hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'mniej niż opakowania jednorazowe',
      co2More: 'więcej niż opakowania jednorazowe',
      co2Same: 'bez zmian w porównaniu z opakowaniami jednorazowymi',
      plasticLabel: 'Zaoszczędzony plastik',
      packsLabel: 'Zastąpione opakowania jednorazowe',
      co2Scope: 'Opakowania · Mycie · Transport',
      methodTitle: 'Jak obliczamy wpływ',
      methodText:
        'Porównujemy emisje dotychczasowego systemu hotelu z emisjami AYVO dla tej samej ilości dostarczonego produktu. W przypadku AYVO jednorazowo liczymy produkcję butelki i pompki, a także mycie, opakowania uzupełnień, transport do hotelu i z powrotem oraz koniec życia.',
      methodBasis: 'Metodyka:',
      methodWri: 'Jak liczymy wpływ na środowisko',
      methodPilot:
        'Przykładowe dane modelowej butelki po ośmiu obiegach, z danych modelowych. Przygotowujemy obliczanie emisji; w praktyce wyniki butelki pojawiają się, gdy zarejestrowano wystarczająco wiele obiegów i komplet danych.',
      // Demo only: the band and the example status / hotel.
      flag: 'Przykład – dane poglądowe',
      exampleStatus: 'W hotelu',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'minder dan wegwerpverpakkingen',
      co2More: 'meer dan wegwerpverpakkingen',
      co2Same: 'geen verschil met wegwerpverpakkingen',
      plasticLabel: 'Bespaard plastic',
      packsLabel: 'Vervangen wegwerpverpakkingen',
      co2Scope: 'Verpakking · Wassen · Transport',
      methodTitle: 'Hoe we de impact berekenen',
      methodText:
        'We vergelijken de uitstoot van het oorspronkelijke systeem van het hotel met die van AYVO voor dezelfde hoeveelheid geleverd product. Voor AYVO tellen we de productie van fles en pomp één keer, plus het wassen, de verpakking van navullingen, het transport naar het hotel en terug en het einde van de levensduur.',
      methodBasis: 'Methodologie:',
      methodWri: 'Zo berekenen we de milieu-impact',
      methodPilot:
        'Illustratieve cijfers van een modelfles na acht omlopen, op basis van modelinvoer. We bereiden de emissieberekening voor; in de praktijk verschijnen de resultaten van een fles zodra er genoeg omlopen en volledige gegevens zijn vastgelegd.',
      // Demo only: the band and the example status / hotel.
      flag: 'Voorbeeld – illustratieve gegevens',
      exampleStatus: 'In een hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'mindre än engångsförpackningar',
      co2More: 'mer än engångsförpackningar',
      co2Same: 'ingen skillnad jämfört med engångsförpackningar',
      plasticLabel: 'Sparad plast',
      packsLabel: 'Ersatta engångsförpackningar',
      co2Scope: 'Förpackning · Rengöring · Transport',
      methodTitle: 'Så beräknar vi påverkan',
      methodText:
        'Vi jämför utsläppen från hotellets ursprungliga system med AYVO:s för samma mängd levererad produkt. För AYVO räknar vi tillverkningen av flaska och pump en gång, samt rengöring, förpackning av påfyllning, transport till hotellet och tillbaka och slutet av livscykeln.',
      methodBasis: 'Metod:',
      methodWri: 'Så beräknar vi miljöpåverkan',
      methodPilot:
        'Illustrativa siffror för en modellflaska efter åtta cykler, från modelldata. Vi förbereder utsläppsberäkningen; i drift visas en flaskas resultat när tillräckligt många cykler och fullständiga data har registrerats.',
      // Demo only: the band and the example status / hotel.
      flag: 'Exempel – illustrativa data',
      exampleStatus: 'På ett hotell',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'mindre end engangsemballage',
      co2More: 'mere end engangsemballage',
      co2Same: 'ingen forskel i forhold til engangsemballage',
      plasticLabel: 'Sparet plast',
      packsLabel: 'Erstattede engangsemballager',
      co2Scope: 'Emballage · Vask · Transport',
      methodTitle: 'Sådan beregner vi påvirkningen',
      methodText:
        'Vi sammenligner udledningerne fra hotellets oprindelige system med AYVO’s for den samme mængde leveret produkt. For AYVO tæller vi produktionen af flaske og pumpe én gang samt vask, emballage til genopfyldning, transport til hotellet og tilbage og bortskaffelse.',
      methodBasis: 'Metode:',
      methodWri: 'Sådan beregner vi miljøpåvirkningen',
      methodPilot:
        'Illustrative tal for en modelflaske efter otte cyklusser, ud fra modeldata. Vi forbereder emissionsberegningen; i drift vises en flaskes resultater, når der er registreret tilstrækkeligt mange cyklusser og komplette data.',
      // Demo only: the band and the example status / hotel.
      flag: 'Eksempel – illustrative data',
      exampleStatus: 'På et hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'mindre enn engangsemballasje',
      co2More: 'mer enn engangsemballasje',
      co2Same: 'ingen forskjell sammenlignet med engangsemballasje',
      plasticLabel: 'Spart plast',
      packsLabel: 'Erstattede engangsemballasjer',
      co2Scope: 'Emballasje · Vask · Transport',
      methodTitle: 'Slik beregner vi påvirkningen',
      methodText:
        'Vi sammenligner utslippene fra hotellets opprinnelige system med AYVOs for samme mengde levert produkt. For AYVO teller vi produksjonen av flaske og pumpe én gang, i tillegg til vask, emballasje for påfyll, transport til hotellet og tilbake og avhending.',
      methodBasis: 'Metodikk:',
      methodWri: 'Slik beregner vi miljøpåvirkningen',
      methodPilot:
        'Illustrative tall for en modellflaske etter åtte omløp, fra modelldata. Vi forbereder utslippsberegningen; i drift vises en flaskes resultater når nok omløp og fullstendige data er registrert.',
      // Demo only: the band and the example status / hotel.
      flag: 'Eksempel – illustrerende data',
      exampleStatus: 'På et hotell',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'menos do que as embalagens de uso único',
      co2More: 'mais do que as embalagens de uso único',
      co2Same: 'sem diferença face às embalagens de uso único',
      plasticLabel: 'Plástico poupado',
      packsLabel: 'Embalagens de uso único substituídas',
      co2Scope: 'Embalagem · Lavagem · Transporte',
      methodTitle: 'Como calculamos o impacto',
      methodText:
        'Comparamos as emissões do sistema original do hotel com as da AYVO para a mesma quantidade de produto entregue. Na AYVO contamos uma única vez a produção da garrafa e da bomba, bem como a lavagem, a embalagem das recargas, o transporte de ida e volta ao hotel e o fim de vida.',
      methodBasis: 'Metodologia:',
      methodWri: 'Como calculamos o impacto ambiental',
      methodPilot:
        'Números ilustrativos de uma garrafa modelo após oito ciclos, a partir de dados modelo. Estamos a preparar o cálculo de emissões; em operação, os resultados de uma garrafa são apresentados quando há ciclos suficientes e dados completos registados.',
      // Demo only: the band and the example status / hotel.
      flag: 'Exemplo – dados ilustrativos',
      exampleStatus: 'Num hotel',
      exampleHotel: 'Demo Hotel Aurora',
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
      co2Pending: 'vähemmän kuin kertakäyttöpakkaukset',
      co2More: 'enemmän kuin kertakäyttöpakkaukset',
      co2Same: 'ei eroa kertakäyttöpakkauksiin verrattuna',
      plasticLabel: 'Säästetty muovi',
      packsLabel: 'Korvatut kertakäyttöpakkaukset',
      co2Scope: 'Pakkaukset · Pesu · Kuljetus',
      methodTitle: 'Näin laskemme vaikutuksen',
      methodText:
        'Vertaamme hotellin alkuperäisen järjestelmän päästöjä AYVOn päästöihin samalle määrälle toimitettua tuotetta. AYVOn osalta laskemme pullon ja pumpun valmistuksen kerran sekä pesun, täyttöpakkaukset, kuljetuksen hotelliin ja takaisin sekä käytöstä poiston.',
      methodBasis: 'Menetelmä:',
      methodWri: 'Näin laskemme ympäristövaikutuksen',
      methodPilot:
        'Havainnollistavat luvut mallipullosta kahdeksan kierron jälkeen mallitiedoista. Valmistelemme päästölaskentaa; käytössä pullon tulokset näytetään, kun kiertoja ja täydellisiä tietoja on kirjattu riittävästi.',
      // Demo only: the band and the example status / hotel.
      flag: 'Esimerkki – havainnollistavat tiedot',
      exampleStatus: 'Hotellissa',
      exampleHotel: 'Demo Hotel Aurora',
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
    const method = document.querySelector('[data-i18n="methodWri"]');
    if (method) method.setAttribute('href', `${home(code)}technology/`);
    const nf = (n, d = 0) =>
      new Intl.NumberFormat(code === 'nb' ? 'nb-NO' : code, {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }).format(n);
    const env = {
      cycles: nf(MODEL.cycles),
      co2: `${nf(Math.abs(MODEL.co2SavedKg), 2)} kg CO₂e · ${nf(Math.abs(MODEL.co2SavedPct), 1)} %`,
      plastic: `${nf(MODEL.plasticSavedG)} g`,
      packs: nf(MODEL.packs),
    };
    // A saving, an increase or no change (owner audit 2026-12-22): the sign decides the wording.
    const sign = Math.sign(MODEL.co2SavedKg);
    const vs = document.querySelector('[data-env-vs]');
    if (vs) vs.textContent = sign > 0 ? t.co2Pending : sign < 0 ? t.co2More : t.co2Same;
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
  if (window.self !== window.top)
    for (const a of document.querySelectorAll('a[href^="/"]')) a.setAttribute('target', '_top');

  /** ?lang= from the website keeps the visitor's language (validated); else the browser's. */
  const asked = String(new URLSearchParams(location.search).get('lang') ?? '').toLowerCase();
  const initial = supported(asked) ? asked : (ALIASES.get(asked) ?? detect());

  select?.addEventListener('change', () => apply(select.value));
  apply(initial);
})();
