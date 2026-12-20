# 073 — Protecting customer-branded bottles against mix-ups (proposal, P0 before the first private-label pilot)

**Status:** proposal for the owner's decision (2026-12-20). Evidence only:

- `apps/api/test/branding-first-crate.e2e.test.ts` (#242);
- `apps/api/test/branding-protection-matrix.e2e.test.ts` (this step).

No change to the data model, behaviour, shared data, production or permissions until the owner decides. No new module and no branching on a customer's name.

## 1. Today (main 3a510239, verified by the tests)

| Case                                                | Today                                                                                                                                                                   |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First crate of an order line                        | **Any** approved design of the product is accepted for any hotel. It then pins the line (`orders.service.ts:864`, `:900`).                                              |
| Hotel A ← group B's label / standard label          | accepted (GAP)                                                                                                                                                          |
| Standard hotel ← a private label                    | accepted (GAP)                                                                                                                                                          |
| Second crate of another revision on the same line   | refused `LINE_VERSION_MISMATCH` (holds)                                                                                                                                 |
| Another revision as the first crate of a fresh line | accepted (GAP)                                                                                                                                                          |
| Remove the last crate, then insert a wrong one      | the pin is cleared (`:1144`; DB `order_lines_pinned_check`: zero crates ⇒ no pin), so the wrong one becomes the new first (GAP)                                         |
| Two first crates of different designs at once       | one line never mixes them (holds), but **either** design may win (GAP)                                                                                                  |
| Approval revoked afterwards                         | allocation and preparation for dispatch still pass (GAP)                                                                                                                |
| Planned (supply-plan) and manual orders             | no line names a design. The only design column is the temporary pin (GAP)                                                                                               |
| Return → wash → next filling                        | the bottle keeps its design binding and is placed again only under its own design (holds, #242 test 3). It can reach another customer only through the first-crate gap. |

**Conclusion.** The pin is temporary by design: it guarantees a line never mixes designs, not that the design is the right one. The customer's lasting requirement must be **separate** from it.

## 2. Proposal (smallest model, for decision; not implemented)

**One source of approval: the existing `ProductLabelApproval`** (product × design version, revocable). No copies of products, recipes or price lists.

### 2.1 Proposed tables

1. **Label set:** a named set of exact design versions, at most one per product.
   - Each item must have an open approval for that product (checked on write, re-checked on use).
   - Kind `STANDARD` or `PRIVATE`.
   - A design version belongs to **at most one** set (DB unique), so a private label can never also be standard.
2. **Assignment of a set to a place** (hotel; facilities later):
   - append-only rows with a valid-from and a revocation (reason, author);
   - **one** active set per place (DB);
   - a set is shared only by places assigned to it **explicitly**, one row per place;
   - nothing is derived from the payer, name, group or country.
   - A place without an assignment is a standard place.

### 2.2 The expected design at the moment of the check

Resolved from the place's active assignment and the product. It is never copied into the order, so it works the same for manual, planned and already open orders.

- **PRIVATE place:** exactly the set's item for the product.
  - A missing item, a revoked approval, or two contradictory sources give **no expected design**. The line is blocked (`BRAND_APPROVAL_MISSING`) and never falls back to a standard label.
- **STANDARD place:** a design of the STANDARD set. A design of any PRIVATE set is refused.

### 2.3 Where it is checked (server, before any write)

1. **`addCrate`, also the first crate:** the crate cycle's design must equal the expected one, otherwise `BRAND_MISMATCH` (409). Nothing is written: no pin, no allocation, no event.
   - The answer names only the expected product and brand label, plus the scanned one.
2. **Before dispatch** (`complete`, `complete-and-label`, `shipment/ready`): every allocation is re-checked against the expectation **now**.
   - A revoked approval or a changed assignment stops dispatch.
   - The way out is the existing removal of a crate (append-only release) and a correct crate. Nothing rewrites history.
3. **Under a race:** the check runs under the existing order lock, the same lock that serialises the pin. So two first crates cannot both pass, and the loser is refused by the brand check, not by chance.
4. **Repacking** (cycle corrections) already refuses mixing designs in one crate. A repacked crate is checked again on allocation and before dispatch.

### 2.4 What stays as it is

- The temporary pin on the order line.
- `BINDING_MISMATCH` at the station.
- `WRONG_LABEL_DESIGN` (a label's print job must match the chosen design).
- `DESIGN_NOT_APPROVED`.

### 2.5 Staff

- The picking screen shows only **"Očekáváno: <produkt> · <značka/verze>"** and, on refusal, what was scanned.
- No switch to override it in the warehouse. A change of the requirement is an assignment change by the entitled person, with a reason.

### 2.6 Permissions (proposal)

- Reading: whoever may pick (`orders:pick`).
- Managing sets and assignments: a new, explicitly granted permission (ADMIN). Its exact name is part of the decision.

## 3. Physical label vs. the record: what we can and cannot know

- **What we can know: the QR identifies the sticker, not its print.**
  - At labelling the server checks that the scanned label's print job had the chosen design (`WRONG_LABEL_DESIGN`). So the **record** of a bottle's design is the design of the job that printed that QR.
- **What we cannot know from the QR:** whether the physical print really shows that design. Cases:
  - a misprint;
  - wrong pre-printed stock overprinted with QR codes;
  - a sticker applied to another bottle body and noticed later.
  - **We do not promise to verify the print from the QR.**
- **How a mismatch is found:**
  - a visual sample check at labelling and at packing, against the version's preview;
  - the return intake: an issue "etiketa neodpovídá evidenci" on that bottle, which never changes the binding automatically;
  - the hotel's report.
  - Each finding is a new event. The binding is corrected only by the existing supervised correction, never by overwriting.

## 4. Matrix the implementation must pass (isolated tests)

1. **A / B / standard:** every cross combination is refused at the first scan, before any write, and the intended pair is accepted.
2. **Same product, another revision:** refused also as the first crate.
3. **Remove the last crate, insert a wrong one:** refused.
4. **Return → wash → new filling:** the binding is kept; the refill and the next order are checked as in 1.
5. **Revoked approval and changed assignment:** open orders are stopped before dispatch; no generic fallback.
6. **Planned orders:** created and open orders follow the same check.
7. **Race:** two first crates (right and wrong) → the wrong one is always refused.
8. **Repacking:** checked again.
9. **History:** no event, pin or binding is rewritten.

## 5. Rollback boundary (for the implementation)

- Additive tables and checks.
- Until the first assignment exists, rolling back the image is free.
- After it, the older image would again accept any design. So the rollback must be decided explicitly before the pilot, and orders of private places are held in the meantime.

## 6. Open questions for the owner

1. **Who may manage sets and assignments,** and is it a security permission?
2. **Standard as an explicit set** (proposed), or "any design not in a private set"?
3. **Facilities (ADR 0053)** get the same assignment once they have orders. Is that a later step?
4. **Visual sample check:** at labelling only, or also at packing?
