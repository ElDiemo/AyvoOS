/** Finance → Nastavení → Nákladové sazby (ADR 0050). */
export const costRatesCs = {
  title: 'Nákladové sazby',
  subtitle:
    'Jediný zdroj nákladových sazeb AYVO pro kalkulace a výsledky. Částky v CZK bez DPH, každá změna je nová verze s platností od data; historie se nikdy nepřepisuje.',
  groups: {
    FILL_LITRE: 'Náplň (za litr) – produkty katalogu',
    COMPONENT_PIECE: 'Komponenty (za kus) – katalog',
    PROCESSING_PIECE: 'Zpracování (za kus)',
    OVERHEAD_MONTH: 'Režie AYVO (položky za měsíc, součet jednou za celou firmu)',
  } as Record<string, string>,
  unit: { LITRE: 'za litr', PIECE: 'za kus', MONTH: 'za měsíc' } as Record<string, string>,
  status: {
    PRICED: 'Platí',
    MISSING: 'Chybí cena',
    INACTIVE: 'Neaktivní (jen historie)',
  } as Record<string, string>,
  missing: (n: number) =>
    n === 0
      ? 'Všechny aktivní položky mají platnou sazbu.'
      : `Bez platné sazby: ${n}. Chybějící cena se nikdy nepočítá jako nula.`,
  from: (d: string) => `od ${d}`,
  upcoming: (amount: string, d: string) => `Připravená změna: ${amount} od ${d}`,
  history: (n: number) => `Historie (${n})`,
  newRate: 'Zadat novou sazbu',
  amount: 'Částka v CZK bez DPH',
  amountHelp: 'Nejvýše 4 desetinná místa, např. 12,5 nebo 0,3456.',
  effectiveFrom: 'Platí od',
  reason: 'Důvod (zdroj ceny)',
  save: 'Uložit novou verzi',
  saved: 'Uloženo.',
  overhead: 'Režie se počítá jednou za AYVO a měsíc, nikdy do hotelu ani znovu jako paušál.',
  overheadTotal: (amount: string, n: number) =>
    `Režie AYVO celkem: ${amount} za měsíc (${n} položek v platnosti).`,
  overheadNone: 'Zatím žádná položka režie.',
  newOverhead: 'Přidat položku režie',
  overheadName: 'Název položky (např. Nájem, Účetní)',
  overheadEnd: 'Položku ukončíte novou verzí s částkou 0 od data konce.',
  overheadNameInvalid: 'Zadejte název položky (písmena nebo číslice).',
  coverHint: (month: string, first: string) =>
    `Sazba chybí pro ${month}. Aby ho pokryla, musí „Platí od“ být nejpozději ${first}.`,
  coverWarning: 'Zvolené datum ten měsíc nepokryje.',
  decimalInvalid: 'Zadejte částku ≥ 0 s nejvýše 4 desetinnými místy.',
  errors: {
    COST_SUBJECT_UNKNOWN: 'Položka už není v katalogu aktivní – obnovte stránku.',
    CONCURRENT_CHANGE: 'Sazbu pro tento den mezitím někdo změnil – zkontrolujte ji a uložte znovu.',
    IDEMPOTENCY_CONFLICT: 'Formulář se mezitím změnil – uložte ho znovu.',
    FINANCE_DEPENDENCY_UNAVAILABLE: 'AYVO OS je dočasně nedostupný; zkuste to za chvíli.',
  } as Record<string, string>,
};
