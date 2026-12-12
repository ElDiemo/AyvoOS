/** Finance → Výsledek AYVO (ADR 0050 §5). */
export const resultCs = {
  title: 'Výsledek AYVO',
  subtitle:
    'Výsledek měsíce z fakturovaného výnosu a nákladů vypočtených ze sazeb a naměřených množství. Každá částka ukazuje svůj původ; co chybí, je vidět a nikdy se nepočítá jako nula.',
  month: 'Měsíc',
  show: 'Zobrazit',
  testOnly: 'Výnos pochází jen z TESTOVACÍCH faktur – nejde o skutečnou marži.',
  incomplete:
    'Výsledek je NEÚPLNÝ: některé částky chybí (sazba, doprava). Součty obsahují jen dostupné částky.',
  complete: 'Všechny částky jsou dostupné.',
  groups: {
    REVENUE: 'Výnos',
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
  totals: {
    revenue: 'Výnos bez DPH',
    direct: 'Přímé náklady',
    contribution: 'Příspěvek',
    overhead: 'Režie',
    operatingResult: 'Provozní výsledek',
    operatingPercent: 'Provozní výsledek v % výnosu',
  },
  otherCurrencies: 'Fakturováno v jiné měně (nepřepočítává se):',
  plan: 'Plán: zatím není – bude ze schválené kalkulace Akvizice.',
  asOf: (d: string) => `Sazby známé k ${d}`,
  none: '—',
};
