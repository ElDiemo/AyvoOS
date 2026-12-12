/** Finance → Výsledek AYVO (ADR 0050 §5). */
export const resultCs = {
  title: 'Výsledek AYVO',
  subtitle:
    'Výsledek měsíce z fakturovaného výnosu a nákladů vypočtených ze sazeb a naměřených množství. Každá částka ukazuje svůj původ; co chybí, je vidět a nikdy se nepočítá jako nula.',
  month: 'Měsíc',
  show: 'Zobrazit',
  testApart:
    'Měsíc má TESTOVACÍ faktury: jsou uvedené zvlášť a nezapočítávají se do výnosu ani výsledku.',
  incomplete:
    'Výsledek je NEÚPLNÝ: některé částky chybí (sazba, doprava). Příspěvek, provozní výsledek ani % se proto neuvádějí.',
  complete: 'Všechny částky jsou dostupné.',
  groups: {
    REVENUE: 'Výnos',
    TEST_REVENUE: 'TESTOVACÍ faktury (mimo výsledek)',
    DIRECT: 'Přímé náklady',
    OVERHEAD: 'Režie AYVO (jednou za firmu)',
  } as Record<string, string>,
  origin: {
    INVOICED: 'fakturováno',
    CALCULATED: 'vypočteno ze sazby',
    CONFIRMED: 'ručně potvrzeno',
    PLANNED: 'plán',
  } as Record<string, string>,
  status: { MISSING_RATE: 'Chybí sazba', NOT_AVAILABLE: 'Nedostupné' } as Record<string, string>,
  unknown: 'Neúplné – chybí částky',
  partial: (amount: string) => `Dostupné částky (neúplné): ${amount}`,
  totals: {
    revenue: 'Výnos bez DPH',
    direct: 'Přímé náklady',
    contribution: 'Příspěvek',
    overhead: 'Režie',
    operatingResult: 'Provozní výsledek',
    operatingPercent: 'Provozní výsledek v % výnosu',
  },
  otherCurrencies: 'Fakturováno v jiné měně (nepřepočítává se, mimo výsledek):',
  plan: 'Plán: zatím není – bude ze schválené kalkulace Akvizice.',
  none: '—',
};
