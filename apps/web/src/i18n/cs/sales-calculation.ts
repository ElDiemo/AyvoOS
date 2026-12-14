/** Obchod → Akvizice → Interní kalkulace (first cut, PROPOSAL-SALES-CALC-TO-CONTRACT §4a). */
export const calculationCs = {
  title: 'Interní kalkulace',
  subtitle:
    'Interní náhled nad zájemcem: nic se neukládá, nevzniká hotel, smlouva ani nic ve Financích. Částky bez DPH.',
  link: 'Interní kalkulace',
  linkHint: 'Náhled obratu, nákladů a příspěvku z ceníku Financí a výchozích tras.',
  noAccess:
    'Kalkulace čte ceník a dopravní trasy Financí: potřebuje oprávnění Nákladové sazby (dnes jen administrátor).',
  inputs: 'Vstupy',
  month: 'Měsíc',
  currency: 'Měna',
  rooms: 'Pokoje',
  roomsHint: (n: number | null) =>
    n === null ? 'zájemce nemá odhad pokojů' : `odhad zájemce: ${n}`,
  price: 'Cena za pokoj a měsíc (prázdné = výchozí ceník)',
  direct: 'Přímé náklady za měsíc, Kč (ruční odhad)',
  site: 'Provozovna',
  country: 'Země',
  postal: 'PSČ',
  crates: 'Beden za měsíc – dodání (odhad)',
  returnCrates: 'Beden za měsíc – svoz (odhad)',
  shipments: 'Zásilek za měsíc – dodání (odhad)',
  returnShipments: 'Zásilek za měsíc – svoz (odhad)',
  shipmentsHint: 'jen pro tarif s poplatkem za zásilku; 1 až počet beden',
  shipmentsMisfit: (direction: 'OUTBOUND' | 'RETURN', why: string) =>
    `${direction === 'OUTBOUND' ? 'Dodání' : 'Svoz'}: ${
      why === 'WITHOUT_CRATES'
        ? 'bez beden není zásilka – zadejte 0 nebo nechte prázdné'
        : why === 'NONE_FOR_CRATES'
          ? 'bedny potřebují aspoň 1 zásilku'
          : 'zásilek může být nejvýše tolik jako beden'
    }.`,
  monthlyEstimate: 'měsíční odhad – není fakturovaná částka',
  commission: 'Provize, % z obratu',
  commissionHint: (fromTerms: string | null) =>
    fromTerms === null
      ? 'podmínky vlastníka nejsou k dispozici – zadejte ručně'
      : `z podmínek vlastníka: ${fromTerms.replace('.', ',')} %`,
  compute: 'Spočítat',
  result: 'Výsledek',
  previousResult: 'Předchozí výsledek',
  stale:
    'Vstupy se od výpočtu změnily: výsledek níže patří k předchozím vstupům. Pro aktuální nabídku klikněte na Spočítat.',
  noPercent: '% nelze (obrat 0)',
  lines: {
    REVENUE: 'Měsíční obrat bez DPH',
    DIRECT: 'Přímé náklady',
    TRANSPORT_OUT: 'Doprava – dodání',
    TRANSPORT_RETURN: 'Doprava – svoz',
    COMMISSION: 'Provize',
  } as Record<string, string>,
  origin: {
    DEFAULT_PRICE_LIST: 'výchozí ceník Financí',
    MANUAL: 'zadáno ručně',
    MANUAL_ESTIMATE: 'ruční odhad',
    ROUTE_RATE: 'výchozí trasa a sazba',
    COMMISSION_TERMS: 'podmínky provize',
    MISSING: 'chybí',
  } as Record<string, string>,
  status: {
    MISSING: 'Chybí',
    NO_ROUTE: 'Chybí trasa',
    AMBIGUOUS: 'Nejednoznačné',
    MISSING_RATE: 'Chybí platná sazba',
    MISSING_WEIGHT: 'Chybí hmotnost (paleta)',
    NO_BAND: 'Mimo pásma',
    TEST_RATE: 'Jen TESTOVACÍ sazba',
    SHIPMENTS_UNKNOWN: 'Chybí počet zásilek',
    SHIPMENTS_INCONSISTENT: 'Zásilky neodpovídají bednám',
  } as Record<string, string>,
  estimate: (a: string) => `odhad ${a} (nezapočteno)`,
  revenue: 'Obrat',
  costs: 'Náklady celkem',
  contribution: 'Očekávaný příspěvek',
  incomplete: 'Neúplné – doplňte chybějící vstupy; příspěvek se z neúplných dat neuvádí.',
  incomparable: 'Obrat je v jiné měně než náklady (Kč): bez přepočtu měn se příspěvek nepočítá.',
  invalid:
    'Zkontrolujte čísla: pokoje (1–100 000) a bedny (0–100 000) jako celá čísla, částky s desetinnou čárkou nebo tečkou a nejvýše 4 desetinnými místy, provize nejvýše 100 %.',
};
