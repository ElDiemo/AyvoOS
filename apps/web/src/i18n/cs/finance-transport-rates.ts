/** Finance → Nastavení → Dopravní sazby (ADR 0050 §5). */
export const transportRatesCs = {
  title: 'Dopravní sazby',
  subtitle:
    'Ručně udržované sazby dopravy podle provozovny, země a PSČ zóny, služby a směru (tam / svoz zpět). Každá změna je nová verze s platností od data. Žádné volání dopravce ani objednávka.',
  none: 'Zatím žádná dopravní sazba.',
  direction: { OUTBOUND: 'Tam (dodání)', RETURN: 'Svoz zpět' } as Record<string, string>,
  model: {
    PER_CRATE: 'Za bednu (1 bedna = 1 zásilka)',
    PALLET_BAND: 'Paleta – pásma účtovaných kg',
  } as Record<string, string>,
  palletUnit: { PER_PALLET: 'cena za paletu', PER_SHIPMENT: 'cena za celou zásilku' } as Record<
    string,
    string
  >,
  source: {
    QUOTE: 'nabídka',
    CONTRACT: 'smlouva',
    TEST: 'TESTOVACÍ ceník – ne produkční cena',
  } as Record<string, string>,
  missing: 'Chybí sazba (žádná verze dnes neplatí)',
  zone: (country: string, from: string | null, to: string | null) =>
    from ? `${country} · PSČ ${from}–${to}` : `${country} · celá země`,
  from: (d: string) => `platí od ${d}`,
  cratePrice: 'Cena za bednu',
  perPallet: (n: number) => `Kapacita: ${n} beden na paletu`,
  tare: (kg: string) => `Tara palety ${kg} kg`,
  dims: (l: number, w: number, h: number) => `Rozměry palety ${l} × ${w} × ${h} mm`,
  stackable: (s: boolean) => (s ? 'stohovatelná' : 'nestohovatelná'),
  rules: 'Účtované kg',
  volumetric: (v: string) => `objemová ${v} kg/m³`,
  min: (v: string) => `minimum ${v} kg`,
  step: (v: string) => `zaokrouhlení nahoru po ${v} kg`,
  bands: 'Pásma',
  band: (a: string, b: string) => `${a}–${b} kg`,
  surcharges: 'Příplatky',
  surchargeKind: {
    PERCENT: '% ze základu',
    PER_UNIT: 'za bednu / paletu',
    PER_SHIPMENT: 'za zásilku',
  } as Record<string, string>,
  history: (n: number) => `Historie verzí (${n})`,
  weightNote:
    'Fyzická hmotnost se počítá z referenčních vážení W1 (lahev podle receptury × počet + tara bedny a balení) a je vedená zvlášť od účtované hmotnosti podle pravidel tarifu.',
};
