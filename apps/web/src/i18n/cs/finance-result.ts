/** Finance → Výsledek AYVO (ADR 0050 §5). */
export const resultCs = {
  title: 'Výsledek AYVO',
  subtitle: 'Výsledek měsíce: fakturovaný výnos proti nákladům ze sazeb a naměřených množství.',
  month: 'Měsíc',
  show: 'Zobrazit',
  main: {
    revenue: 'Výnos bez DPH',
    costs: 'Náklady',
    result: 'Provozní výsledek',
  },
  costsHint: 'přímé náklady + režie',
  percent: (p: string) => `${p.replace('.', ',')} % z výnosu`,
  unknown: 'Neúplné',
  partial: (amount: string) => `Zatím známo: ${amount} (dílčí součet)`,
  resultUnknown: 'Bez úplných nákladů se výsledek ani marže neuvádějí.',
  status: {
    complete: 'Úplné – všechny částky jsou známé.',
    incomplete: (n: number) =>
      `Neúplné – chybí ${n} ${n === 1 ? 'položka' : n >= 2 && n <= 4 ? 'položky' : 'položek'}.`,
  },
  fill: {
    title: 'Doplnit',
    rate: (label: string) => `Zadat sazbu: ${label}`,
    transport: 'Doprava – pohyby dopravy nejsou k dispozici (výpočet dopravy je nedostupný).',
    transportLine: (label: string) => `${label}: doplnit trasu nebo sazbu`,
  },
  transport: {
    title: 'Doprava podle zásilek',
    summary: (n: number, unpriced: number) =>
      unpriced === 0 ? `${n} pohybů, všechny oceněné` : `${n} pohybů, neoceněno ${unpriced}`,
    direction: { OUTBOUND: 'Tam', RETURN: 'Svoz' } as Record<string, string>,
    source: { HOTEL: 'výjimka hotelu', ZONE: 'výchozí trasa' } as Record<string, string>,
    crates: (n: number) => `${n} ${n === 1 ? 'bedna' : n >= 2 && n <= 4 ? 'bedny' : 'beden'}`,
    test: 'TEST',
    status: {
      OK: '',
      NO_ROUTE: 'Chybí trasa',
      AMBIGUOUS: 'Více tras – nejednoznačné',
      RATE_ELSEWHERE: 'Sazba výjimky je pro jinou provozovnu nebo zemi',
      MISSING_RATE: 'Chybí platná sazba',
      MISSING_WEIGHT: 'Chybí hmotnost (paleta)',
      NO_BAND: 'Mimo pásma sazby',
      TEST_RATE: 'Jen TESTOVACÍ sazba – nezapočteno',
      UNCONFIRMED_RETURN: 'Svoz bez dokladu přepravy – nezapočteno',
    } as Record<string, string>,
    estimate: (amount: string) => `odhad ${amount}`,
  },
  breakdown: 'Rozpis',
  groups: {
    REVENUE: 'Výnos',
    DIRECT: 'Přímé náklady',
    OVERHEAD: 'Režie AYVO (jednou za firmu)',
  } as Record<string, string>,
  origin: {
    INVOICED: 'fakturováno',
    CALCULATED: 'ze sazby',
    CONFIRMED: 'ručně potvrzeno',
    PLANNED: 'plán',
  } as Record<string, string>,
  lineStatus: { MISSING_RATE: 'Chybí sazba', NOT_AVAILABLE: 'Nedostupné' } as Record<
    string,
    string
  >,
  test: {
    title: 'TESTOVACÍ faktury',
    note: 'Jen pro kontrolu – nezapočítávají se do výnosu, nákladů ani výsledku.',
  },
  otherCurrencies: 'Fakturováno v jiné měně (bez přepočtu, mimo výsledek):',
  none: '—',
};
