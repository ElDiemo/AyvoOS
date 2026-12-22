# AYVO website – review package (DEV, 2026-12-22)

Material for an independent review of the expanded ayvo.co website. It shows the current DEV preview;
nothing here is in production.

| What                  | Where                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static export         | `site/` – the exact files served by the DEV preview (HTML, CSS, JS, images, all 13 languages, 183 pages incl. the `/demo/` passport and the result pages) |
| Full-page screenshots | `screenshots/full/` – the 12 pages in EN and CZ, desktop 1440 px and mobile 390 px (48 files)                                                             |
| First visit           | `screenshots/first-visit/` – a fresh browser: header, DEV notice and the cookie banner (home and Hospitality, EN/CZ, desktop/mobile)                      |
| Test results          | `TEST-RESULTS.md`                                                                                                                                         |
| Open issues           | `OPEN-ISSUES.md` – prioritised                                                                                                                            |

## Source

- Website code: branch `feat/marketing-circular-system`, commit `be67bb2b` (local working branch, not
  merged to `main`). DEV marketing release `be67bb2bb585-20261222T135100Z`.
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
- Technology – the hotel-portal demo and the ESG figures use one fixed synthetic dataset ("Demo Hotel
  …", labelled "DEMO · Synthetic data"); the labels are the portal's own texts. No customer data and
  no connection to AYVO OS.
- All interior images are visualisations and labelled as such; processing is labelled "Concept",
  translucent packaging "Planned design".
