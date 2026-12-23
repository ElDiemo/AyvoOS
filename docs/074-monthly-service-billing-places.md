# 074 — Monthly service billing for every served place (supplement, for review)

**Status:** proposal for review (2026-12-20). Nothing in it is implemented. Two evidence tests only verify today's hotel behaviour: `apps/api/test/finance-billing-places-evidence.e2e.test.ts` (reads only) and `apps/api/test/finance-billing-isolated-issue.e2e.test.ts` (§9: real TEST issuing in a Finance database of its own; the hotels in the test run's core, never the shared DEV).

- It supplements doc 040 (hotel billing), ADR 0053 (facilities beside hotels, #260) and revize-3 (`AYVO_TARGET_DOMAIN_MODEL.md`, `AYVO_MIGRATION_STRATEGY.md`).
- The owner's rule of 2026-12-20 replaces revize-3's unit catalogue and its dispensing-point example.
- No schema or contract change, no migration outside an isolated test, no live invoice, no sending, no merge and no deploy until review.

## 1. The rule (owner, 2026-12-20)

- **One monthly service and one calculation for every place:** a hotel, a care home or any facility. No special path per segment.
- **The billed unit is ROOM / month or BED / month only:**
  - contracted rooms **or** contracted beds × the price for one such unit and month;
  - nothing per dispenser, person, exchange or visit;
  - rooms and beds are never added together, and one is never derived from the other.
- **Binding are the confirmed contract terms of the period.**
  - A place's size (#260: rooms or beds) only prefills an offer or a contract. It is never billed by itself.
  - The facility type may suggest the unit; it never decides it.
- **Existing hotel terms, prices and invoices stay as they are and are read as ROOM.** No history is deleted or rewritten.

## 2. Today (main 3a510239, verified in code and by the evidence test)

| Topic                                              | Today                                                                                                             | Evidence                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Hotel: rooms × own price, preview = what is issued | holds                                                                                                             | test 1; `invoices.service.ts` 294 (preview), 482–489 (lines), 536–537 (PDF lines) |
| Change of the count from a month                   | holds, earlier months unchanged                                                                                   | test 2                                                                            |
| Month already invoiced                             | shown with its invoice; a new request is refused (`ALREADY_INVOICED`), also between two concurrent requests       | test 3 (reproduction by fixture); isolated issue §9 (real issue, official routes) |
| Missing terms or a zero price                      | blocked, never a 0.00 invoice                                                                                     | test 4                                                                            |
| A place that is not a core hotel                   | **no agreement possible** (`HOTEL_NOT_FOUND`)                                                                     | test 5                                                                            |
| More than one service line per place               | **refused** (`BillingAgreement.hotelId` unique, `AGREEMENT_EXISTS`)                                               | test 5                                                                            |
| Unit and bed count                                 | **none**: `agreement_versions.billed_rooms`, `own_price_per_room_month`; `invoice_lines.billed_rooms`, `hotel_id` | test 6                                                                            |
| Invoice PDF unit                                   | **always rooms** (`texts.unitRooms` in cs/en/de; no bed unit)                                                     | test 7                                                                            |

## 3. Proposed model (for decision; Finance owns price and billing, the core owns the place and its operation)

### 3.1 The place, through a defined contract only

- **The core contract** offers `GET /api/internal/v1/finance/places`: `kind` (HOTEL | FACILITY) + `id` + `code` + `name` + address and country.
  - It never returns payers or portal access.
  - It is read under the Finance permissions, exactly like today's `/finance/hotels`.
  - Finance never reads core tables.
- **The existing `/finance/hotels` stays** for older Finance images until it is retired by its own decision.

### 3.2 Finance terms per place (v1: one monthly service, one effective agreement per place)

- **The agreement is keyed by `(place_kind, place_id)`, with one effective agreement per place** (DB).
  - There is one monthly AYVO service and no service selector in v1.
  - The existing `hotel_id` agreements are read as `(HOTEL, hotel_id)`. Nothing is copied or rewritten.
- **A version** (append-only, effective from a month, as today) holds:
  - the payer (a Finance customer);
  - the **unit `ROOM` | `BED`** and the **contracted quantity**;
  - the own price per unit and month, the currency, payment terms and billing timing.
  - A version with no unit is an error, never a guess. Old versions are read as `ROOM` × `billed_rooms`.
- **Default price list per unit and currency.**
  - A ROOM price never applies to beds, and the other way round.
  - A missing price for that unit blocks the item (as today).

### 3.3 One calculation for every path

- **One function computes an item:** quantity × price per unit-month, plus the unit, the place and the payer. It is used by:
  - the preview;
  - the single TEST issue;
  - the manual monthly run;
  - a later automatic run, once the owner and UOL approve it (doc 040 §5, §7).
- **Protection against billing twice stays in the database** and is generalised from `(agreement, month)` to `(place_kind, place_id, month)` on valid invoice lines. It holds also between concurrent runs and an older Finance image (a test across old and new writer).

### 3.4 Invoice lines and the PDF

- **New lines carry** `place_kind`, `place_id`, the place's code and name, `unit` and `quantity`.
- **Old lines keep** `billed_rooms`, read as ROOM. The PDF of an issued invoice is never regenerated.
- **The PDF unit** comes from the unit of the line's agreement version and the document's language: "pok." / "lůž." (cs), "rooms" / "beds" (en), "Zimmer" / "Betten" (de). It never comes from the kind or type of the place: a home billed by rooms prints rooms.

### 3.4a A single invoice and a summary invoice

- **A single invoice** has one place.
- **A summary invoice** covers one payer and one month, with one line per place, possibly HT and FC together.
- Both are made by the same calculation and protected by the same uniqueness per place and month.
- **The older Finance writer** knows only hotel agreements and rooms. After the first FC agreement or the first BED version it would:
  - skip that place silently;
  - or print a BED version as rooms.
  - So from that moment its issuing is stopped: the preflight refuses an image rollback.
  - The database also refuses an invoice line whose unit does not match the unit of its agreement version (an old writer sets no unit, which is read as ROOM). The run then fails visibly and never issues a wrong invoice.

### 3.5 Access

- **The payer is not access to places.** Portal grants stay per hotel (ADR 0045) until a separate ADR extends them.
- **A summary invoice HT + FC in the portal:** one active grant must cover the **whole** document, including every line, attachment, place list, amount and export.
  - Until FC grants exist, a mixed invoice is never made available to a hotel portal account.
  - Two grants are never added together, and access is never derived from the payer.
  - The existing rule "every place of the invoice within one grant" (ADR 0045) is kept and extended to the place kind.
- **Finance permissions** (`finance:billing_*`, `finance:invoices_*`) are unchanged. They never imply `facilities:*` or `hotels:*` in the core.

## 4. Acceptance example (fictional data only)

- **Setup:** one payer **P** with:
  - **HT-000101**, a hotel: **100 rooms × 350.00** CZK per room and month;
  - **FC-000101**, a care home: **120 beds × 290.00** CZK per bed and month.
  - The same digits on purpose.
- **Expected:**
  - The preview and the TEST invoice (and its PDF) show two lines, 100 pok. × 350.00 = 35 000.00 and 120 lůž. × 290.00 = 34 800.00, with a total of 69 800.00. **Never 220 rooms or 120 rooms.**
  - **A home billed by rooms:** a second care home **FC-000102** with **80 rooms × 320.00** is billed by rooms, although its type suggests beds.
  - **Repeating the month:** refused by the database, also when two runs are concurrent.
  - **A change of the quantity** from a later month leaves earlier months unchanged.
  - **Missing terms or a missing price for the unit:** the item is blocked and visible, never silently left out and never 0.00.
  - **Permissions:** a payer's portal account sees only its granted hotels; Finance roles see no core place data beyond the contract.
  - **Existing hotels:** the same preview, lines, totals and PDFs as before. This is a golden test against invoices issued by the current code.

## 5. By stages: today vs. what is needed

| Stage                                                          | Today                                                               | Needed (proposal)                                                                                                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acquisition and calculation (Obchod, offer quote ADR 0052)     | Offers count rooms; prospects become hotels                         | Unit Pokoj / Lůžko and a count in the offer, prefilled from the place; one calculation; no dispenser or person pricing                                                 |
| Contracts and price list                                       | Contract drafts (doc 045) and `BillingAgreement` per hotel in rooms | One contract item per place with its unit and quantity; default prices per unit; old drafts and signatures untouched                                                   |
| Plans, orders, brand, production, dispatch, transport, returns | Hotel only (`orders.hotel_id`, plans per hotel)                     | Out of #260. When facilities get orders: a place reference (kind + id), the same rules, brand protection as in doc 073                                                 |
| Billing, payments, commissions, economics                      | Rooms × price per agreement; payments by VS; commissions per hotel  | One calculation per place line with its unit; payments unchanged; commissions and economics read the place line (kind + id) and its unit, with no new hotel-only links |
| Portal, ESG, exports                                           | Per hotel (grants, ESG read model, accountant export)               | Unchanged until their own ADRs; exports carry the place code and unit of each line                                                                                     |

Shared screens use neutral terms (place, unit, quantity). Hotel wording stays only in hotel procedures. There is no mass renaming.

## 6. What is functional and what is a proposal

|                                           |                                                                                                                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Functional on main**                    | Hotel billing in rooms (preview, TEST issue, manual run), blocking of missing or zero prices, one valid invoice per agreement and month                           |
| **Functional in draft #260** (not merged) | A facility record with an optional size in rooms **or** beds, used only to prefill                                                                                |
| **Proposal only** (this doc)              | Places in the Finance contract, one agreement per place with a unit, BED billing, generalised protection against billing twice, PDF units, the acceptance example |

## 7. Rollback boundary (for the implementation)

- Additive Finance tables and columns, plus a reader of old rows as ROOM.
- Until the first non-hotel agreement or the first BED version exists, rolling back the image is free.
- **After that, the image rollback is stopped** (preflight). The older writer would skip the place or bill rooms (§3.4a).
- The protection against billing twice and the unit check on lines must be in the database before the first such version.

## 8. Open questions

1. The PDF abbreviation for beds in each language.

**Decided in review (2026-12-20):**

- v1 has one monthly service and one effective agreement per place.
- Finance and the common calculation come before offers.
- Labels come from the line version's unit and the document language.

## 9. Real isolated issue (done for the hotel path, 2026-12-20)

`apps/api/test/finance-billing-isolated-issue.e2e.test.ts`, 6 tests. Today's code is unchanged.

- **What is isolated is the Finance database:**
  - The test file creates it, sets it up with the deployment's role setup and migrates it as the schema owner.
  - At the end it drops the database and both roles, and checks that nothing is left.
  - It never writes to the Finance schema of the run's test database.
- **The hotels are created in this test run's core,** in the run's throw-away test database. Finance reads them over the real HTTP contract. Nothing touches the shared DEV or PROD.
- **Official routes only:**
  - the issuer, its CZK account, the default account and the run settings;
  - the payer, the hotels and their agreements;
  - `GET test-run/plan` and `GET test-run/preview`;
  - `POST invoices/test` and `POST test-run`.
  - No fixture with triggers off, no SQL write, no mail and no other external call.
- **Compared for every invoice:** the preview item, the API detail, the stored lines and the PDF.
  - The PDF is read row by row, by position and across pages. Each billed row must carry together its description (service, month and hotel), the rooms with "pok.", the unit price and the amount.
  - The total and the payment amount are checked too.
  - Swapping the hotel descriptions of two rows makes the test fail, even with the header, numbers and total unchanged (mutation check).
- **Every test runs on its own:** counts are increments, and each test has its own months.
- **Cases:**
  - a single invoice (100 × 350.00 = 35 000.00);
  - a summary of two hotels of one payer (35 000.00 + 33 600.00 = 68 600.00);
  - the monthly run (issue date and billed month from the plan, one invoice per agreement);
  - an identical repeat returns the same result; the same id with another payload gives `IDEMPOTENCY_CONFLICT`;
  - a new request for an invoiced month gives `ALREADY_INVOICED`, for a single invoice and for the run alike;
  - two different concurrent requests (single + run; two singles) give exactly one valid invoice per agreement and month; the run is all or nothing;
  - a summary of 50 agreements of one payer is issued; 51 lines are refused (400) by both routes, and nothing is issued.
- **Not proven:** facilities, BED and live invoicing. The FC and BED cases of §4 wait for the approved schema.
