# AYVO website – review package (DEV, 2026-12-22, final polish)

Material for an independent review of the expanded ayvo.co website. It shows the current DEV preview;
nothing here is in production.

| What                  | Where                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static export         | `site/` – the exact files served by the DEV preview (HTML, CSS, JS, images, all 13 languages, 183 pages incl. the `/demo/` passport and the result pages) |
| Full-page screenshots | `screenshots/full/` – the 12 pages in EN and CZ, desktop 1440 px and mobile 390 px (48 files)                                                             |
| First visit           | `screenshots/first-visit/` – a fresh browser: header, DEV notice and the cookie banner (home and Hospitality, EN/CZ, desktop/mobile)                      |
| Test results          | `TEST-RESULTS.md`                                                                                                                                         |
| Page sizes            | `SIZES.md` – before and after this round, desktop and mobile, EN/CZ/DE/FI                                                                                 |
| Open issues           | `OPEN-ISSUES.md` – prioritised                                                                                                                            |

## Source

- Website code: branch `feat/marketing-circular-system`, commit `bdffa03b` (local working branch, not
  merged to `main`). DEV marketing release `bdffa03b0055-20261222T141743Z`; the previous export was
  `be67bb2b`.
- Visualisations: this branch, `docs/website-handoff/visuals/` at `1e534607`.
- The site is generated from shared templates (`apps/marketing/i18n/web/*`) and one text file per
  language; every page exists in all 13 languages.

## Viewing the export

Serve `site/` with any static server, e.g. `python3 -m http.server -d site 8000`, and open
`http://localhost:8000/`. Two things need the real service and do not work in a plain static copy:
the enquiry form (it posts to the AYVO enquiry intake) and the security headers (set by the site's
Caddy server).

## What is demo data

- `/demo/` – the digital bottle passport with illustrative data (labelled on the page).
- Technology – the hotel-portal demo and the ESG figures use one fixed demo dataset ("Demo Hotel …",
  labelled "Demo data"): one list of orders from which the overview is derived. The labels are the
  portal's own texts. No customer data and no connection to AYVO OS.
- All interior images are visualisations and labelled as such; processing is labelled "Concept",
  translucent packaging "Planned design".

## Screenshots

Taken on DEV with a script that scrolls the whole page step by step, waits until every image (also
lazy ones and `<picture>` sources) has loaded and decoded and the passport frame has loaded, returns
to the top and only then captures; afterwards it checks that every image in the page is loaded and
visible. Result: 56 / 56 captures, 0 images not visible. Full-page shots use a visitor who declined
analytics; the first-visit shots show the header and the cookie banner.
