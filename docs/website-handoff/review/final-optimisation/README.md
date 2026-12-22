# Final content & conversion optimisation (PR #269, DEV `c803cfc39358`)

`before/` = DEV before the change (equal to production `e614ea87`), `after/` = DEV now; EN and CZ,
desktop 1440 px and mobile 390 px: home, Hospitality, privacy, Active, Workplace.

## Changes

1. Homepage hero: new subtitle and exchange sentence; the availability note only in European Deliveries.
2. Hospitality order: Hero → Benefits (merged with "what matters" and "how AYVO helps") → Collections
   (switch kept, Premium default) → Monthly fee & included → Process → Supply planning → AYVO OS →
   European deliveries → FAQ → Pilot → other segments.
3. Homepage AYVO OS block between Product & design and the Standard: a real view of the model portal
   (Circularity + monthly crates chart, labelled "Interactive preview · Illustrative data", no
   environmental results), ~28 kB per language, lazy; CTA → `technology/#portal` per language.
4. Copy in 13 languages (Active / Workplace headings, planning step 2, Active lead, CZ terms).
5. Privacy notice – public version without internal notes, indexable.
6. Enquiry confirmation e-mail with a summary, next steps, privacy link and company; Prague time in
   the internal notification.

## Tests

- Marketing 661/661, enquiry 24/24, Playwright e2e 64/64 (local).
- DEV: 196 pages × 7 widths, 0 problems; 40 screenshots, 0 images missing.

## Open facts for the privacy notice (owner)

1. Data-centre location of the production server (Hetzner) – one command on PROD:
   `curl -s http://169.254.169.254/hetzner/v1/metadata | grep -E "region|availability-zone"`.
2. Google Analytics 4 data retention setting (2 or 14 months; the notice now says "at most 14 months").
3. Retention policy of the mailbox hello@ayvo.co (the notice uses the criterion "as long as needed").
4. Accepted data processing terms with Hetzner and Google (Workspace, Analytics).
5. Final approval of the public text by a lawyer.
