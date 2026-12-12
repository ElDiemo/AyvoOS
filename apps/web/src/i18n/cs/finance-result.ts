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
    transport: 'Doprava – dopravní sazby zatím nejsou k dispozici (výpočet dopravy je nedostupný).',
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
