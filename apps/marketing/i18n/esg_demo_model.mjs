// The illustrative environmental model behind the website's interactive preview and the /demo/
// passport (owner 2026-12-22). ILLUSTRATIVE INPUTS ONLY: round, plausible numbers chosen to show how the
// calculation works – not measured AYVO data, not literature values, not an approved methodology, and
// never imported into AYVO OS. Every figure on the preview is derived here, so the numbers are
// mathematically consistent (a test recomputes them).
//
// Structure (the event attribution of the CO₂e model draft v0.1):
//   AYVO      = new bottles × bottle + new pumps × pump + washes × wash
//               + deliveries × (filling + refill packaging per litre × litres + transport out + crate)
//               + returns × transport back + retired bottles × end of life
//   Reference = the hotel's original single-use packs for the same litres × pack footprint
//   Difference = Reference − AYVO (negative would be shown as such)

export const INPUTS = {
  hotel: 'Demo Hotel Aurora',
  rooms: 120,
  year: 2026,
  bottleMl: 330,
  // Delivered bottles per month (whole crates of 40), January–December.
  delivered: [320, 280, 320, 360, 400, 440, 480, 480, 400, 360, 320, 320],
  // The hotel's supply plan (doc 032): rules of product × whole crates × days of the month. The
  // current plan delivers 8 crates a month (= November and December above); the summer months had a
  // larger plan version.
  plan: {
    days: [5, 19],
    rules: [
      ['Liquid Hand Soap', 2],
      ['Hair & Body Wash', 2],
    ],
  },
  returnShareNextMonth: 0.94, // share of a month's deliveries returned and identified the next month
  retiredAtInspection: 0.02, // share of returned bottles retired at inspection
  pumpReplacementPerWash: 0.05, // share of washed bottles that get a new pump
  reference: { packMl: 40, packPlasticG: 6, packKg: 0.03 }, // the original single-use pack
  kg: {
    bottle: 0.25, // production of a bottle with its label (once, at its first delivery)
    pump: 0.09, // production of a pump (once per pump)
    wash: 0.012, // washing: energy, water and detergent per bottle
    filling: 0.004, // filling energy per bottle
    refillPackPerLitre: 0.01, // bulk refill packaging per litre
    transportOut: 0.02, // per bottle, delivery to the hotel (shipment share)
    transportBack: 0.015, // per bottle, return to AYVO
    crate: 0.002, // crate per circulation, per bottle
    endOfLife: 0.05, // per retired bottle
  },
  plasticG: { bottle: 38, pump: 12 },
  passportCycles: 8, // the model bottle shown in the passport
};

const r1 = (x) => Math.round(x * 10) / 10;

export function hotelModel(I = INPUTS) {
  const litresPerBottle = I.bottleMl / 1000;
  const packsPerBottle = I.bottleMl / I.reference.packMl;
  let pool = 0; // washed bottles ready for reuse
  const months = I.delivered.map((delivered, m) => {
    const returned = m === 0 ? 0 : Math.round(I.delivered[m - 1] * I.returnShareNextMonth);
    const retired = Math.round(returned * I.retiredAtInspection);
    pool += returned - retired;
    const reused = Math.min(delivered, pool);
    pool -= reused;
    const fresh = delivered - reused;
    const newPumps = fresh + Math.round(reused * I.pumpReplacementPerWash);
    const k = I.kg;
    const ayvo =
      fresh * k.bottle +
      newPumps * k.pump +
      reused * k.wash +
      delivered * (k.filling + k.refillPackPerLitre * litresPerBottle + k.transportOut + k.crate) +
      returned * k.transportBack +
      retired * k.endOfLife;
    const packs = delivered * packsPerBottle;
    const reference = packs * I.reference.packKg;
    const plasticRef = packs * I.reference.packPlasticG;
    const plasticAyvo = fresh * I.plasticG.bottle + newPumps * I.plasticG.pump;
    return {
      month: m + 1,
      delivered,
      returned,
      reused,
      fresh,
      retired,
      newPumps,
      completed: returned,
      litres: delivered * litresPerBottle,
      packs,
      ayvo,
      reference,
      plasticSavedG: plasticRef - plasticAyvo,
    };
  });
  const sum = (k) => months.reduce((s, x) => s + x[k], 0);
  const ayvo = sum('ayvo');
  const reference = sum('reference');
  // Return rate with a defined window: bottles returned in the month after their delivery, for the
  // deliveries whose window has closed in the year (January–November).
  const returnRate = sum('returned') / I.delivered.slice(0, -1).reduce((s, x) => s + x, 0);
  // Break-even of one bottle: production once, then per cycle AYVO vs. the packs it replaces.
  const perCycle =
    I.kg.wash +
    I.kg.filling +
    I.kg.refillPackPerLitre * litresPerBottle +
    I.kg.transportOut +
    I.kg.transportBack +
    I.kg.crate +
    I.pumpReplacementPerWash * I.kg.pump;
  const perCycleRef = packsPerBottle * I.reference.packKg;
  const production = I.kg.bottle + I.kg.pump;
  const breakEvenCycles = Math.floor(production / (perCycleRef - perCycle)) + 1;
  return {
    months,
    totals: {
      delivered: sum('delivered'),
      returned: sum('returned'),
      reused: sum('reused'),
      completed: sum('completed'),
      litres: sum('litres'),
      packs: sum('packs'),
      ayvoKg: ayvo,
      referenceKg: reference,
      differenceKg: reference - ayvo,
      differencePct: ((reference - ayvo) / reference) * 100,
      plasticSavedKg: sum('plasticSavedG') / 1000,
      returnRatePct: returnRate * 100,
      breakEvenCycles,
    },
    perCycle,
    perCycleRef,
    production,
  };
}

/** The model bottle of the passport: production once, then `cycles` circulations. */
export function bottleModel(I = INPUTS) {
  const h = hotelModel(I);
  const n = I.passportCycles;
  const packs = n * (I.bottleMl / I.reference.packMl);
  const ayvo = h.production + n * h.perCycle;
  const reference = n * h.perCycleRef;
  return {
    cycles: n,
    litres: (n * I.bottleMl) / 1000,
    packs,
    ayvoKg: ayvo,
    referenceKg: reference,
    differenceKg: reference - ayvo,
    differencePct: ((reference - ayvo) / reference) * 100,
    plasticSavedG: packs * I.reference.packPlasticG - (I.plasticG.bottle + I.plasticG.pump),
    breakEvenCycles: h.totals.breakEvenCycles,
  };
}

export { r1 };
