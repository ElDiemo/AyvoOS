/**
 * The "Stockholm" demo of Finance → Kalkulace nabídky (owner 2026-12-21): the synthetic inputs
 * already checked on DEV (three anonymized hotels in Stockholm, own price 25 EUR, method B with one
 * paid employee), held only in the page's memory and never stored. Anonymized: no client name,
 * contact or brand and no supplier or supplier price — the cosmetics price is one synthetic value for
 * every recipe. Every value is a labelled ESTIMATE ("SIMULACE"), so a result is never more than
 * "orientační", also after an edit. The form reads it through the same contract as an import.
 */
export const DEMO_HOLDERS = ['1', '5'] as const;
export type DemoHolders = (typeof DEMO_HOLDERS)[number];

/** The source of every demo value; an edited value gets `DEMO_EDITED_SOURCE` instead. */
export const DEMO_SOURCE = 'SIMULACE – syntetická ukázka';
export const DEMO_EDITED_SOURCE = 'SIMULACE – upraveno v kalkulaci';
const SIM = DEMO_SOURCE;
const S = (value: string, what: string) => ({
  value,
  source: `${SIM}: ${what}`,
  status: 'ESTIMATED' as const,
});
export const demoHoldersEstimate = (holders: DemoHolders) =>
  S(holders, `${holders} ${holders === '1' ? 'držák' : 'držáků'} na pokoj`);

const hotel = (letter: string, rooms: number) => ({
  name: `Ukázkový hotel ${letter}`,
  countryCode: 'SE',
  city: 'Stockholm',
  postalCode: null,
  count: 1,
  rooms,
  occupancyPercent: '72.2',
  guestsPerOccupiedRoom: '1.5',
  operatingDays: 365,
  siteCode: null,
  deliveriesPerMonth: 1,
  returnsPerMonth: 1,
  historicalUnitsPerYear: null,
  transportOutboundEstimate: S('5000', 'doprava expedice, ne tarif'),
  transportReturnEstimate: S('3000', 'doprava svozu, ne tarif'),
  transportJointEstimate: null,
});

const recipe = (ref: string, label: string) => ({
  ref,
  label,
  catalogProductCode: null,
  price: {
    amount: '30',
    currency: 'EUR' as const,
    perLitres: '5',
    source: `${SIM}: jednotná syntetická cena náplně, ne cena dodavatele`,
    status: 'ESTIMATED' as const,
  },
});

const position = (
  key: string,
  label: string,
  recipeRef: string,
  n: [string, string, string, string],
) => ({
  key,
  label,
  recipeRef,
  normsMl: { LOW: n[0], MID: n[1], PLAN: n[2], HIGH: n[3] },
  normsSource: `${SIM}: pracovní normy spotřeby (ml na hostonoc), ne měření`,
  normsStatus: 'ESTIMATED' as const,
});

/** The demo request (unparsed): the form checks it with `offerQuoteRequestSchema` like an import. */
export function stockholmDemo(holders: DemoHolders) {
  return {
    currency: 'EUR',
    scenario: 'PLAN',
    stress: false,
    pricing: {
      mode: 'MANUAL',
      method: 'ECONOMIC',
      manualPricePerRoomMonth: '25.00',
      comparePrices: [],
    },
    hotels: [hotel('A', 459), hotel('B', 414), hotel('C', 342)],
    estimates: {
      program: {
        code: 'UKAZKA',
        label: 'Ukázkový program',
        recipes: [
          recipe('R1', 'Mýdlo a sprchový gel'),
          recipe('R2', 'Šampon'),
          recipe('R3', 'Kondicionér'),
          recipe('R4', 'Tělové mléko'),
        ],
        products: [
          position('SOAP', 'Mýdlo na ruce', 'R1', ['5', '7', '8', '8']),
          position('SHOWER', 'Sprchový gel', 'R1', ['8', '10', '10', '12']),
          position('SHAMPOO', 'Šampon', 'R2', ['6', '7', '8', '9']),
          position('COND', 'Kondicionér', 'R3', ['3', '4', '6', '7']),
          position('LOTION', 'Tělové mléko', 'R4', ['3', '4', '4', '6']),
        ],
      },
      bottleMl: S('330', 'objem lahve'),
      residualPercent: S('10', 'nevyužitelný zbytek'),
      fillLossPercent: S('2', 'ztráty při plnění'),
      labourPerExchangeCzk: S('15', 'práce na výměnu (metoda A)'),
      washingTechPerExchangeCzk: S('5', 'mytí bez práce'),
      damagePerExchangeCzk: S('2', 'poškození a ztráty'),
      otherOpsPerRoomMonthCzk: S('10', 'ostatní provoz'),
      inboundFreightPerRoomMonthCzk: S('12.50', 'příchozí doprava'),
      hotelFixedMonthCzk: S('5000', 'fixní režie hotelu'),
      centralOverheadMonthCzk: S('50000', 'centrální režie včetně rezervy'),
      commercialReservePercent: S('0', 'rezerva je v centrální režii'),
      commissionPercent: S('0', 'bez provize'),
      fxCzkPerEur: S('24.50', 'kurz'),
      priceStep: S('0.10', 'cenový krok pro cílovou marži'),
      bottleCzk: S('20', 'vratná lahev'),
      pumpCzk: S('9', 'pumpička'),
      labelCzk: S('2', 'etiketa'),
      crateCzk: S('250', 'vratná přepravka'),
      holderCzk: S('500', 'držák'),
      setsInCirculation: S('2', 'sad lahví v oběhu'),
      paybackMonths: S('24', 'horizont rozpočítání vybavení'),
      // The crates in use hold 40 bottles (ADR 0021); still an input of the demo, never a constant.
      crateCapacity: S('40', 'přepravka po 40 lahvích (ADR 0021)'),
      crateRoundsInCirculation: S('2', 'přepravek v oběhu'),
      holdersPerRoom: demoHoldersEstimate(holders),
      brandingPerHotelCzk: S('0', 'bez brandingu'),
      installationPerRoomCzk: S('0', 'bez instalace'),
    },
    labour: {
      method: 'CAPACITY',
      minutesPerExchange: Object.fromEntries(
        [
          'RECEIVING',
          'SORTING',
          'WASHING',
          'FILLING',
          'ASSEMBLY',
          'LABELLING',
          'PACKING',
          'DISPATCH',
        ].map((a) => [a, S('0.25', 'časová norma')]),
      ),
      ownerSharePercent: S('0', 'bez práce majitele'),
      employeeSharePercent: S('100', 'jeden placený pracovník'),
      externalSharePercent: S('0', 'bez externistů'),
      employeeHourlyCzk: S('400', 'hodinový náklad zaměstnance'),
      hoursPerFte: S('160', 'hodin na úvazek'),
      availableFte: S('1', 'jeden dostupný úvazek'),
    },
  };
}
