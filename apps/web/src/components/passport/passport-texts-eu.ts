import type { PassportTexts } from './passport-texts';

/**
 * The public bottle passport in the other European languages (owner 2026-12-08: "celoevropské"):
 * the same keys, meaning and restraint as English — no figure, no claim beyond the English text.
 * The title of the WRI document stays in English (it is the document's own title).
 */
const WRI = 'WRI – Estimating and Reporting the Comparative Emissions Impacts of Products';

/** Polish plural of "podróż" (journey) after a number ≥ 2. */
const plJourneys = (n: number) =>
  n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? 'podróże' : 'podróży';

export const euPassportTexts = {
  de: {
    languageSwitch: 'Sprache',
    eyebrow: 'Mehrweg-Flasche von AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Gemacht, um zurückzukommen. Immer wieder.'
        : n === 1
          ? 'Eine Reise. Eine Flasche.'
          : `${n} Reisen. Eine Flasche.`,
    inviteLead: 'Sie sind Teil der Mehrweg-Reise dieser Flasche.',
    inviteText:
      'Ihr Aufenthalt ist eine Station auf diesem Weg. Wenn die Flasche leer ist, schickt Ihr Hotel sie an AYVO zurück. Wir waschen sie und füllen sie für künftige Gäste neu auf.',
    visualAlt: 'Illustration einer Mehrweg-Flasche von AYVO (kein bestimmtes Produkt)',
    photoAlt: (product: string, volume: string) => `Flasche ${product}, ${volume}`,
    visualCaption: 'Illustration',
    cyclesLabel: 'Abgeschlossene Mehrwegzyklen',
    statusLabel: 'Zuletzt bestätigter Status',
    placeLabel: 'Zuletzt bestätigtes Hotel',
    co2Label: 'CO₂e-Vergleich',
    codeLabel: 'Flaschencode',
    unavailable: 'Noch nicht verfügbar',
    co2Pending: 'Wird im Pilotprojekt gemessen',
    co2Scope: 'Verpackung · Waschen · Transport',
    methodTitle: 'So berechnen wir die Wirkung',
    methodText:
      'Wir vergleichen die Emissionen des bisherigen Systems des Hotels mit denen von AYVO für dieselbe Menge geliefertes Produkt. Bei AYVO zählen wir die Herstellung von Flasche und Pumpe einmal, das Waschen, die Verpackung der Nachfüllware, den Transport zum Hotel und zurück sowie das Lebensende.',
    methodBasis: 'Methodische Grundlage:',
    methodWri: WRI,
    methodContext: 'Forschungskontext:',
    methodStudy: 'Obersteiner et al. – eine Studie aus Lissabon und Ponta Delgada',
    methodStudyNote: '(ein anderes Kunststoffsystem; die Werte werden nicht auf AYVO übertragen).',
    methodPilot:
      'Eine Zahl zeigen wir erst, wenn AYVO gemessene Pilotdaten und eine freigegebene Berechnung hat.',
  },
  fr: {
    languageSwitch: 'Langue',
    eyebrow: 'Bouteille réutilisable AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Faite pour revenir. Encore et encore.'
        : n === 1
          ? 'Un voyage. Une bouteille.'
          : `${n} voyages. Une bouteille.`,
    inviteLead: 'Vous faites partie du voyage de réutilisation de cette bouteille.',
    inviteText:
      'Votre séjour est une étape du parcours. Une fois la bouteille vide, votre hôtel la renvoie à AYVO. Nous la lavons et la remplissons pour les prochains clients.',
    visualAlt: 'Illustration d’une bouteille réutilisable AYVO (pas un produit précis)',
    photoAlt: (product: string, volume: string) => `Bouteille ${product}, ${volume}`,
    visualCaption: 'Illustration',
    cyclesLabel: 'Cycles de réutilisation terminés',
    statusLabel: 'Dernier statut confirmé',
    placeLabel: 'Dernier hôtel confirmé',
    co2Label: 'Comparaison CO₂e',
    codeLabel: 'Code de la bouteille',
    unavailable: 'Pas encore disponible',
    co2Pending: 'Sera mesuré pendant le pilote',
    co2Scope: 'Emballage · Lavage · Transport',
    methodTitle: 'Comment nous calculons l’impact',
    methodText:
      'Nous comparons les émissions du système d’origine de l’hôtel à celles d’AYVO pour la même quantité de produit livré. Pour AYVO, nous comptons une seule fois la fabrication de la bouteille et de la pompe, ainsi que le lavage, l’emballage des recharges, le transport aller-retour vers l’hôtel et la fin de vie.',
    methodBasis: 'Base méthodologique :',
    methodWri: WRI,
    methodContext: 'Contexte de recherche :',
    methodStudy: 'Obersteiner et al. – une étude menée à Lisbonne et Ponta Delgada',
    methodStudyNote:
      '(un autre système de plastiques ; ses valeurs ne sont pas transposées à AYVO).',
    methodPilot:
      'Aucun chiffre n’est affiché tant qu’AYVO ne dispose pas de données pilotes mesurées et d’un calcul approuvé.',
  },
  es: {
    languageSwitch: 'Idioma',
    eyebrow: 'Botella reutilizable AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Hecha para volver. Una y otra vez.'
        : n === 1
          ? 'Un viaje. Una botella.'
          : `${n} viajes. Una botella.`,
    inviteLead: 'Forma parte del viaje de reutilización de esta botella.',
    inviteText:
      'Su estancia es una parada del camino. Cuando la botella se vacía, su hotel la devuelve a AYVO. La lavamos y la volvemos a llenar para futuros huéspedes.',
    visualAlt: 'Ilustración de una botella reutilizable AYVO (no es un producto concreto)',
    photoAlt: (product: string, volume: string) => `Botella ${product}, ${volume}`,
    visualCaption: 'Ilustración',
    cyclesLabel: 'Ciclos de reutilización completados',
    statusLabel: 'Último estado confirmado',
    placeLabel: 'Último hotel confirmado',
    co2Label: 'Comparación de CO₂e',
    codeLabel: 'Código de la botella',
    unavailable: 'Aún no disponible',
    co2Pending: 'Se medirá en el piloto',
    co2Scope: 'Envases · Lavado · Transporte',
    methodTitle: 'Cómo calculamos el impacto',
    methodText:
      'Comparamos las emisiones del sistema original del hotel con las de AYVO para la misma cantidad de producto entregado. En AYVO contamos una sola vez la fabricación de la botella y la bomba, además del lavado, el envase de las recargas, el transporte de ida y vuelta al hotel y el fin de vida.',
    methodBasis: 'Base metodológica:',
    methodWri: WRI,
    methodContext: 'Contexto de investigación:',
    methodStudy: 'Obersteiner et al. – un estudio de Lisboa y Ponta Delgada',
    methodStudyNote: '(un sistema de plásticos distinto; sus valores no se trasladan a AYVO).',
    methodPilot:
      'No mostramos ninguna cifra hasta que AYVO disponga de datos medidos del piloto y de un cálculo aprobado.',
  },
  it: {
    languageSwitch: 'Lingua',
    eyebrow: 'Bottiglia riutilizzabile AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Fatta per tornare. Ancora e ancora.'
        : n === 1
          ? 'Un viaggio. Una bottiglia.'
          : `${n} viaggi. Una bottiglia.`,
    inviteLead: 'Fa parte del viaggio di riutilizzo di questa bottiglia.',
    inviteText:
      'Il suo soggiorno è una tappa del percorso. Quando la bottiglia è vuota, l’hotel la rimanda ad AYVO. La laviamo e la riempiamo di nuovo per i prossimi ospiti.',
    visualAlt: 'Illustrazione di una bottiglia riutilizzabile AYVO (non un prodotto specifico)',
    photoAlt: (product: string, volume: string) => `Bottiglia ${product}, ${volume}`,
    visualCaption: 'Illustrazione',
    cyclesLabel: 'Cicli di riutilizzo completati',
    statusLabel: 'Ultimo stato confermato',
    placeLabel: 'Ultimo hotel confermato',
    co2Label: 'Confronto CO₂e',
    codeLabel: 'Codice della bottiglia',
    unavailable: 'Non ancora disponibile',
    co2Pending: 'Sarà misurato nel progetto pilota',
    co2Scope: 'Imballaggio · Lavaggio · Trasporto',
    methodTitle: 'Come calcoliamo l’impatto',
    methodText:
      'Confrontiamo le emissioni del sistema originale dell’hotel con quelle di AYVO per la stessa quantità di prodotto consegnato. Per AYVO contiamo una sola volta la produzione della bottiglia e della pompa, poi il lavaggio, l’imballaggio delle ricariche, il trasporto verso l’hotel e ritorno e il fine vita.',
    methodBasis: 'Base metodologica:',
    methodWri: WRI,
    methodContext: 'Contesto di ricerca:',
    methodStudy: 'Obersteiner et al. – uno studio di Lisbona e Ponta Delgada',
    methodStudyNote:
      '(un sistema di plastiche diverso; i suoi valori non vengono trasferiti ad AYVO).',
    methodPilot:
      'Nessuna cifra viene mostrata finché AYVO non dispone di dati misurati nel pilota e di un calcolo approvato.',
  },
  pl: {
    languageSwitch: 'Język',
    eyebrow: 'Butelka wielokrotnego użytku AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Stworzona, by wracać. Raz za razem.'
        : n === 1
          ? 'Jedna podróż. Wciąż ta sama butelka.'
          : `${n} ${plJourneys(n)}. Wciąż ta sama butelka.`,
    inviteLead: 'Jesteś częścią podróży tej butelki wielokrotnego użytku.',
    inviteText:
      'Twój pobyt to jeden z przystanków na tej drodze. Gdy butelka się opróżni, hotel odsyła ją do AYVO. Myjemy ją i ponownie napełniamy dla kolejnych gości.',
    visualAlt: 'Ilustracja butelki wielokrotnego użytku AYVO (nie konkretny produkt)',
    photoAlt: (product: string, volume: string) => `Butelka ${product}, ${volume}`,
    visualCaption: 'Ilustracja',
    cyclesLabel: 'Ukończone cykle ponownego użycia',
    statusLabel: 'Ostatni potwierdzony status',
    placeLabel: 'Ostatni potwierdzony hotel',
    co2Label: 'Porównanie CO₂e',
    codeLabel: 'Kod butelki',
    unavailable: 'Jeszcze niedostępne',
    co2Pending: 'Zostanie zmierzone w pilotażu',
    co2Scope: 'Opakowania · Mycie · Transport',
    methodTitle: 'Jak obliczamy wpływ',
    methodText:
      'Porównujemy emisje dotychczasowego systemu hotelu z emisjami AYVO dla tej samej ilości dostarczonego produktu. W przypadku AYVO jednorazowo liczymy produkcję butelki i pompki, a także mycie, opakowania uzupełnień, transport do hotelu i z powrotem oraz koniec życia.',
    methodBasis: 'Podstawa metodyczna:',
    methodWri: WRI,
    methodContext: 'Kontekst badawczy:',
    methodStudy: 'Obersteiner i in. – badanie z Lizbony i Ponta Delgady',
    methodStudyNote: '(inny system tworzyw sztucznych; jego wartości nie są przenoszone na AYVO).',
    methodPilot:
      'Nie podajemy żadnej liczby, dopóki AYVO nie będzie mieć zmierzonych danych z pilotażu i zatwierdzonych obliczeń.',
  },
  nl: {
    languageSwitch: 'Taal',
    eyebrow: 'Herbruikbare AYVO-fles',
    headline: (n: number) =>
      n === 0
        ? 'Gemaakt om terug te komen. Keer op keer.'
        : n === 1
          ? 'Eén reis. Eén fles.'
          : `${n} reizen. Eén fles.`,
    inviteLead: 'Je bent onderdeel van de hergebruikreis van deze fles.',
    inviteText:
      'Jouw verblijf is één halte onderweg. Als de fles leeg is, stuurt je hotel hem terug naar AYVO. Wij wassen hem en vullen hem opnieuw voor toekomstige gasten.',
    visualAlt: 'Illustratie van een herbruikbare AYVO-fles (geen specifiek product)',
    photoAlt: (product: string, volume: string) => `Fles ${product}, ${volume}`,
    visualCaption: 'Illustratie',
    cyclesLabel: 'Voltooide hergebruikcycli',
    statusLabel: 'Laatst bevestigde status',
    placeLabel: 'Laatst bevestigd hotel',
    co2Label: 'CO₂e-vergelijking',
    codeLabel: 'Flescode',
    unavailable: 'Nog niet beschikbaar',
    co2Pending: 'Wordt gemeten in de pilot',
    co2Scope: 'Verpakking · Wassen · Transport',
    methodTitle: 'Hoe we de impact berekenen',
    methodText:
      'We vergelijken de uitstoot van het oorspronkelijke systeem van het hotel met die van AYVO voor dezelfde hoeveelheid geleverd product. Voor AYVO tellen we de productie van fles en pomp één keer, plus het wassen, de verpakking van navullingen, het transport naar het hotel en terug en het einde van de levensduur.',
    methodBasis: 'Methodische basis:',
    methodWri: WRI,
    methodContext: 'Onderzoekscontext:',
    methodStudy: 'Obersteiner et al. – een studie uit Lissabon en Ponta Delgada',
    methodStudyNote: '(een ander kunststofsysteem; de waarden worden niet op AYVO toegepast).',
    methodPilot:
      'We tonen geen cijfer zolang AYVO geen gemeten pilotgegevens en een goedgekeurde berekening heeft.',
  },
  sv: {
    languageSwitch: 'Språk',
    eyebrow: 'Återanvändbar AYVO-flaska',
    headline: (n: number) =>
      n === 0
        ? 'Gjord för att komma tillbaka. Om och om igen.'
        : n === 1
          ? 'En resa. En flaska.'
          : `${n} resor. En flaska.`,
    inviteLead: 'Du är en del av den här flaskans återanvändningsresa.',
    inviteText:
      'Din vistelse är ett stopp på vägen. När flaskan är tom skickar hotellet tillbaka den till AYVO. Vi rengör den och fyller den igen för kommande gäster.',
    visualAlt: 'Illustration av en återanvändbar AYVO-flaska (inte en specifik produkt)',
    photoAlt: (product: string, volume: string) => `Flaska ${product}, ${volume}`,
    visualCaption: 'Illustration',
    cyclesLabel: 'Slutförda återanvändningscykler',
    statusLabel: 'Senast bekräftade status',
    placeLabel: 'Senast bekräftade hotell',
    co2Label: 'CO₂e-jämförelse',
    codeLabel: 'Flaskkod',
    unavailable: 'Inte tillgängligt ännu',
    co2Pending: 'Mäts i pilotprojektet',
    co2Scope: 'Förpackning · Rengöring · Transport',
    methodTitle: 'Så beräknar vi påverkan',
    methodText:
      'Vi jämför utsläppen från hotellets ursprungliga system med AYVO:s för samma mängd levererad produkt. För AYVO räknar vi tillverkningen av flaska och pump en gång, samt rengöring, förpackning av påfyllning, transport till hotellet och tillbaka och slutet av livscykeln.',
    methodBasis: 'Metodunderlag:',
    methodWri: WRI,
    methodContext: 'Forskningskontext:',
    methodStudy: 'Obersteiner m.fl. – en studie från Lissabon och Ponta Delgada',
    methodStudyNote: '(ett annat plastsystem; dess värden överförs inte till AYVO).',
    methodPilot: 'Ingen siffra visas förrän AYVO har uppmätta pilotdata och en godkänd beräkning.',
  },
  da: {
    languageSwitch: 'Sprog',
    eyebrow: 'Genbrugelig AYVO-flaske',
    headline: (n: number) =>
      n === 0
        ? 'Skabt til at komme tilbage. Igen og igen.'
        : n === 1
          ? 'Én rejse. Én flaske.'
          : `${n} rejser. Én flaske.`,
    inviteLead: 'Du er en del af denne flaskes genbrugsrejse.',
    inviteText:
      'Dit ophold er ét stop på vejen. Når flasken er tom, sender dit hotel den tilbage til AYVO. Vi vasker den og fylder den igen til kommende gæster.',
    visualAlt: 'Illustration af en genbrugelig AYVO-flaske (ikke et bestemt produkt)',
    photoAlt: (product: string, volume: string) => `Flaske ${product}, ${volume}`,
    visualCaption: 'Illustration',
    cyclesLabel: 'Gennemførte genbrugscyklusser',
    statusLabel: 'Senest bekræftede status',
    placeLabel: 'Senest bekræftede hotel',
    co2Label: 'CO₂e-sammenligning',
    codeLabel: 'Flaskekode',
    unavailable: 'Endnu ikke tilgængelig',
    co2Pending: 'Måles i pilotprojektet',
    co2Scope: 'Emballage · Vask · Transport',
    methodTitle: 'Sådan beregner vi påvirkningen',
    methodText:
      'Vi sammenligner udledningerne fra hotellets oprindelige system med AYVO’s for den samme mængde leveret produkt. For AYVO tæller vi produktionen af flaske og pumpe én gang samt vask, emballage til genopfyldning, transport til hotellet og tilbage og bortskaffelse.',
    methodBasis: 'Metodisk grundlag:',
    methodWri: WRI,
    methodContext: 'Forskningskontekst:',
    methodStudy: 'Obersteiner et al. – et studie fra Lissabon og Ponta Delgada',
    methodStudyNote: '(et andet plastsystem; værdierne overføres ikke til AYVO).',
    methodPilot: 'Der vises intet tal, før AYVO har målte pilotdata og en godkendt beregning.',
  },
  nb: {
    languageSwitch: 'Språk',
    eyebrow: 'Gjenbrukbar AYVO-flaske',
    headline: (n: number) =>
      n === 0
        ? 'Laget for å komme tilbake. Igjen og igjen.'
        : n === 1
          ? 'Én reise. Én flaske.'
          : `${n} reiser. Én flaske.`,
    inviteLead: 'Du er en del av denne flaskens gjenbruksreise.',
    inviteText:
      'Oppholdet ditt er ett stopp på veien. Når flasken er tom, sender hotellet den tilbake til AYVO. Vi vasker den og fyller den på nytt for nye gjester.',
    visualAlt: 'Illustrasjon av en gjenbrukbar AYVO-flaske (ikke et bestemt produkt)',
    photoAlt: (product: string, volume: string) => `Flaske ${product}, ${volume}`,
    visualCaption: 'Illustrasjon',
    cyclesLabel: 'Fullførte gjenbrukssykluser',
    statusLabel: 'Sist bekreftede status',
    placeLabel: 'Sist bekreftede hotell',
    co2Label: 'CO₂e-sammenligning',
    codeLabel: 'Flaskekode',
    unavailable: 'Ikke tilgjengelig ennå',
    co2Pending: 'Måles i pilotprosjektet',
    co2Scope: 'Emballasje · Vask · Transport',
    methodTitle: 'Slik beregner vi påvirkningen',
    methodText:
      'Vi sammenligner utslippene fra hotellets opprinnelige system med AYVOs for samme mengde levert produkt. For AYVO teller vi produksjonen av flaske og pumpe én gang, i tillegg til vask, emballasje for påfyll, transport til hotellet og tilbake og avhending.',
    methodBasis: 'Metodisk grunnlag:',
    methodWri: WRI,
    methodContext: 'Forskningskontekst:',
    methodStudy: 'Obersteiner mfl. – en studie fra Lisboa og Ponta Delgada',
    methodStudyNote: '(et annet plastsystem; verdiene overføres ikke til AYVO).',
    methodPilot: 'Ingen tall vises før AYVO har målte pilotdata og en godkjent beregning.',
  },
  pt: {
    languageSwitch: 'Idioma',
    eyebrow: 'Garrafa reutilizável AYVO',
    headline: (n: number) =>
      n === 0
        ? 'Feita para voltar. Uma e outra vez.'
        : n === 1
          ? 'Uma viagem. Uma garrafa.'
          : `${n} viagens. Uma garrafa.`,
    inviteLead: 'Faz parte da viagem de reutilização desta garrafa.',
    inviteText:
      'A sua estadia é uma paragem pelo caminho. Quando a garrafa fica vazia, o hotel devolve-a à AYVO. Lavamo-la e voltamos a enchê-la para os próximos hóspedes.',
    visualAlt: 'Ilustração de uma garrafa reutilizável AYVO (não é um produto específico)',
    photoAlt: (product: string, volume: string) => `Garrafa ${product}, ${volume}`,
    visualCaption: 'Ilustração',
    cyclesLabel: 'Ciclos de reutilização concluídos',
    statusLabel: 'Último estado confirmado',
    placeLabel: 'Último hotel confirmado',
    co2Label: 'Comparação de CO₂e',
    codeLabel: 'Código da garrafa',
    unavailable: 'Ainda não disponível',
    co2Pending: 'Será medido no piloto',
    co2Scope: 'Embalagem · Lavagem · Transporte',
    methodTitle: 'Como calculamos o impacto',
    methodText:
      'Comparamos as emissões do sistema original do hotel com as da AYVO para a mesma quantidade de produto entregue. Na AYVO contamos uma única vez a produção da garrafa e da bomba, bem como a lavagem, a embalagem das recargas, o transporte de ida e volta ao hotel e o fim de vida.',
    methodBasis: 'Base metodológica:',
    methodWri: WRI,
    methodContext: 'Contexto de investigação:',
    methodStudy: 'Obersteiner et al. – um estudo de Lisboa e Ponta Delgada',
    methodStudyNote:
      '(um sistema de plásticos diferente; os seus valores não são transpostos para a AYVO).',
    methodPilot:
      'Não mostramos nenhum valor enquanto a AYVO não tiver dados medidos do piloto e um cálculo aprovado.',
  },
  fi: {
    languageSwitch: 'Kieli',
    eyebrow: 'Uudelleenkäytettävä AYVO-pullo',
    headline: (n: number) =>
      n === 0
        ? 'Tehty palaamaan. Yhä uudelleen.'
        : n === 1
          ? 'Yksi matka. Yksi pullo.'
          : `${n} matkaa. Yksi pullo.`,
    inviteLead: 'Olet osa tämän pullon uudelleenkäytön matkaa.',
    inviteText:
      'Vierailusi on yksi pysähdys matkan varrella. Kun pullo on tyhjä, hotelli lähettää sen takaisin AYVOlle. Pesemme sen ja täytämme sen uudelleen tuleville vieraille.',
    visualAlt: 'Kuva uudelleenkäytettävästä AYVO-pullosta (ei tietty tuote)',
    photoAlt: (product: string, volume: string) => `Pullo ${product}, ${volume}`,
    visualCaption: 'Kuvitus',
    cyclesLabel: 'Päättyneet uudelleenkäyttökierrot',
    statusLabel: 'Viimeksi vahvistettu tila',
    placeLabel: 'Viimeksi vahvistettu hotelli',
    co2Label: 'CO₂e-vertailu',
    codeLabel: 'Pullon koodi',
    unavailable: 'Ei vielä saatavilla',
    co2Pending: 'Mitataan pilotissa',
    co2Scope: 'Pakkaukset · Pesu · Kuljetus',
    methodTitle: 'Näin laskemme vaikutuksen',
    methodText:
      'Vertaamme hotellin alkuperäisen järjestelmän päästöjä AYVOn päästöihin samalle määrälle toimitettua tuotetta. AYVOn osalta laskemme pullon ja pumpun valmistuksen kerran sekä pesun, täyttöpakkaukset, kuljetuksen hotelliin ja takaisin sekä käytöstä poiston.',
    methodBasis: 'Menetelmän perusta:',
    methodWri: WRI,
    methodContext: 'Tutkimustausta:',
    methodStudy: 'Obersteiner ym. – tutkimus Lissabonista ja Ponta Delgadasta',
    methodStudyNote: '(eri muovijärjestelmä; sen arvoja ei siirretä AYVOon).',
    methodPilot:
      'Lukua ei näytetä ennen kuin AYVOlla on mitattua pilottidataa ja hyväksytty laskelma.',
  },
} satisfies Record<string, PassportTexts>;
