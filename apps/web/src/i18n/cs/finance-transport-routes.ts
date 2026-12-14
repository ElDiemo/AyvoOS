/** Finance → Nastavení → Dopravní trasy (ADR 0051). */
export const transportRoutesCs = {
  title: 'Dopravní trasy',
  subtitle:
    'Kterou dopravní sazbou se ocení zásilka: pro každý směr nejdřív výjimka hotelu, jinak výchozí trasa provozovny a zóny. Každá změna je nová verze s platností od data; historie se nemaže.',
  direction: { OUTBOUND: 'Dodání', RETURN: 'Svoz' } as Record<string, string>,
  source: { HOTEL: 'Výjimka hotelu', ZONE: 'Výchozí trasa' } as Record<string, string>,
  zone: (country: string | null, from: string | null, to: string | null) =>
    from ? `${country} · PSČ ${from}–${to}` : `${country} · celá země`,
  test: 'TEST',
  from: (d: string) => `od ${d}`,
  planned: (d: string, rate: string) => `Naplánováno od ${d}: ${rate}`,
  noVersion: 'Dnes neplatí žádná verze',
  history: (n: number) => `Historie verzí (${n})`,
  effective: {
    title: 'Co platí pro hotel',
    hint: 'Den vybírá verzi trasy a ceny pro dnešní adresu a obsluhující provozovnu hotelu. Odeslané zásilky se oceňují podle vlastního snapshotu adresy a provozovny ze dne odeslání.',
    invalidDay: (d: string) => `„${d}“ není platný kalendářní den – vyberte den znovu.`,
    unknownHotel:
      'Vybraný hotel v seznamu hotelů není (neexistuje nebo k němu nemáte přístup) – vyberte hotel znovu.',
    unavailable: 'Volbu teď nejde vyhodnotit (Finance nebo Core neodpovídá) – zkuste to znovu.',
    hotel: 'Hotel',
    choose: '— vyberte hotel —',
    day: 'Den',
    show: 'Zobrazit',
    address: (site: string | null, zone: string) =>
      `obsluhuje ${site ?? '— (provozovna neznámá)'} · ${zone}`,
    status: {
      OK: '',
      NO_ROUTE: 'Chybí trasa – zásilka zůstane neoceněná',
      AMBIGUOUS: 'Více výchozích tras se překrývá – nejednoznačné, neoceněno',
      RATE_ELSEWHERE:
        'Sazba výjimky je pro jinou provozovnu, zemi nebo PSČ – neoceněno (výchozí trasa se tiše nepoužije)',
      NO_SITE: 'Core neuvádí obsluhující provozovnu hotelu',
    } as Record<string, string>,
    candidates: (codes: string) => `Shodují se: ${codes}`,
    rateMissing: 'sazba v tento den nemá platnou verzi',
  },
  zones: {
    title: 'Výchozí trasy',
    none: 'Zatím žádná výchozí trasa.',
    add: 'Přidat výchozí trasu',
  },
  hotels: {
    title: 'Výjimky hotelů',
    none: 'Zatím žádná výjimka.',
    add: 'Přidat výjimku hotelu',
    noCancel:
      'Návrat k výchozí trase zatím nejde zadat: výjimku lze jen přesměrovat novou verzí na jinou sazbu (verzované zrušení je navržené samostatně).',
  },
  newVersion: 'Zadat novou verzi',
  form: {
    direction: 'Směr',
    site: 'Provozovna',
    country: 'Země',
    postalFrom: 'PSČ od (nepovinné)',
    postalTo: 'PSČ do (nepovinné)',
    hotel: 'Hotel',
    rate: 'Dopravní sazba',
    chooseRate: '— vyberte sazbu —',
    effectiveFrom: 'Platí od',
    reason: 'Důvod',
    save: 'Uložit trasu',
    saveVersion: 'Uložit verzi',
    saved: (code: string) => `Uloženo: ${code}.`,
    noRates: 'Zatím žádná dopravní sazba – nejdřív ji přidejte v Dopravních sazbách.',
    noRate: {
      DIRECTION: (d: string) => `Pro směr „${d}“ není žádná dopravní sazba.`,
      SITE: 'Žádná sazba této provozovny pro tuto zemi a směr.',
      POSTAL: 'Sazby této země mají jiný rozsah PSČ, než má trasa.',
      HOTEL_SITE: 'Hotel obsluhuje provozovna, pro kterou v tomto směru není sazba.',
      HOTEL_ZONE: 'Žádná sazba provozovny pokrývá zemi a PSČ hotelu.',
      NO_SITE: 'Core neuvádí obsluhující provozovnu hotelu.',
    },
    ratesLink: 'Dopravní sazby',
    errors: {
      TRANSPORT_ROUTE_INVALID: 'Trasa nebo sazba nesedí (směr, provozovna, země nebo PSČ).',
      TRANSPORT_ROUTE_EXISTS: 'Tato trasa už existuje – zadejte u ní novou verzi.',
      CONCURRENT_CHANGE: 'Trasu mezitím někdo změnil – zkontrolujte ji a uložte znovu.',
      IDEMPOTENCY_CONFLICT: 'Formulář se mezitím změnil – uložte ho znovu.',
      VALIDATION_FAILED: 'Některé pole chybí nebo má špatný tvar (PSČ jen číslice, důvod).',
    } as Record<string, string>,
  },
};
