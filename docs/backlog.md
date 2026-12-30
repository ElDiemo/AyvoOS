# Backlog: unfinished requests and their priorities (the one overview)

The one list of open work: active, waiting, parked and blocked. Keep it current whenever a PR is
opened, parked, closed or merged (doc 075 §2).

- A **parked** request keeps its branch on GitHub and is revived with a rebase, new tests and a review when its turn comes.
- The owner sets the priorities. Proposals are marked _(návrh)_.
- WIP limit: at most 3 functional requests in progress (owner 2026-12-28).

Last update: 2026-12-30 (DEV lifecycle cleanup).

## In progress (WIP 3)

| #   | Request                                    | PR   | State                                      |
| --- | ------------------------------------------ | ---- | ------------------------------------------ |
| 1   | Offer calculation: catalogue crate weights | #273 | fixes after review in the draft; re-review |
| 2   | Infrastructure audit DEV+PROD              | —    | audit delivered; PROD steps need the owner |
| 3   | Central DEV lifecycle management           | #274 | review, then install on DEV                |

## Waiting for a WIP slot (current, December)

| Priority _(návrh)_ | Request                                                    | PR                                 |
| ------------------ | ---------------------------------------------------------- | ---------------------------------- |
| P1                 | Zákazníci: facility types and facilities (ADR 0053)        | #260                               |
| P1                 | Monthly service for every place in rooms or beds (doc 074) | #262                               |
| P2                 | Branded-bottle protection: evidence and proposal (doc 073) | #261                               |
| P2                 | PROD releases from the DEV session (ADR 0056)              | #270                               |
| P2                 | ESG ledger and CO₂e model v0.1 (ADR 0055)                  | #265 (ESG waits, owner 2026-12-28) |
| P3                 | Enterprise demo walk (fictitious hotels)                   | #243                               |

## Documentation of approved models (docs-only; refreshed onto main 2026-12-30)

| Order | Document                                     | PR   | Note                                                                        |
| ----- | -------------------------------------------- | ---- | --------------------------------------------------------------------------- |
| 1     | doc 047: closed bottle cycle (R1)            | #126 | merge before #128 (both touch doc 047)                                      |
| 2     | doc 048: R2/R3 models                        | #128 | after #126                                                                  |
| 3     | ADR 0045: hotel portal first cut             | #127 |                                                                             |
| 4     | doc 064: public portal topology              | #176 | also adds two tests, not docs-only                                          |
| 5     | doc 061: portal gap map                      | #162 |                                                                             |
| 6     | doc 036: Finance failure state               | #81  |                                                                             |
| 7     | CLAUDE.md: commissions PR 1b                 | #194 |                                                                             |
| 8     | ADR 0046 addendum + doc 069: Finance closing | #195 | reconcile with the code first (e.g. `PERIOD_NOT_CLOSED` is not implemented) |
| 9     | ADR 0049 + doc 071: hotel margin             | #205 | proposal                                                                    |

## Parked: needs rebase (closed or to be closed; branch kept)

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

## Blocked (decision of the owner, UOL or a physical test)

| Request                                       | PR   | Blocked by                           |
| --------------------------------------------- | ---- | ------------------------------------ |
| Scheduled RB bank read (off)                  | #94  | owner: no scheduled read on DEV/PROD |
| Recorded monthly TEST runs + scheduler        | #114 | doc 040 §5 (owner + UOL)             |
| Invoice number series                         | #117 | doc 040 §5                           |
| Default VAT rate                              | #118 | doc 040 §5                           |
| QR presentation profiles (ADR 0044)           | #123 | physical QR test                     |
| Obchod decisions for the owner (doc 060)      | #159 | owner                                |
| `verify-dev-acme.sh` state and account e-mail | #34  | small; can be merged after a look    |

## Closed as superseded (2026-12-30)

#150 (in main), #214 (owner: never), #65, #130, #64 (ADR 0039), #141 (commission model implemented),
#134, #115, #116 (stale), #174 (replaced by doc 075, once #274 is merged).
