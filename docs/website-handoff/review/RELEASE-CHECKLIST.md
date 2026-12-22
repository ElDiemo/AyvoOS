# Production release – checklist, blockers, rollback (release candidate `a330f73d`)

Nothing here has been run on production. Each production step needs the owner's explicit approval;
Codex/owner performs it on AyvoOS-PROD.

## Remaining blockers (must be closed before the release)

1. **Owner approval** of the release candidate (content, design, all 13 languages) and merge of the
   draft pull request to `main` (the PROD marketing release loads only an image whose revision is on
   `origin/main`).
2. **Legal review of the privacy notice** (draft in 13 languages, `noindex`, not in the sitemap):
   legal basis per purpose, the form's consent tick box aligned with it, retention of the mailbox and
   backups, hosting provider, transfers outside the EEA (Google), B2B contact data. Remove the draft
   label only after approval.
3. **Company identification** (`REvolaris, s.r.o., Příčná 1892/4, 110 00 Praha 1, IČO 23261781,
Městský soud v Praze, C 423467`) – taken from the auditor's public-register extract; confirm against
   the register before publishing.
4. **Legal review of the illustrative environmental figures** (Directive (EU) 2024/825): the preview
   and the passport are labelled illustrative and the calculation "in preparation"; a lawyer confirms
   the wording, or the numeric comparisons are hidden (audit option) before the release.
5. **Enquiry intake in production** – prepared, not deployable yet:
   - a PROD release step that loads the accepted `enquiry` image (as for marketing/portal) does not
     exist in `scripts/deploy-prod.sh` yet; it needs its own small PR;
   - `ENQUIRY_MAIL_FROM` (approved Workspace relay sender) in PROD `prod.env`; the relay must accept
     the PROD server's IPv4;
   - monitoring of failed deliveries (worker log `enquiry_failed`) and of the spool size.
     Until then the edge answers `/enquiry` with 503 JSON and the form offers e-mail; the website can be
     released without the intake.
6. **Native-speaker pass** of the 12 non-Czech languages (the audit texts were translated by Claude).
7. **End-to-end enquiry** was verified on DEV on 2026-12-21 (notification and confirmation accepted by
   the relay) with the same, unchanged intake image; repeat once on PROD after the release step.

## Checklist (in order)

1. Owner approves; merge the PR (`main` CI green).
2. Build and accept on DEV from `main`: `scripts/deploy-marketing-dev.sh` → note image ID, content
   digest and archive; walk EN/CZ on DEV (home, Hospitality, Technology preview, privacy, contact).
3. Copy the archive to PROD (`sha256` of the file checked).
4. PROD edge (only when the enquiry routes should exist): the OS release from `main` mounts the new
   `deploy/prod/sites/marketing.caddy`; without the `enquiry` container both routes answer 503 JSON.
5. `scripts/deploy-prod.sh --marketing --image-archive <file> --expect-image <sha256:id>
--expect-digest <sha256>` → SUCCESS only with valid HTTPS on apex and www.
6. Checks on PROD: `https://ayvo.co/` 200, `www` → 301 apex, no `X-Robots-Tag` (indexable),
   `robots.txt`, `sitemap.xml` (156 URLs), `/privacy/` and `/demo/` `noindex`, CSP and HSTS, consent
   banner (GA4 only after "Allow"), the 13 QR codes open `/demo/?lang=…`, the DEV notice is not
   shown, `/enquiry/token` 503 JSON (or 200 once the intake runs).
7. Search Console: submit the sitemap (owner).

## Rollback

- **Website:** `scripts/deploy-prod.sh --marketing-rollback <release>` with the previous release from
  `state/marketing.log` (the same strict HTTPS checks); the container is replaced alone, the OS is not
  touched. If the new container does not become healthy, the script restores the previous image by
  itself.
- **Edge routes:** the previous OS release (its `marketing.caddy` has no enquiry routes; `/enquiry`
  then answers 405 and the form offers e-mail).
- **Enquiry intake (once deployed):** stop only the `enquiry` service (profile `enquiry`); its spool
  volume is never removed, waiting enquiries are delivered when it starts again.
- No database, migration or OS change is part of this release.
