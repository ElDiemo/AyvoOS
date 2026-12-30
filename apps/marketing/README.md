# AYVO marketing site (ayvo.co)

Static EN / CZ / DE site in its own container — see
[ADR 0040](../../docs/adr/0040-marketing-static-site.md). No CMS: content lives here in Git.

```
site/index.html        EN  (https://ayvo.co/)
site/cz/index.html     CZ  (https://ayvo.co/cz/)  — CZ and DE written by hand; FR ES IT PL NL
                       SV DA NO PT FI generated from the English page (see below)
site/de/index.html     DE  (https://ayvo.co/de/)
site/404.html          the real 404 page
site/demo/             the digital bottle passport example (https://ayvo.co/demo/): the real
                       passport screen (product, 3 cycles, CO2e and "How we calculate impact")
                       with an example status, a fictitious "Hotel Aurora (example)" and the code
                       AYV-B-DEMO under one "Example – illustrative data" label; own demo.css +
                       demo.js, EN/CZ, noindex, no analytics; the example QR files beside it
site/assets/site.css   all styles (no inline styles: the CSP forbids them)
site/assets/site.js    footer year + language switch keeping the section
site/assets/img/       images (with width/height and alt in the HTML)
site/robots.txt, site/sitemap.xml
Caddyfile              headers, redirects of the old WordPress addresses, 404, /healthz
Dockerfile             the image (read-only, unprivileged)
```

## Changing content

1. Edit the text in all three language files (the sections have the same ids everywhere:
   `top`, `value`, `includes`, `how`, `why`, `pilot`, `standard` — keep them).
2. Use classes from `site.css`, never `style="…"` or inline `<script>`.
3. A new image: put it in `site/assets/img/`, reference it as `/assets/img/…` with its real
   `width`, `height` and an `alt` text.
4. `pnpm --filter @ayvo/marketing test` (files, links, languages, no tracking except the opt-in GA4 of `assets/consent.js`), then a PR →
   CI (also the container and browser tests) → DEV preview → acceptance → the same commit on PROD.

## Tests

- `pnpm test` — static checks of the files; container tests of the real image run in CI or
  with `AYVO_DOCKER_TESTS=1` (no network, read-only, headers, redirects, 404, 405).
- `pnpm test:e2e` — Chromium against the real image on 127.0.0.1:3300: every language at
  1440 / 390 / 320 px, no external requests, no CSP errors, images, favicon, language switch,
  CTAs, 404; screenshots to `docs/screenshots/marketing/`.

## Release (DEV preview → PROD, the same image)

1. Merge → `scripts/deploy-dev.sh` (once: Caddy gets :8443 and the `marketing` network), then
   `scripts/deploy-marketing-dev.sh`: builds the image (pinned base, revision label), replaces only
   the marketing container (restores the previous one if it fails), verifies
   `https://<DEV_DOMAIN>:8443` (tailnet), saves the tested image as an archive and prints its image
   ID and content digest.
2. PROD (after acceptance): `MARKETING_DOMAIN` in prod.env and an OS release with
   `compose.marketing.yml` → the edge is PREPARED; the certificates of apex and www are obtained
   (challenge-only forward on the old server); copy the archive to the server, then
   `scripts/deploy-prod.sh --marketing --image-archive <file> --expect-image <id> --expect-digest
<digest>` — SUCCESS only with valid HTTPS on both names. Rollback: `--marketing-rollback <revision12>-<image12>` (the release recorded as SUCCESS).
3. The content digest of a checkout: `sh apps/marketing/site-digest.sh apps/marketing/Caddyfile apps/marketing/site`.

## Pages and languages (13)

Every page type exists in all 13 languages: EN (`/`), CZ (`/cz/`), DE, FR, ES, IT, PL, NL, SV, DA,
NO (`/no/`, `lang="nb"`), PT and FI. One generator writes them all from shared templates:
`python3 -I -B i18n/pages.py site`, then `pnpm exec prettier --write site` and the tests.

- Templates: `i18n/web/` — `context.py` (language, addresses, texts), `chrome.py` (header, footer,
  consent, page skeleton), `blocks.py` (sections, cards, the circular process, visuals),
  `home.py`, `segments.py`, `cross.py`, `contact.py`, `build.py` (pages, sitemap, translation check).
  A design change is made once in a template and reaches every language.
- Texts: `i18n/pages_<lang>.py`, the same keys as `pages_en.py`. The build stops on a missing,
  empty, untranslated or placeholder-mismatched key; identical words are allowed only by name in
  `pages_keep.json`. Brand names and the slogan "Refill. Redefined." are not translated.
- Visuals: `i18n/visuals.json` + `node i18n/visuals_intake.mjs <dir> site <sharp>`; a slot without
  its file is not rendered. Replacing a file never changes the structure.
- The enquiry form posts to the enquiry intake (ADR 0054, `apps/enquiry`); a plain post lands on
  `/<lang>/contact/thanks/` or `/<lang>/contact/error/`.

## Collections and European deliveries (owner 2026-12-09)

Two sections on all 13 homepages, right after `#why`: `#collections` (one illustrative hotel
photo, `site/assets/img/ayvo-hotel-detail.webp` — towels, no product shown or claimed — beside
Essential / Premium / Signature in rows) and `#deliveries` (a dark band: the AYVO headquarters in
the Czech Republic, the enquiry link of the existing contact, a smaller map). `i18n/sections.py` renders them from `i18n/sections_texts.py`
(used by the templates). The delivery countries — the number in the heading, the
highlight in the map and the list under it — come only from `i18n/delivery_countries.json`, the
one verified list with its `source` (unique codes; the number = the highlight = the list); while it
is empty the section names only the headquarters.
The map `site/assets/img/ayvo-europe-map.svg` is static (no map service): regenerate it after a
change of the list with `node i18n/europe_map.mjs <world-atlas countries-110m.json>
<topojson-client.js> <d3-geo dir> site/assets/img/ayvo-europe-map.svg` (Natural Earth 1:110m,
public domain, via the `world-atlas` package), then `i18n/pages.py`.
