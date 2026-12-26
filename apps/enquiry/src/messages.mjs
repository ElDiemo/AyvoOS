// The two e-mails of an enquiry (ADR 0054), plain text only.
// - The notification to AYVO (Czech, the internal language): every field, Reply-To = the sender.
// - The confirmation to the sender, in the page's language: short, WITHOUT the message content, so
//   the form can never be used to send arbitrary text to a third party.

const SEGMENT_CS = {
  hospitality: 'AYVO Hospitality',
  care: 'AYVO Care',
  workplace: 'AYVO Workplace',
  active: 'AYVO Active',
  education: 'AYVO Education',
  health: 'AYVO Health',
  groups: 'Pro skupiny',
  other: 'Jiné / partnerství',
};

const prague = (iso) =>
  `${new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))} (Praha)`;

export function notification(item, { devPrefix }) {
  const e = item.enquiry;
  const rows = [
    ['Oblast', SEGMENT_CS[e.segment]],
    ['Organizace', e.organisation],
    ['Země', e.country],
    ['Počet lokalit', e.sites],
    ['Počet pokojů', e.rooms],
    ['Velikost provozu', e.size],
    ['Kontaktní osoba', e.name],
    ['E-mail', e.email],
    ['Telefon', e.phone],
    ['Jazyk stránky', e.lang],
  ].filter(([, v]) => v !== undefined && v !== '');
  const text = [
    `Nová poptávka z webu ayvo.co (${item.id}, přijato ${prague(item.createdAt)}).`,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Zpráva:',
    e.message || '—',
    '',
    `Informace o zpracování osobních údajů: potvrzeno ve formuláři (${item.consentAt}, verze textu ${item.consentVersion}); právní základ dle zásad, nikoli souhlas.`,
    'Odpovědí na tento e-mail píšete přímo tazateli.',
  ].join('\n');
  return {
    subject: `${devPrefix}Poptávka z webu – ${SEGMENT_CS[e.segment]} – ${e.organisation}`.slice(
      0,
      200,
    ),
    text,
  };
}

const CONFIRM = {
  en: [
    'Your enquiry to AYVO',
    'Thank you – we have received your enquiry and will get back to you.',
  ],
  cs: ['Vaše poptávka u AYVO', 'Děkujeme – vaši poptávku jsme přijali a ozveme se vám.'],
  de: [
    'Ihre Anfrage an AYVO',
    'Vielen Dank – wir haben Ihre Anfrage erhalten und melden uns bei Ihnen.',
  ],
  fr: [
    'Votre demande à AYVO',
    'Merci – nous avons bien reçu votre demande et reviendrons vers vous.',
  ],
  es: ['Su consulta a AYVO', 'Gracias – hemos recibido su consulta y le responderemos.'],
  it: [
    'La vostra richiesta ad AYVO',
    'Grazie – abbiamo ricevuto la vostra richiesta e vi ricontatteremo.',
  ],
  pl: ['Twoje zapytanie do AYVO', 'Dziękujemy – otrzymaliśmy Twoje zapytanie i odezwiemy się.'],
  nl: [
    'Uw aanvraag bij AYVO',
    'Dank u – we hebben uw aanvraag ontvangen en nemen contact met u op.',
  ],
  sv: [
    'Din förfrågan till AYVO',
    'Tack – vi har tagit emot din förfrågan och återkommer till dig.',
  ],
  da: [
    'Din henvendelse til AYVO',
    'Tak – vi har modtaget din henvendelse og vender tilbage til dig.',
  ],
  nb: [
    'Din henvendelse til AYVO',
    'Takk – vi har mottatt henvendelsen din og tar kontakt med deg.',
  ],
  pt: ['O seu pedido à AYVO', 'Obrigado – recebemos o seu pedido e entraremos em contacto.'],
  fi: [
    'Tiedustelusi AYVOlle',
    'Kiitos – olemme vastaanottaneet tiedustelusi ja otamme sinuun yhteyttä.',
  ],
};

const NOT_YOU = {
  en: 'If you did not send this enquiry, you can ignore this e-mail.',
  cs: 'Pokud jste poptávku neodeslali, můžete tento e-mail ignorovat.',
  de: 'Wenn Sie diese Anfrage nicht gesendet haben, können Sie diese E-Mail ignorieren.',
  fr: "Si vous n'avez pas envoyé cette demande, vous pouvez ignorer cet e-mail.",
  es: 'Si no ha enviado esta consulta, puede ignorar este correo.',
  it: 'Se non avete inviato questa richiesta, potete ignorare questa e-mail.',
  pl: 'Jeśli to nie Ty wysłałeś zapytanie, możesz zignorować tę wiadomość.',
  nl: 'Hebt u deze aanvraag niet verstuurd, dan kunt u deze e-mail negeren.',
  sv: 'Om du inte har skickat förfrågan kan du bortse från det här mejlet.',
  da: 'Hvis du ikke har sendt henvendelsen, kan du se bort fra denne e-mail.',
  nb: 'Hvis du ikke sendte henvendelsen, kan du se bort fra denne e-posten.',
  pt: 'Se não enviou este pedido, pode ignorar este e-mail.',
  fi: 'Jos et lähettänyt tiedustelua, voit jättää tämän viestin huomiotta.',
};

// What the sender gets back (owner 2026-12-22: "almost no information"): a summary of the
// structured fields only — never the free-text message or the phone, so the form cannot carry
// arbitrary text to a third party; each echoed value is cut to 120 characters. Replies go to
// hello@ayvo.co (Reply-To). Facts only: no promised response time.
const L = {
  en: {
    sum: 'Your enquiry',
    area: 'Area',
    org: 'Organisation',
    country: 'Country',
    name: 'Contact person',
    sites: 'Number of sites',
    rooms: 'Number of rooms',
    size: 'Size of the operation',
    next: 'What happens next',
    nextP:
      'We read every enquiry and reply to this e-mail address with a proposal for the next steps. To add anything, simply reply to this e-mail.',
    msg: 'Your message has been passed on to our team.',
    privacy: 'How we handle your data',
    groups: 'AYVO for groups',
    other: 'Other / partnership',
    path: '',
  },
  cs: {
    sum: 'Vaše poptávka',
    area: 'Oblast',
    org: 'Organizace',
    country: 'Země',
    name: 'Kontaktní osoba',
    sites: 'Počet lokalit',
    rooms: 'Počet pokojů',
    size: 'Velikost provozu',
    next: 'Co bude dál',
    nextP:
      'Každou poptávku čteme a odpovíme na tuto e-mailovou adresu s návrhem dalšího postupu. Chcete-li něco doplnit, stačí na tento e-mail odpovědět.',
    msg: 'Vaši zprávu jsme předali našemu týmu.',
    privacy: 'Jak zacházíme s vašimi údaji',
    groups: 'AYVO pro skupiny',
    other: 'Jiné / partnerství',
    path: 'cz/',
  },
  de: {
    sum: 'Ihre Anfrage',
    area: 'Bereich',
    org: 'Organisation',
    country: 'Land',
    name: 'Ansprechperson',
    sites: 'Anzahl der Standorte',
    rooms: 'Anzahl der Zimmer',
    size: 'Größe des Betriebs',
    next: 'Wie es weitergeht',
    nextP:
      'Wir lesen jede Anfrage und antworten an diese E-Mail-Adresse mit einem Vorschlag für die nächsten Schritte. Möchten Sie etwas ergänzen, antworten Sie einfach auf diese E-Mail.',
    msg: 'Ihre Nachricht haben wir an unser Team weitergegeben.',
    privacy: 'Wie wir mit Ihren Daten umgehen',
    groups: 'AYVO für Gruppen',
    other: 'Sonstiges / Partnerschaft',
    path: 'de/',
  },
  fr: {
    sum: 'Votre demande',
    area: 'Domaine',
    org: 'Organisation',
    country: 'Pays',
    name: 'Personne de contact',
    sites: 'Nombre de sites',
    rooms: 'Nombre de chambres',
    size: "Taille de l'exploitation",
    next: 'La suite',
    nextP:
      'Nous lisons chaque demande et répondons à cette adresse e-mail avec une proposition pour la suite. Pour ajouter un élément, répondez simplement à cet e-mail.',
    msg: 'Votre message a été transmis à notre équipe.',
    privacy: 'Comment nous traitons vos données',
    groups: 'AYVO pour les groupes',
    other: 'Autre / partenariat',
    path: 'fr/',
  },
  es: {
    sum: 'Su consulta',
    area: 'Ámbito',
    org: 'Organización',
    country: 'País',
    name: 'Persona de contacto',
    sites: 'Número de centros',
    rooms: 'Número de habitaciones',
    size: 'Tamaño del establecimiento',
    next: 'Próximos pasos',
    nextP:
      'Leemos cada consulta y respondemos a esta dirección de correo con una propuesta de próximos pasos. Si desea añadir algo, basta con responder a este correo.',
    msg: 'Hemos trasladado su mensaje a nuestro equipo.',
    privacy: 'Cómo tratamos sus datos',
    groups: 'AYVO para grupos',
    other: 'Otro / colaboración',
    path: 'es/',
  },
  it: {
    sum: 'La vostra richiesta',
    area: 'Ambito',
    org: 'Organizzazione',
    country: 'Paese',
    name: 'Persona di contatto',
    sites: 'Numero di sedi',
    rooms: 'Numero di camere',
    size: 'Dimensioni della struttura',
    next: 'Prossimi passi',
    nextP:
      'Leggiamo ogni richiesta e rispondiamo a questo indirizzo e-mail con una proposta per i prossimi passi. Per aggiungere qualcosa, basta rispondere a questa e-mail.',
    msg: 'Il vostro messaggio è stato inoltrato al nostro team.',
    privacy: 'Come trattiamo i vostri dati',
    groups: 'AYVO per i gruppi',
    other: 'Altro / partnership',
    path: 'it/',
  },
  pl: {
    sum: 'Twoje zapytanie',
    area: 'Obszar',
    org: 'Organizacja',
    country: 'Kraj',
    name: 'Osoba kontaktowa',
    sites: 'Liczba lokalizacji',
    rooms: 'Liczba pokoi',
    size: 'Wielkość obiektu',
    next: 'Co dalej',
    nextP:
      'Czytamy każde zapytanie i odpowiadamy na ten adres e-mail z propozycją dalszych kroków. Jeśli chcesz coś dodać, po prostu odpowiedz na tę wiadomość.',
    msg: 'Twoją wiadomość przekazaliśmy naszemu zespołowi.',
    privacy: 'Jak przetwarzamy Twoje dane',
    groups: 'AYVO dla grup',
    other: 'Inne / partnerstwo',
    path: 'pl/',
  },
  nl: {
    sum: 'Uw aanvraag',
    area: 'Sector',
    org: 'Organisatie',
    country: 'Land',
    name: 'Contactpersoon',
    sites: 'Aantal locaties',
    rooms: 'Aantal kamers',
    size: 'Omvang van de organisatie',
    next: 'Hoe het verder gaat',
    nextP:
      'We lezen elke aanvraag en antwoorden op dit e-mailadres met een voorstel voor de volgende stappen. Wilt u iets toevoegen, beantwoord dan gewoon deze e-mail.',
    msg: 'Uw bericht is doorgegeven aan ons team.',
    privacy: 'Hoe we met uw gegevens omgaan',
    groups: 'AYVO voor groepen',
    other: 'Overig / samenwerking',
    path: 'nl/',
  },
  sv: {
    sum: 'Din förfrågan',
    area: 'Område',
    org: 'Organisation',
    country: 'Land',
    name: 'Kontaktperson',
    sites: 'Antal platser',
    rooms: 'Antal rum',
    size: 'Verksamhetens storlek',
    next: 'Så går det till',
    nextP:
      'Vi läser varje förfrågan och svarar till den här e-postadressen med ett förslag på nästa steg. Vill du lägga till något svarar du bara på det här mejlet.',
    msg: 'Ditt meddelande har lämnats vidare till vårt team.',
    privacy: 'Hur vi hanterar dina uppgifter',
    groups: 'AYVO för koncerner',
    other: 'Annat / partnerskap',
    path: 'sv/',
  },
  da: {
    sum: 'Din henvendelse',
    area: 'Område',
    org: 'Organisation',
    country: 'Land',
    name: 'Kontaktperson',
    sites: 'Antal lokationer',
    rooms: 'Antal værelser',
    size: 'Driftens størrelse',
    next: 'Det sker der nu',
    nextP:
      'Vi læser hver henvendelse og svarer på denne e-mailadresse med et forslag til de næste skridt. Vil du tilføje noget, så svar blot på denne e-mail.',
    msg: 'Din besked er givet videre til vores team.',
    privacy: 'Sådan behandler vi dine oplysninger',
    groups: 'AYVO for grupper',
    other: 'Andet / partnerskab',
    path: 'da/',
  },
  nb: {
    sum: 'Din henvendelse',
    area: 'Område',
    org: 'Organisasjon',
    country: 'Land',
    name: 'Kontaktperson',
    sites: 'Antall steder',
    rooms: 'Antall rom',
    size: 'Virksomhetens størrelse',
    next: 'Dette skjer nå',
    nextP:
      'Vi leser hver henvendelse og svarer til denne e-postadressen med et forslag til neste steg. Vil du legge til noe, svarer du bare på denne e-posten.',
    msg: 'Meldingen din er sendt videre til teamet vårt.',
    privacy: 'Slik behandler vi opplysningene dine',
    groups: 'AYVO for grupper',
    other: 'Annet / partnerskap',
    path: 'no/',
  },
  pt: {
    sum: 'O seu pedido',
    area: 'Área',
    org: 'Organização',
    country: 'País',
    name: 'Pessoa de contacto',
    sites: 'Número de locais',
    rooms: 'Número de quartos',
    size: 'Dimensão da operação',
    next: 'Próximos passos',
    nextP:
      'Lemos cada pedido e respondemos para este endereço de e-mail com uma proposta de próximos passos. Para acrescentar algo, basta responder a este e-mail.',
    msg: 'A sua mensagem foi encaminhada para a nossa equipa.',
    privacy: 'Como tratamos os seus dados',
    groups: 'AYVO para grupos',
    other: 'Outro / parceria',
    path: 'pt/',
  },
  fi: {
    sum: 'Yhteydenottonne',
    area: 'Toimiala',
    org: 'Organisaatio',
    country: 'Maa',
    name: 'Yhteyshenkilö',
    sites: 'Kohteiden määrä',
    rooms: 'Huoneiden määrä',
    size: 'Toiminnan koko',
    next: 'Mitä seuraavaksi',
    nextP:
      'Luemme jokaisen yhteydenoton ja vastaamme tähän sähköpostiosoitteeseen ehdotuksella seuraavista vaiheista. Jos haluatte lisätä jotain, vastatkaa tähän viestiin.',
    msg: 'Viestinne on välitetty tiimillemme.',
    privacy: 'Miten käsittelemme tietojanne',
    groups: 'AYVO ketjuille',
    other: 'Muu / kumppanuus',
    path: 'fi/',
  },
};
const COMPANY = 'REvolaris, s.r.o. · Příčná 1892/4, 110 00 Praha 1 · IČO 23261781';
const cut = (v) => (String(v).length > 120 ? `${String(v).slice(0, 119)}…` : String(v));

export function confirmation(item, { devPrefix }) {
  const e = item.enquiry;
  const lang = e.lang;
  const [subject, line] = CONFIRM[lang];
  const l = L[lang];
  const area =
    e.segment === 'groups' ? l.groups : e.segment === 'other' ? l.other : SEGMENT_CS[e.segment];
  const rows = [
    [l.area, area],
    [l.org, e.organisation],
    [l.country, e.country],
    [l.name, e.name],
    [l.sites, e.sites],
    [l.rooms, e.rooms],
    [l.size, e.size],
  ].filter(([, v]) => v !== undefined && v !== '');
  return {
    subject: `${devPrefix}${subject}`,
    text: [
      line,
      '',
      `${l.sum}:`,
      ...rows.map(([k, v]) => `  ${k}: ${cut(v)}`),
      ...(e.message ? [`  ${l.msg}`] : []),
      '',
      `${l.next}:`,
      l.nextP,
      '',
      NOT_YOU[lang],
      '',
      `${l.privacy}: https://ayvo.co/${l.path}privacy/`,
      '',
      'AYVO · hello@ayvo.co · https://ayvo.co',
      COMPANY,
      `(${item.id})`,
    ].join('\n'),
  };
}
