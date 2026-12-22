# Test results – 2026-12-22, commit `9c3c6a11`

| Check                                                                                                                           | Result                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Marketing site tests (`apps/marketing`, incl. Docker container tests with the real headers)                                     | 665 / 665 pass                                                                      |
| Enquiry intake tests (`apps/enquiry`)                                                                                           | 24 / 24 pass                                                                        |
| Formatting (`prettier --check apps/marketing`)                                                                                  | clean                                                                               |
| Translation build check (13 languages: missing, empty, untranslated, placeholders)                                              | 0 problems                                                                          |
| Portal demo texts = the portal's current texts (`portal_texts.json` re-rendered in the test)                                    | equal                                                                               |
| Demo data consistency: overview vs. deliveries detail (next dispatch, crates, bottles, last delivery), 13 languages             | equal                                                                               |
| Screenshots: every image loaded and visible (60 captures)                                                                       | 0 not visible                                                                       |
| One saving metric (original − AYVO): cards = CSV total row (3 decimals, unrounded) = passport, 13 languages                     | consistent                                                                          |
| Supply planning (3 phases, segment units) on Technology and all segment pages; impact methodology without coefficients or links | as expected                                                                         |
| Collections picture area: Premium by default, names choose, lists visible without JS; enquiry preset `?area=hospitality`        | as expected                                                                         |
| Supply plan = orders = model (plan days, crates per delivery and per month)                                                     | consistent                                                                          |
| Illustrative model: months → year, CO₂e difference and %, reuse ≤ returns, chart = CSV = model, passport = model                | consistent                                                                          |
| Preview: one label, no development states, 6 working tabs, 12-month chart with tooltips and table, CSV per language             | as expected                                                                         |
| QR codes on Technology (13), decoded                                                                                            | 13 / 13 open `https://ayvo.co/demo/?lang=<language>`                                |
| Widths 320, 390, 768, 959, 960, 961, 1440 px × 196 pages on DEV (1 372 page loads)                                              | 0 horizontal overflow, 0 console errors, 0 broken images                            |
| Headers on DEV: `/demo/` framable by the same origin only; every other page `DENY`                                              | as expected                                                                         |
| Enquiry intake on DEV: token endpoint, cross-origin and incomplete posts refused                                                | as expected; the delivered real test enquiry of 2026-12-21 is the only spooled item |

## What the site tests cover

Every page in 13 languages with its own title, description, canonical, hreflang, Open Graph and
sitemap entry; every local link, anchor and asset resolves; image dimensions match the files and every
image has alt text; nothing loads from elsewhere except the opt-in analytics; no CO₂ figures,
percentages or compliance promises outside the stated places; no certification name unless verified;
the contact form, honeypot and result pages; the passport demo's language selection (13 languages,
`?lang=`); the Technology page (live demo, QR per language, portal views with their status) and the
Hospitality FAQ in every language.

## Page sizes

See `SIZES.md`.
