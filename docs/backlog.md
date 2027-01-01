# Backlog: unfinished requests and their priorities (the one overview)

This is the one list of open work. Every open pull request is here, with its priority, owner and next step. Keep it current whenever a PR is opened, parked, closed or merged (doc 075 §2).

- **Priorities:** the owner sets them; proposals are marked _(návrh)_.
- **WIP limit:** at most 3 functional requests in progress (owner 2026-12-28).
- **Parked requests:** the PR is closed, but the request stays here and its branch stays on GitHub. It is revived with a rebase, new tests and a review when its turn comes.

Last update: 2026-12-30 (evening). State verified on GitHub: 23 open PRs (this one included); merged on 2026-12-30: #273, #274, #275, #276, #277, #278, #279; closed: #174 and 26 parked or superseded PRs. An open PR is not active work: only the WIP table is in progress.

## Open pull requests (23)

### In progress: WIP 2 of 3

| PR             | Request                                                         | Priority | Owner  | Next step                                                                                                                                                                                                                |
| -------------- | --------------------------------------------------------------- | -------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #280 (this PR) | Claude Code guard: hooks and managed deny rules (audit phase 1) | P0       | Claude | independent security review (3 rounds, fixed); Codex review: installer lifecycle fixed (safe repeat and removal, rollback, explicit commit); after merge the owner installs it with sudo (`ops/claude-guard/INSTALL.md`) |
| —              | #273 real-data check of the offer calculation on DEV            | P0       | owner  | technically verified with labelled synthetic data (isolated DEV DB); a check with real data needs a signed-in user on DEV and the real inputs (W1 weights, carrier pallet tariff, cosmetics rate)                        |

### Waiting for a WIP slot

| PR   | Request                                                    | Priority _(návrh)_ | Owner  | Next step                                     |
| ---- | ---------------------------------------------------------- | ------------------ | ------ | --------------------------------------------- |
| #260 | Zákazníci: facility types and facilities (ADR 0053)        | P1                 | Claude | owner picks it for the next slot; then rebase |
| #262 | Monthly service for every place in rooms or beds (doc 074) | P1                 | Claude | owner picks it for the next slot              |
| #261 | Branded-bottle protection: evidence and proposal (doc 073) | P2                 | Claude | owner decides on doc 073                      |
| #270 | PROD releases from the DEV session (ADR 0056)              | P2                 | Claude | owner decides on PROD self-deployment         |
| #265 | ESG ledger and CO₂e model v0.1 (ADR 0055)                  | P2                 | Claude | waits: ESG paused by the owner on 2026-12-28  |
| #243 | Enterprise demo walk (fictitious hotels)                   | P3                 | Claude | waits for a slot                              |

### Documentation of approved models (docs-only, refreshed onto main 2026-12-30)

| PR   | Document                                     | Priority _(návrh)_ | Owner  | Next step                                                                    |
| ---- | -------------------------------------------- | ------------------ | ------ | ---------------------------------------------------------------------------- |
| #126 | doc 047: closed bottle cycle (R1)            | P1                 | Claude | owner review → merge **before #128** (both touch doc 047)                    |
| #128 | doc 048: R2/R3 models                        | P1                 | Claude | after #126: resolve doc 047 overlap, review, merge                           |
| #127 | ADR 0045: hotel portal first cut             | P1                 | Claude | owner review → merge                                                         |
| #176 | doc 064: public portal topology              | P2                 | Claude | review (also adds two tests, not docs-only) → merge                          |
| #162 | doc 061: portal gap map                      | P3                 | Claude | review → merge, or close if outdated                                         |
| #81  | doc 036: Finance failure state               | P2                 | Claude | review → merge (14 lines)                                                    |
| #194 | CLAUDE.md: commissions PR 1b                 | P2                 | Claude | review → merge                                                               |
| #195 | ADR 0046 addendum + doc 069: Finance closing | P1                 | owner  | on hold: potentially confidential (owner 2026-12-30), nothing more published |
| #205 | ADR 0049 + doc 071: hotel margin             | P2                 | owner  | owner review of the proposal                                                 |

### Blocked: decision of the owner, UOL or a physical test

| PR   | Request                                        | Owner  | Blocked by / next step                    |
| ---- | ---------------------------------------------- | ------ | ----------------------------------------- |
| #94  | Scheduled RB bank read (off)                   | owner  | no scheduled read on DEV/PROD (owner)     |
| #114 | Recorded monthly TEST runs + scheduler         | owner  | doc 040 §5 (owner + UOL)                  |
| #117 | Invoice number series                          | owner  | doc 040 §5                                |
| #118 | Default VAT rate                               | owner  | doc 040 §5                                |
| #123 | QR presentation profiles (ADR 0044)            | owner  | physical QR test                          |
| #159 | Obchod decisions for the owner (doc 060)       | owner  | owner answers                             |
| #34  | `verify-dev-acme.sh`: state and account e-mail | Claude | small and applies cleanly: review → merge |

## Deferred (one future task, owner 2026-12-30)

| Request                                           | Owner | Note                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository follow-ups of the infrastructure audit | owner | repository visibility (private) with a GitHub plan or organisation that keeps the `main` ruleset, CI minutes and optimisation, the private `ayvo-internal` repository, permanent encrypted off-server DEV backups (design ready). Not started until the owner opens it.                                                                                         |
| Activate real cleanup of `ayvo-dev maintain`      | owner | check on **2027-01-13** after 14 days of dry runs. Conditions: the dry-run lines in `/opt/ayvo/state/lifecycle/audit.jsonl` (maintain, docker retain, artifacts clean) name no wrong candidate; no unexplained refused or failed action; no worktree with unique work ever planned. Then owner GO and `install.sh --apply-maintenance` plus `auto_apply: true`. |
| Minimal operational metrics                       | owner | asked by the owner on 2026-12-30: a few running numbers (disk, backup age, errors, response time) from the existing health check; no new service. Taken up after the launch prerequisites.                                                                                                                                                                      |
| Potentially confidential content                  | owner | doc 072 figures and PR #195 are treated as potentially confidential; nothing more is published until the owner decides                                                                                                                                                                                                                                          |

## Launch prerequisites (P0 before the first customer)

Agents do every technical part that does not wait for anyone; an external dependency never blocks independent technical work. Numbers refer to doc 016 "Production blockers".

| Prerequisite                                                                                                                                                                                                                                                         | Technical part (agents)                                                                                                                                       | External dependency                             | Owner decision                                                                                   | Accepted when                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **End-to-end scenario on DEV** (#276, merged c8f9041c): customer → contract draft → hotel and billing agreement → supply plan → production → warehouse → dispatch → delivery → return → washing → refill → next delivery → TEST invoice → hotel portal → ESG figures | build one reproducible scenario from existing pieces: the full-walk tests on main; the closed #207 seed and the draft #243 walk as reference; fix what breaks | —                                               | —                                                                                                | the scenario runs green on demand on DEV, with evidence per step                                                                         |
| QR physical test, size and error correction, printer (doc 016 #1–3)                                                                                                                                                                                                  | label sheet and settings ready (ADR 0034)                                                                                                                     | printer, labels                                 | approve size and correction                                                                      | settings set on PROD; a printed label passes the test matrix                                                                             |
| Contract (doc 045)                                                                                                                                                                                                                                                   | the draft flow works; signed originals stored (#122)                                                                                                          | lawyer                                          | approve the template                                                                             | template version marked approved                                                                                                         |
| Live invoicing (doc 040 §5; #114/#117/#118)                                                                                                                                                                                                                          | TEST invoicing complete; number series, VAT and run models drafted                                                                                            | accountant                                      | invoicing rules                                                                                  | first live invoice reviewed by the accountant                                                                                            |
| Carrier (doc 067)                                                                                                                                                                                                                                                    | PPL integration implemented and tested against the documented API and the test provider                                                                       | PPL account (TEST answers 404 since 2026-11-15) | interim manual transport if PPL is late                                                          | one real shipment handed over and tracked, or the manual variant approved                                                                |
| PROD backups and restore (doc 016 #9–10)                                                                                                                                                                                                                             | runbook around the existing `ops/prod-backup` (`status`, `restore-check`), reviewed by an independent agent                                                   | —                                               | install and run it on PROD (owner access); decide a second copy of the files bucket (doc 035 §7) | `ayvo_backup status` green (hourly < 2.5 h, daily < 26 h, restore check < 8 days, doc 035 §5); one documented recovery of a file version |
| PROD alerting (doc 016 #11)                                                                                                                                                                                                                                          | `ayvo-dev health` (doc 075) adapted for PROD, prepared and reviewed                                                                                           | —                                               | install on PROD (owner access)                                                                   | disk 70/80/90 %, services and backup age alert by e-mail                                                                                 |
| Legal texts and GDPR (terms, processing, DPA)                                                                                                                                                                                                                        | list of processed personal data from the code                                                                                                                 | lawyer                                          | approve                                                                                          | texts approved and published                                                                                                             |
| PROD secrets rotation procedure (doc 016 #12, doc 012)                                                                                                                                                                                                               | write the procedure from the existing env files and keys                                                                                                      | —                                               | approve                                                                                          | procedure documented and one rotation rehearsed on DEV                                                                                   |
| Durable secondary bottle identity (doc 016 #13)                                                                                                                                                                                                                      | —                                                                                                                                                             | physical test                                   | choose the marking                                                                               | marking validated; until then quarantine of unidentified bottles                                                                         |
| Rate limits of mutation endpoints (doc 016 #7)                                                                                                                                                                                                                       | implement limits and the failure policy                                                                                                                       | —                                               | —                                                                                                | limits tested (P1 if the first customer starts with few users)                                                                           |

### State on 2026-12-30

| Prerequisite              | Implemented                  | Verified                                                           | Remaining technical work                                                                     | External dependency | Owner decision                                |
| ------------------------- | ---------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------- |
| End-to-end scenario       | test #276 (merged c8f9041c)  | CI on the final head green (scenario ran); independent review PASS | — (release acceptance on every release)                                                      | —                   | —                                             |
| QR physical test          | label settings (ADR 0034)    | no                                                                 | —                                                                                            | printer, labels     | size and error correction                     |
| Contract                  | draft flow, signed originals | in tests                                                           | —                                                                                            | lawyer              | approve the template                          |
| Live invoicing            | TEST invoicing               | in tests (TEST only)                                               | —                                                                                            | accountant          | invoicing rules (doc 040 §5)                  |
| Carrier                   | PPL integration              | against the test provider; PPL TEST answers 404                    | —                                                                                            | PPL account         | manual transport if PPL is late               |
| PROD backups and restore  | `ops/prod-backup`            | pending installation                                               | runbook, independent review                                                                  | —                   | install and run on PROD; second copy of files |
| PROD alerting             | `ayvo-dev health` on DEV     | pending installation                                               | PROD variant, review                                                                         | —                   | install on PROD                               |
| Legal texts and GDPR      | —                            | —                                                                  | list of personal data; export and erasure of a person's data are missing (security pass, P1) | lawyer              | approve                                       |
| Secrets rotation          | —                            | —                                                                  | write the procedure, rehearse on DEV                                                         | —                   | approve                                       |
| Secondary bottle identity | —                            | —                                                                  | —                                                                                            | physical test       | choose the marking                            |
| Rate limits of mutations  | sign-in, passport            | sign-in, passport in tests                                         | limits for mutation endpoints                                                                | —                   | —                                             |

PROD steps: Codex is not available (owner 2026-12-30). Claude prepares them and an independent review agent checks them; the owner runs what needs PROD access (CLAUDE.md Workflow).

## Minimal scope for the first customer (key product areas)

| Area                                          | First customer (minimal, must work end to end)                                                                                                                                                                                                                                                                     | Later                                                                                                                                                                                                                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bottle circulation                            | delivered → returned and identified (R1/R1.1) → washed (R2) → refilled and placed (R3-a/b) → next delivery; return issues recorded                                                                                                                                                                                 | bottle holds and quarantine (approved design, doc 020; needs the owner's PR-by-PR authorization); R3-c bottle view, pump write-off, large-receipt performance (P1; the closed #160/#164/#203 are reference material, rebuilt on today's main) |
| Deliveries (predictive in the business model) | supply plans per hotel (doc 032), set by an ADMIN from the offer's consumption norms (doc 072); orders created only from plans; no forecasting                                                                                                                                                                     | forecasting from actual consumption and returns                                                                                                                                                                                               |
| Hotel portal                                  | the hotel's own deliveries, invoices and ESG figures; password reset by e-mail (doc 038)                                                                                                                                                                                                                           | change password, log out everywhere, replace the authenticator (P1; #165/#163/#161 are reference material only)                                                                                                                               |
| ESG                                           | the figures the implemented read model produces (#241, `portal-esg.ts`): delivered crates and litres, reuse occurrences and litres, completed cycles in the period, cohort returned so far, exclusions; per hotel and period; **no CO₂e and no plastic-saved claim** (unavailable until a methodology is approved) | CO₂e and avoided single-use units with a documented methodology (ADR 0055 / #265), reports for certification                                                                                                                                  |

## Known minor items of the DEV lifecycle tool (no data or safety impact)

| Item                                                                  | Note                                                                                     |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `audit.jsonl` rotates at 20 MB, keeping 3 older files                 | history older than ~80 MB is dropped; docs call it append-only                           |
| `rotate_if_large` does not catch a rename error                       | one health run could end without an alert, only if the state directory loses permissions |
| A busy refusal of `maintain` (deployment or lock) raises a HIGH alert | rate limited to one mail per 30 min, resolved at the next run; should count as skipped   |

## Merged on 2026-12-30

| PR   | Request                                                                            | Result                                                                                        |
| ---- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| #273 | Offer calculation: catalogue crate weights                                         | merged 4dee0cbe; on DEV (core + Finance); real-data check stays in WIP above                  |
| #274 | Central DEV lifecycle management (doc 075)                                         | merged bee80c84; installed (crontab); `maintain` stays a dry run until 2027-01-13             |
| #275 | Launch prerequisites, doc 016, minimal first-customer scope                        | merged d9ae747d                                                                               |
| #276 | First-customer end-to-end scenario (two planned deliveries, signed-in portal view) | merged c8f9041c; CI shows the scenario ran; release acceptance from now on                    |
| #278 | Engineering principles, Finance ESLint boundary, backlog sync                      | merged 007fa402                                                                               |
| #279 | Current roles in CLAUDE.md; `AYVO_ENV_FILE` through turbo test tasks               | merged 79b84ae6 (audit phase 0)                                                               |
| #277 | Security: in-major updates of runtime dependencies                                 | merged 25171622 (zod, nodemailer, scoped overrides for body-parser, multer, qs); not deployed |

## Closed on 2026-12-30 (verified on GitHub)

- #174 (runbook: keep the running Caddy checkout) was closed as replaced by doc 075 §2.7 after #274. The parked and superseded PRs below were closed by the owner.

The owner closed these through the GitHub CLI. Each PR carries a comment with its reason. Closing does not delete a branch: the work stays on GitHub (`origin/<branch>`).

### Parked: needs rebase (still relevant, revive from the branch)

| Priority _(návrh)_ | Area     | Request                                           | PR   |
| ------------------ | -------- | ------------------------------------------------- | ---- |
| P1                 | Vratky   | Odepsat pumpičky X (step P)                       | #164 |
| P1                 | Vratky   | Large receipt without full reload (perf)          | #203 |
| P1                 | Výroba   | R3-c: bottle view readiness, crate, location      | #160 |
| P2                 | Portál   | Change password (hotel user)                      | #165 |
| P2                 | Personál | Change password (staff)                           | #166 |
| P2                 | Portál   | Log out of all devices                            | #163 |
| P2                 | Portál   | Replace the authenticator app                     | #161 |
| P2                 | Hotely   | Change history on the hotel detail                | #151 |
| P2                 | Hotely   | Country by name or ISO code                       | #244 |
| P3                 | Obchod   | Current cosmetics and main objection              | #167 |
| P3                 | Obchod   | Stage Pilot                                       | #168 |
| P3                 | Obchod   | Indicative calculation and price                  | #171 |
| P3                 | Sklad    | Quick actions on the overview                     | #135 |
| P3                 | Nákup    | Suppliers and barcodes at goods receipt (doc 033) | #42  |
| P3                 | Portál   | Hotel overview, circularity ratios                | #268 |
| P3                 | Testy    | Deterministic Finance outage (flake)              | #124 |
| P3                 | Testy    | DEV trial on an isolated seed                     | #207 |

Extra local work kept in the DEV archive (`refs/archive/20261230/*`):

- `pumps` (+1 e2e commit for #164);
- `q203` (+5 commits for #203);
- `rehearse2` (R3-c rehearsal for #160).

### Superseded (no longer a request)

| PR             | Reason                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------- |
| #150           | invoice package (ZIP) is in main: all six new files are there                                      |
| #214           | owner decision: this slogan is never merged                                                        |
| #65, #130, #64 | runtime isolation decided and implemented by ADR 0039                                              |
| #141           | commission model approved and implemented (#196–#202)                                              |
| #134           | test sync of 2026-11-07; the test changed since                                                    |
| #115, #116     | smoke of 2026-11-03 and its fixes; Finance UI changed since (#226); re-check with a new smoke test |
