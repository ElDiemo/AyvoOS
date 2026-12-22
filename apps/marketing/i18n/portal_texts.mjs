// The Technology page's hotel-portal demo speaks with the portal's own words (owner 2026-12-22): this
// reads the real portal texts (apps/portal/src/i18n/<lang>.ts, all 13 languages) and renders them with
// one fixed, clearly synthetic demo dataset into portal_texts.json, which the site generator reads.
// The site tests re-run this and fail when the JSON no longer matches the portal: the demo cannot
// drift from the product. No portal code, API or data is used — only its texts. Usage:
//   node apps/marketing/i18n/portal_texts.mjs            write portal_texts.json
//   node apps/marketing/i18n/portal_texts.mjs --print    print the JSON (the tests compare it)
import { writeFileSync } from 'node:fs';
import { INPUTS, bottleModel, hotelModel } from './esg_demo_model.mjs';

const LANGS = ['en', 'cs', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'nb', 'pt', 'fi'];
const LOCALE = { nb: 'nb-NO', cs: 'cs-CZ', en: 'en-GB', pt: 'pt-PT' };

/**
 * The synthetic demo: fictitious "Demo Hotel" names, whole crates of 40. ONE list of orders is the
 * only source: the overview (next dispatch, last delivery) is derived from it, never stated twice.
 */
export const DEMO = {
  hotels: ['Demo Hotel Aurora', 'Demo Hotel Linden', 'Demo Hotel Riva'],
  orders: [
    // Demo Hotel Aurora follows its plan: 4 crates on the 5th and the 19th (esg_demo_model.mjs plan).
    { hotel: 0, order: 'DEMO-0391', state: 'DELIVERED', at: '2026-11-19', crates: 4 },
    { hotel: 0, order: 'DEMO-0398', state: 'DELIVERED', at: '2026-12-05', crates: 4 },
    { hotel: 0, order: 'DEMO-0412', state: 'IN_TRANSIT', at: '2026-12-19', crates: 4 },
    { hotel: 0, order: 'DEMO-0419', state: 'PLANNED', at: '2027-01-05', crates: 4, plan: true },
    { hotel: 1, order: 'DEMO-0402', state: 'DELIVERED', at: '2026-12-16', crates: 2 },
    { hotel: 1, order: 'DEMO-0421', state: 'PLANNED', at: '2026-12-29', crates: 2, plan: true },
    { hotel: 2, order: 'DEMO-0395', state: 'DELIVERED', at: '2026-12-10', crates: 2 },
    { hotel: 2, order: 'DEMO-0426', state: 'PLANNED', at: '2027-01-07', crates: 3, plan: true },
  ],

  plan: ['2027-01-19', '2027-02-05', '2027-02-19'],
  invoices: [
    {
      number: 'DEMO-2026-0011',
      month: '2026-11',
      issued: '2026-12-01',
      due: '2026-12-15',
      state: 'UNPAID',
    },
    {
      number: 'DEMO-2026-0010',
      month: '2026-10',
      issued: '2026-11-02',
      due: '2026-11-16',
      state: 'PAID',
    },
  ],
  esg: {
    from: '2026-10',
    to: '2026-12',
    bottles: 1440,
    crates: 36,
    reused: 1020,
    documented: 1440,
    ml: 330,
    completed: 980,
    returned: 1150,
  },
};

/** Per hotel: the next order not yet with the carrier, and the last delivered one. */
export function overview() {
  return DEMO.hotels.map((name, i) => {
    const own = DEMO.orders.filter((o) => o.hotel === i);
    return {
      name,
      next: own.find((o) => o.state === 'PREPARED' || o.state === 'PLANNED'),
      last: own.filter((o) => o.state === 'DELIVERED').at(-1),
    };
  });
}

const fmtDate = (lang, iso) =>
  new Intl.DateTimeFormat(LOCALE[lang] ?? lang, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`));
const fmtMonth = (lang, ym) =>
  new Intl.DateTimeFormat(LOCALE[lang] ?? lang, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${ym}-15T12:00:00Z`));
const fmtNum = (lang, n, digits = 0) =>
  new Intl.NumberFormat(LOCALE[lang] ?? lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);

export async function render(lang) {
  const L =
    (await import(new URL(`../../portal/src/i18n/${lang}.ts`, import.meta.url))).default ??
    (await import(new URL(`../../portal/src/i18n/${lang}.ts`, import.meta.url)))[lang];
  const d = (iso) => fmtDate(lang, iso);
  const qty = (c) => `${L.deliveries.crates(c)} · ${L.deliveries.bottles(c * 40)}`;
  const e = DEMO.esg;
  const ov = overview();
  const mine = DEMO.orders.filter((o) => o.hotel === 0);
  const litres = (n) => `${fmtNum(lang, (n * e.ml) / 1000, 1)} l`;
  return {
    preview: esgPreview(lang, L),
    portalName: L.portalName,
    demo: L.esg.ui.demo,
    nav: {
      hotels: L.nav.hotels,
      deliveries: L.nav.deliveries,
      invoices: L.nav.invoices,
      esg: L.nav.esg,
    },
    overview: {
      title: L.hotels.title,
      intro: L.hotels.intro,
      summary: L.summary.title,
      count: L.summary.count(DEMO.hotels.length),
      nextLabel: L.home.nextDispatch,
      hotels: ov.map((h) => ({
        name: h.name,
        next: d(h.next.at),
        last: L.home.lastDelivered(d(h.last.at)),
        qty: qty(h.next.crates),
      })),
      open: L.hotels.open,
    },
    deliveries: {
      title: L.deliveries.eyebrow,
      hotel: DEMO.hotels[0],
      current: L.deliveries.current,
      currentHelp: L.deliveries.currentHelp,
      rows: mine
        .filter((o) => o.state !== 'DELIVERED')
        .map((r) => ({
          order: `${L.deliveries.order} ${r.order}`,
          state: L.deliveries.states[r.state],
          key: r.state,
          when:
            r.state === 'IN_TRANSIT'
              ? L.deliveries.handedOverOn(d(r.at))
              : L.deliveries.shipOn(d(r.at)),
          qty: qty(r.crates),
          plan: r.plan ? L.deliveries.fromPlan : '',
        })),
      planTitle: L.deliveries.planTitle,
      planBadge: L.deliveries.planBadge,
      plan: DEMO.plan.map(d),
      history: L.deliveries.history,
      past: mine
        .filter((o) => o.state === 'DELIVERED')
        .reverse()
        .map((r) => ({
          order: `${L.deliveries.order} ${r.order}`,
          when: L.deliveries.deliveredOn(d(r.at)),
          qty: qty(r.crates),
        })),
    },
    invoices: {
      title: L.invoices.title,
      cols: {
        number: L.invoices.number,
        month: L.invoices.month,
        issued: L.invoices.issued,
        due: L.invoices.due,
        state: L.invoices.state,
      },
      rows: DEMO.invoices.map((i) => ({
        number: i.number,
        month: fmtMonth(lang, i.month),
        issued: d(i.issued),
        due: d(i.due),
        state: L.invoices.states[i.state],
        key: i.state,
      })),
      pdf: L.invoices.pdf,
    },
    esg: {
      title: L.esg.title,
      intro: L.esg.ui.intro,
      period: L.esg.period(fmtMonth(lang, e.from), fmtMonth(lang, e.to)),
      metrics: [
        {
          key: 'delivered',
          label: L.esg.ui.bottles,
          value: fmtNum(lang, e.bottles),
          hint: L.esg.ui.crates(e.crates),
          note: L.esg.metrics.deliveredNote,
        },
        {
          key: 'reused',
          label: L.esg.ui.reused,
          value: fmtNum(lang, e.reused),
          hint: L.esg.ui.reusedOf(fmtNum(lang, e.bottles)),
          note: L.esg.ui.reusedNote,
        },
        {
          key: 'litres',
          label: L.esg.ui.litres,
          value: litres(e.documented),
          hint: L.esg.ui.litresHint(fmtNum(lang, e.documented), fmtNum(lang, e.bottles)),
          note: L.esg.metrics.litresNote,
        },
        {
          key: 'returned',
          label: L.esg.ui.returned,
          value: L.esg.metrics.returnedValue(fmtNum(lang, e.returned), fmtNum(lang, e.bottles)),
          hint: '',
          note: L.esg.metrics.returnedNote,
        },
        {
          key: 'completed',
          label: L.esg.ui.completed,
          value: fmtNum(lang, e.completed),
          hint: '',
          note: L.esg.metrics.completedNote,
        },
      ],
      methodology: L.esg.ui.methodology,
      notShown: L.esg.notShown,
      reasons: ['consumption', 'plasticSaved', 'co2e', 'returnRate'].map(
        (k) => L.esg.notShownReasons[k],
      ),
    },
  };
}

/** The illustrative ESG preview of the model hotel (esg_demo_model.mjs), formatted per language. */
function esgPreview(lang, L) {
  const d = (iso) => fmtDate(lang, iso);
  const loc = LOCALE[lang] ?? lang;
  const num = (n, d = 0) => fmtNum(lang, n, d);
  const pct = (n) =>
    new Intl.NumberFormat(loc, {
      style: 'percent',
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(n / 100);
  const kg = (n, d = 1) => `${num(n, d)} kg`;
  const H = hotelModel();
  const t = H.totals;
  const B = bottleModel();
  const month = (m) =>
    new Intl.DateTimeFormat(loc, { month: 'short', timeZone: 'UTC' }).format(
      new Date(Date.UTC(INPUTS.year, m - 1, 15)),
    );
  const k = INPUTS.kg;
  const co2 = (v, unit) => `${num(v, 3)} kg CO₂e${unit}`;
  return {
    hotel: INPUTS.hotel,
    rooms: num(INPUTS.rooms),
    period: L.esg.period(fmtMonth(lang, `${INPUTS.year}-01`), fmtMonth(lang, `${INPUTS.year}-12`)),
    kpi: {
      delivered: num(t.delivered),
      returned: num(t.returned),
      reused: num(t.reused),
      completed: num(t.completed),
      returnRate: pct(t.returnRatePct),
      reference: kg(t.referenceKg),
      ayvo: kg(t.ayvoKg),
      // One metric everywhere (owner review 2026-12-22): saving = original system − AYVO; a negative
      // saving is shown as an increase.
      saving: t.differenceKg >= 0,
      differenceKg: kg(Math.abs(t.differenceKg)),
      differencePct: pct(Math.abs(t.differencePct)),
      plastic: kg(t.plasticSavedKg),
      packs: num(t.packs),
      breakEven: t.breakEvenCycles,
    },
    months: H.months.map((m) => ({
      label: month(m.month),
      reference: Math.round(m.reference * 10) / 10,
      ayvo: Math.round(m.ayvo * 10) / 10,
      referenceText: kg(m.reference),
      ayvoText: kg(m.ayvo),
      delivered: m.delivered,
      returned: m.returned,
      reused: m.reused,
      completed: m.completed,
      plasticKg: Math.round(m.plasticSavedG / 100) / 10,
      csv: {
        reference: m.reference.toFixed(3),
        ayvo: m.ayvo.toFixed(3),
        saving: (m.reference - m.ayvo).toFixed(3),
        plastic: (m.plasticSavedG / 1000).toFixed(3),
      },
    })),
    csvTotal: {
      delivered: t.delivered,
      returned: t.returned,
      reused: t.reused,
      completed: t.completed,
      reference: t.referenceKg.toFixed(3),
      ayvo: t.ayvoKg.toFixed(3),
      saving: t.differenceKg.toFixed(3),
      plastic: t.plasticSavedKg.toFixed(3),
    },
    assumptions: [
      ['pv_a_bottle', co2(k.bottle, '')],
      ['pv_a_pump', co2(k.pump, '')],
      ['pv_a_wash', co2(k.wash, '')],
      ['pv_a_fill', co2(k.filling, '')],
      ['pv_a_refill', co2(k.refillPackPerLitre, '')],
      ['pv_a_out', co2(k.transportOut, '')],
      ['pv_a_back', co2(k.transportBack, '')],
      ['pv_a_crate', co2(k.crate, '')],
      ['pv_a_eol', co2(k.endOfLife, '')],
      ['pv_a_bottle_g', `${num(INPUTS.plasticG.bottle)} g`],
      ['pv_a_pump_g', `${num(INPUTS.plasticG.pump)} g`],
      [
        'pv_a_pack',
        `${co2(INPUTS.reference.packKg, '')} · ${num(INPUTS.reference.packPlasticG)} g`,
      ],
      ['pv_a_return', pct(INPUTS.returnShareNextMonth * 100)],
      ['pv_a_retired', pct(INPUTS.retiredAtInspection * 100)],
      ['pv_a_pumps', pct(INPUTS.pumpReplacementPerWash * 100)],
    ],
    supply: {
      rules: INPUTS.plan.rules.map(([product, crates]) => ({
        product,
        crates: L.deliveries.crates(crates),
      })),
      days: INPUTS.plan.days.map((d) => `${d}.`).join(' · '),
      perMonth: L.deliveries.crates(
        INPUTS.plan.rules.reduce((s, [, c]) => s + c, 0) * INPUTS.plan.days.length,
      ),
      months: H.months.map((m) => ({
        label: month(m.month),
        crates: m.delivered / 40,
        text: L.deliveries.crates(m.delivered / 40),
      })),
      next: DEMO.plan.map(d),
      planTitle: L.deliveries.planTitle,
      planBadge: L.deliveries.planBadge,
    },
    bottle: {
      cycles: B.cycles,
      difference: kg(B.differenceKg, 2),
      differencePct: pct(B.differencePct),
      plastic: `${num(B.plasticSavedG)} g`,
      packs: num(B.packs),
    },
  };
}

export async function all() {
  const out = {};
  for (const lang of LANGS) out[lang] = await render(lang);
  return `${JSON.stringify({ _source: 'apps/portal/src/i18n/*.ts rendered by portal_texts.mjs – do not edit', ...out }, null, 2)}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const json = await all();
  if (process.argv.includes('--print')) process.stdout.write(json);
  else writeFileSync(new URL('./portal_texts.json', import.meta.url), json);
}
