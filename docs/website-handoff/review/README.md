# AYVO website – release candidate review package (DEV, 2026-12-22)

Material for an independent review of the expanded ayvo.co website. It shows the current DEV preview;
nothing here is in production.

| What                  | Where                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Static export         | `site/` – the exact files served by the DEV preview (HTML, CSS, JS, images, all 13 languages, 196 pages incl. the `/demo/` passport and the result pages) |
| Full-page screenshots | `screenshots/full/` – the 12 pages in EN and CZ, desktop 1440 px and mobile 390 px (48 files)                                                             |
| Privacy (draft)       | `site/privacy/` and `screenshots/full/*-privacy-*` – draft for legal review, 13 languages                                                                 |
| First visit           | `screenshots/first-visit/` – a fresh browser: header, DEV notice and the cookie banner (home and Hospitality, EN/CZ, desktop/mobile)                      |
| Test results          | `TEST-RESULTS.md`                                                                                                                                         |
| Page sizes            | `SIZES.md` – before the final review round and now, EN/CZ/DE/FI                                                                                           |
| Portal preview        | `screenshots/preview/` – every tab of the interactive preview and the passport demo, EN/CZ, desktop/mobile                                                |
| Release checklist     | `RELEASE-CHECKLIST.md` – checklist, blockers, rollback; `OPEN-ISSUES.md` – remaining content items                                                        |

## Source

- Website code: branch `feat/marketing-circular-system`, commit `40def1d7` (draft PR #266, not merged).
  DEV marketing release `40def1d78fe3-20261222T171058Z`. Enquiry production release step: draft PR #267
  (`ce6d3b38`), DEV intake `ce6d3b38efa5-20261222T171051Z`.
- The final audit of 2026-12-22 (`../AYVO-audit-webu-2026-12-22.html`) is worked into all 13
  languages: see `AUDIT-RESOLUTION.md`.
- GO LIVE checklist, blockers and rollback: `RELEASE-CHECKLIST.md`; facts for the lawyer:
  `LEGAL-REVIEW-PACKAGE.md`.
- The site is generated from shared templates (`apps/marketing/i18n/web/*`) and one text file per
  language; every page exists in all 13 languages.

## Viewing the export

Serve `site/` with any static server, e.g. `python3 -m http.server -d site 8000`, and open
`http://localhost:8000/`. Two things need the real service and do not work in a plain static copy:
the enquiry form (it posts to the AYVO enquiry intake) and the security headers (set by the site's
Caddy server).

## What is demo data

- `/demo/` – the digital bottle passport of a model bottle with eight cycles, illustrative data
  (labelled on the page).
- Technology – the interactive portal preview (My hotels, Deliveries, Supply plan, Circularity, ESG & CO₂e, Report)
  is labelled once, "Interactive preview · Illustrative data". Its figures come from one transparent
  illustrative model (`apps/marketing/i18n/esg_demo_model.mjs`, model hotel with 12 months); the
  sample report (CSV) and the passport demo use the same model. **AYVO OS does not yet calculate CO₂e
  in production** – the preview shows how the results will be presented.
- All interior images are visualisations and labelled as such; processing is labelled "Concept",
  translucent packaging "Planned design".

## Screenshots

Taken on DEV with a script that scrolls the whole page step by step, waits until every image (also
lazy ones and `<picture>` sources) has loaded and decoded and the passport frame has loaded, returns
to the top and only then captures; afterwards it checks that every image in the page is loaded and
visible. Result: 60 / 60 captures, 0 images not visible. Full-page shots use a visitor who declined
analytics; the first-visit shots show the header and the cookie banner.
