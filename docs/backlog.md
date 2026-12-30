# Backlog: unfinished requests and their priorities (the one overview)

This is the one list of open work. Every open pull request is here, with its priority, owner and next step. Keep it current whenever a PR is opened, parked, closed or merged (doc 075 §2).

- **Priorities:** the owner sets them; proposals are marked _(návrh)_.
- **WIP limit:** at most 3 functional requests in progress (owner 2026-12-28).
- **Parked requests:** the PR is closed, but the request stays here and its branch stays on GitHub. It is revived with a rebase, new tests and a review when its turn comes.

Last update: 2026-12-30. State verified on GitHub: 25 open PRs, 26 closed by the owner on 2026-12-30.

## Open pull requests (25)

### In progress: WIP 3

| PR   | Request                                    | Priority | Owner  | Next step                                                                                                                    |
| ---- | ------------------------------------------ | -------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| #273 | Offer calculation: catalogue crate weights | P0       | Claude | independent re-review → owner GO → merge, deploy Core then Finance                                                           |
| #274 | Central DEV lifecycle management (doc 075) | P0       | Claude | reviewed (separate Claude agent) → merge → install on DEV (crontab; systemd timers after `enable-linger`, sudo) → close #174 |
| —    | Infrastructure audit DEV + PROD            | P0       | owner  | delivered; its follow-ups are one deferred task (below)                                                                      |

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

| PR   | Request                                        | Owner  | Blocked by / next step                               |
| ---- | ---------------------------------------------- | ------ | ---------------------------------------------------- |
| #94  | Scheduled RB bank read (off)                   | owner  | no scheduled read on DEV/PROD (owner)                |
| #114 | Recorded monthly TEST runs + scheduler         | owner  | doc 040 §5 (owner + UOL)                             |
| #117 | Invoice number series                          | owner  | doc 040 §5                                           |
| #118 | Default VAT rate                               | owner  | doc 040 §5                                           |
| #123 | QR presentation profiles (ADR 0044)            | owner  | physical QR test                                     |
| #159 | Obchod decisions for the owner (doc 060)       | owner  | owner answers                                        |
| #34  | `verify-dev-acme.sh`: state and account e-mail | Claude | small and applies cleanly: review → merge            |
| #174 | Runbook: keep the running Caddy checkout       | Claude | close when #274 is merged (replaced by doc 075 §2.7) |

## Deferred (one future task, owner 2026-12-30)

| Request                                           | Owner | Note                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository follow-ups of the infrastructure audit | owner | repository visibility (private) with a GitHub plan or organisation that keeps the `main` ruleset, CI minutes and optimisation, the private `ayvo-internal` repository, permanent encrypted off-server DEV backups (design ready). Not started until the owner opens it.                                                                                         |
| Activate real cleanup of `ayvo-dev maintain`      | owner | check on **2027-01-13** after 14 days of dry runs. Conditions: the dry-run lines in `/opt/ayvo/state/lifecycle/audit.jsonl` (maintain, docker retain, artifacts clean) name no wrong candidate; no unexplained refused or failed action; no worktree with unique work ever planned. Then owner GO and `install.sh --apply-maintenance` plus `auto_apply: true`. |
| Potentially confidential content                  | owner | doc 072 figures and PR #195 are treated as potentially confidential; nothing more is published until the owner decides                                                                                                                                                                                                                                          |

## Launch prerequisites (owner; not code)

| Prerequisite                                                                                         | Owner              | Next step                                            |
| ---------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------- |
| Physical QR test, approved QR size and error correction, printer verification (doc 016 blockers 1–3) | owner              | print and test labels; then the PROD settings        |
| Contract template legally approved (doc 045: working draft "K PRÁVNÍ KONTROLE")                      | owner              | legal review                                         |
| Live invoicing: number series, VAT, monthly run (doc 040 §5; #114/#117/#118)                         | owner + accountant | decision, then the blocked PRs                       |
| Carrier: PPL TEST answers 404 since 2026-11-15 (doc 067)                                             | owner              | PPL support, or an interim manual transport decision |
| PROD backups and a real restore test; PROD monitoring (doc 016 blockers 9–11)                        | owner / Codex      | read the PROD backup state, one restore test         |
| Legal texts and GDPR documentation (terms, processing, DPA)                                          | owner              | legal review                                         |

## Known minor items of the DEV lifecycle tool (no data or safety impact)

| Item                                                                  | Note                                                                                     |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `audit.jsonl` rotates at 20 MB, keeping 3 older files                 | history older than ~80 MB is dropped; docs call it append-only                           |
| `rotate_if_large` does not catch a rename error                       | one health run could end without an alert, only if the state directory loses permissions |
| A busy refusal of `maintain` (deployment or lock) raises a HIGH alert | rate limited to one mail per 30 min, resolved at the next run; should count as skipped   |

## Closed on 2026-12-30 (verified on GitHub)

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
