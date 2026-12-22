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
    `Nová poptávka z webu ayvo.co (${item.id}, přijato ${item.createdAt}).`,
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

export function confirmation(item, { devPrefix }) {
  const lang = item.enquiry.lang;
  const [subject, line] = CONFIRM[lang];
  return {
    subject: `${devPrefix}${subject}`,
    text: [
      line,
      '',
      NOT_YOU[lang],
      '',
      'AYVO · hello@ayvo.co · https://ayvo.co',
      `(${item.id})`,
    ].join('\n'),
  };
}
