// The Technology page's hotel-portal demo speaks with the portal's own words (owner 2026-12-22): this
// reads the real portal texts (apps/portal/src/i18n/<lang>.ts, all 13 languages) and renders them with
// one fixed, clearly synthetic demo dataset into portal_texts.json, which the site generator reads.
// The site tests re-run this and fail when the JSON no longer matches the portal: the demo cannot
// drift from the product. No portal code, API or data is used — only its texts. Usage:
//   node apps/marketing/i18n/portal_texts.mjs            write portal_texts.json
//   node apps/marketing/i18n/portal_texts.mjs --print    print the JSON (the tests compare it)
import { writeFileSync } from 'node:fs';

const LANGS = ['en', 'cs', 'de', 'fr', 'es', 'it', 'pl', 'nl', 'sv', 'da', 'nb', 'pt', 'fi'];
const LOCALE = { nb: 'nb-NO', cs: 'cs-CZ', en: 'en-GB', pt: 'pt-PT' };

/** The synthetic demo: fictitious "Demo Hotel" names, round quantities, whole crates of 40. */
export const DEMO = {
  hotels: [
    { name: 'Demo Hotel Aurora', next: '2026-12-23', last: '2026-12-14', crates: 3 },
    { name: 'Demo Hotel Linden', next: '2026-12-29', last: '2026-12-16', crates: 2 },
    { name: 'Demo Hotel Riva', next: '2027-01-05', last: '2026-12-10', crates: 2 },
  ],
  current: [
    { order: 'DEMO-0412', state: 'IN_TRANSIT', at: '2026-12-21', crates: 3 },
    { order: 'DEMO-0415', state: 'PREPARED', at: '2026-12-23', crates: 2 },
    { order: 'DEMO-0419', state: 'PLANNED', at: '2026-12-29', crates: 2, plan: true },
  ],
  plan: ['2027-01-05', '2027-01-12', '2027-01-19'],
  history: [
    { order: 'DEMO-0398', at: '2026-12-14', crates: 3 },
    { order: 'DEMO-0391', at: '2026-12-07', crates: 2 },
  ],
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
  const litres = (n) => `${fmtNum(lang, (n * e.ml) / 1000, 1)} l`;
  return {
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
      hotels: DEMO.hotels.map((h) => ({
        name: h.name,
        next: d(h.next),
        last: L.home.lastDelivered(d(h.last)),
        qty: qty(h.crates),
      })),
      open: L.hotels.open,
    },
    deliveries: {
      title: L.deliveries.eyebrow,
      hotel: DEMO.hotels[0].name,
      current: L.deliveries.current,
      currentHelp: L.deliveries.currentHelp,
      rows: DEMO.current.map((r) => ({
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
      past: DEMO.history.map((r) => ({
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
      notShown: L.esg.notShown,
      reasons: ['consumption', 'plasticSaved', 'co2e', 'returnRate'].map(
        (k) => L.esg.notShownReasons[k],
      ),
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
