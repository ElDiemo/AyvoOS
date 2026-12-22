# GO LIVE – checklist, blockers, rollback (release candidate `40def1d7` + #267 `ce6d3b38`)

Nothing here has been run on production. Every production step needs the owner's explicit approval
and is run by the owner on AyvoOS-PROD. Review status: no independent review was available on
2026-12-22; the checks below are the author's own (not an independent technical review).

## Blockers (all must be closed before GO LIVE)

| #   | Blocker                                                                                                                                                                          | Who            | State |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----- |
| 1   | Owner approval of the content (13 languages) and design; merge #266, then #267 (retargeted to `main`) – **merge commits, no squash**, so the DEV images' revisions are on `main` | owner          | open  |
| 2   | Legal review of the privacy notice (draft, `noindex`) using `LEGAL-REVIEW-PACKAGE.md`; remove the draft label only after approval                                                | lawyer         | open  |
| 3   | Facts only the owner can supply (`LEGAL-REVIEW-PACKAGE.md` §5): Hetzner data-centre country + DPA, server snapshots, GA4 data retention, mailbox retention                       | owner          | open  |
| 4   | Company identification confirmed in the public register (footer, contact page, notice)                                                                                           | owner          | open  |
| 5   | Illustrative environmental figures (portal preview, passport demo): the lawyer confirms the wording, or the numeric comparisons are hidden before launch                         | owner + lawyer | open  |
| 6   | Native-speaker pass of the 12 non-Czech languages (the second machine pass is done: `AUDIT-RESOLUTION.md`)                                                                       | owner          | open  |

Resolved in this round: descriptions ≤ 160 characters in the real HTML (391 checked); FR
"recommande"; consent vs. legal basis (owner: acknowledgement box); the production release step,
monitoring and rollback of the enquiry intake (#267).

## GO LIVE sequence (after the blockers)

1. Merge #266 and #267 (merge commits). `main` CI green.
2. DEV from `main`: `scripts/deploy-marketing-dev.sh` and `scripts/deploy-enquiry-dev.sh` → note the
   image IDs, the marketing content digest and the enquiry archive SHA-256 (the release candidate's
   values are below; rebuild if the merge changed the commits). Walk EN/CZ on DEV.
3. PROD OS release from `main` (`scripts/deploy-prod.sh --release <commit>`): brings the edge routes
   for `/enquiry` (503 JSON until the intake runs).
4. Copy both archives to PROD; check their SHA-256.
5. `sudo scripts/deploy-prod.sh --marketing --image-archive <file> --expect-image <id> --expect-digest <digest>`
6. `sudo scripts/deploy-prod.sh --enquiry --image-archive <file> --expect-image <id> --expect-archive sha256:<sum>`
7. `sudo bash deploy/prod/host/enquiry-check/install.sh` (the check timer, once).
8. Checks on PROD: `https://ayvo.co/` 200, `www` → 301 apex, **no** `X-Robots-Tag` (indexable),
   `robots.txt`, `sitemap.xml` (156 URLs), privacy/demo/result pages `noindex`, CSP and HSTS, consent
   banner (GA4 only after "Allow"), the 13 QR codes open `/demo/?lang=…`, no DEV notice,
   `--enquiry-status` = ok.
9. One real enquiry from the live form → arrives at hello@ayvo.co, confirmation to the sender.
10. Search Console: submit the sitemap (owner).

Release candidate artefacts on DEV (for reference; rebuild from `main` if commits change):
marketing `40def1d78fe3-20261222T171058Z`, image `sha256:c2b0a70f…8508d`, digest `f1beeceb…4390`;
enquiry `ce6d3b38efa5-20261222T171051Z`, image `sha256:ae586581…ed3c`, archive `sha256:f35bcba8…150a`.

## Rollback

| What           | How                                                                                                                      | Effect                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Website        | `scripts/deploy-prod.sh --marketing-rollback <release>` (previous release from `state/marketing.log`, same HTTPS checks) | only the marketing container; a failed start restores the previous image by itself                       |
| Enquiry intake | `--enquiry-rollback <release>` (from `state/enquiry.log`) or `--enquiry-stop`                                            | only the intake; the form offers e-mail while it is stopped; the spool volume and waiting enquiries stay |
| Edge routes    | OS rollback to the previous release (`--rollback <release>`)                                                             | `/enquiry` answers 405, the form offers e-mail                                                           |
| Monitoring     | `sudo bash deploy/prod/host/enquiry-check/install.sh --remove`                                                           | removes only the check                                                                                   |

No database migration and no AYVO OS behaviour change are part of this release.
