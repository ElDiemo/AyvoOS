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

## 2. Proposal (rev. 3 after the second Codex review, 2026-12-20; for decision, not implemented)

**One source of approval: the existing `ProductLabelApproval`** (product × design version, revocable). No copies of products, recipes, designs or price lists. No branching by customer name. No warehouse exception. Facilities get this only once they have orders.

### 2.1 Three explicit sources of the expected design (never "no assignment = standard")

1. **Legacy standard**
   - Recorded only for existing places **with documented evidence**, e.g. an existing contract or a past delivery of standard labels, as an audited row per place with its source.
   - A place whose evidence is uncertain is **not** recorded. It stays unresolved until it is decided one by one.
   - It accepts only design versions approved **as standard** (§2.2).
   - A place created later never becomes legacy standard by default.
2. **Explicit standard:** the place is assigned to the STANDARD set by the entrusted administrator.
3. **Private:** the place is assigned to a PRIVATE set, shared only by places assigned to it one by one.
   - Nothing is derived from the payer, name, group or country.
4. **Unresolved:** a new place without a decision, or an assignment that was revoked or is contradictory.
   - Nothing is expected, so allocation and dispatch are **blocked**.
   - Never a silent fallback to standard.

### 2.2 Sets with versions, without copying designs

- **Label set:** a kind (STANDARD or PRIVATE), a name and **set versions** (append-only).
- **A set version** lists at most one design version per product. The items are references to existing design versions; a new version references the unchanged designs again, and nothing is copied.
  - Each item must have an open `ProductLabelApproval` when it is written, and is re-checked on use.
  - A design version belongs to sets of one kind only (DB), so a private design can never become standard.
  - **A private design version belongs to exactly one PRIVATE set** (DB: unique design version → set). It may appear again only in later versions of that same set, never in an unrelated private set. Sharing between customers happens only by assigning places to the same set, explicitly.
- **Default standard** comes only from design versions approved for the STANDARD set.
- **Assignment of a place to a set:** append-only rows (from, to, reason, author), one active per place (DB).

### 2.3 The binding requirement on the order line, apart from the temporary pin

- **When the line gets its first decision** (created manually, from a plan, or resolved), it stores a reference to the **binding requirement**: the set version and the exact design version for its product.
  - This is a new column, separate from `label_template_version_id`, which stays the temporary pin of allocated crates.
- **Changes never switch an open order automatically.** A line becomes **BLOCKED (requirement changed)** and keeps its requirement as it was when:
  - the approval of its design is revoked;
  - the place's assignment is revoked or changed (A → B);
  - a new set version changes or removes **this line's item**.
  - A new set version that keeps the same design version for this line's product does **not** block it: the requirement is still the same design and its set still allows it. Matrix case 6 says the same.
- **Explicit, audited resolution** (who, why, when), also for shipments already being prepared:
  - keep the old requirement, but only if its approval is still open **and** the design is still explicitly allowed for this place: named by the place's active assignment or an explicit, audited exception for this order. An open product approval alone is not enough, and without it the line stays blocked;
  - take the new one (the crates that no longer match must be removed through the existing append-only release);
  - or cancel the order.
  - History is never rewritten.

### 2.4 Synchronisation and the last check under our control

- **One lock order for every party,** so the order lock alone is not relied on:
  - **writers** take `FOR UPDATE` on the place's assignment row and on the affected approval or set version rows: a revocation, an assignment change, a new set version;
  - **readers** take `FOR SHARE` on the same rows, inside their own short transaction, after the order lock: the scan of a crate, completion, `shipment/ready`, hand-over.
  - So a revocation and a scan are serialised: whichever commits first, the other sees it.
- **The writer marks affected lines BLOCKED in its own transaction.** It finds them by requirement reference, with the open orders of the place.
- **The last check under our control is the hand-over confirmation, before any carrier call:**
  - the PPL pickup plan and the staff hand-over re-check every allocation in a short transaction;
  - the carrier request is sent after that commit, never inside a long transaction.
- **A revocation after the intent is recorded,** but before the carrier call or the physical hand-over: the pickup plan or carrier request is written but not yet sent, or the parcels are not yet taken.
  - The writer's transaction marks the line BLOCKED.
  - The sender re-reads the block right before the call, in its own short transaction, and does not send. The intent stays recorded, never deleted.
  - A request already in flight (UNCERTAIN) is resolved by looking it up, as today (doc 029), never re-sent. If the carrier has it, the parcels get an incident.
  - Staff are refused at the physical hand-over scan.
- **A revocation after the carrier has physically taken the parcels** cannot be undone automatically. It is recorded as an incident on those parcels.

### 2.5 Checks (server, before any write)

1. **`addCrate`, also the first crate:** the cycle's design must equal the line's binding requirement.
   - Otherwise `BRAND_MISMATCH` (409), and nothing is written: no pin, no allocation, no event.
   - The answer names only the expected product and brand and what was scanned.
2. **Completion, `shipment/ready`, the pickup plan and hand-over:** every allocation is checked against the requirement **and** its current validity, and a BLOCKED line stops them.
3. **Repacking:** cycle corrections already refuse mixing designs. A repacked crate is checked again at 1 and 2.

### 2.6 Visual sample check (recorded, a human check, not a proof)

- **At labelling:** the first bottle of every session, and of every new print series, is confirmed against the version's preview.
- **At packing** (`complete-and-label`): one confirmed sample per crate.
- Both are new append-only events with the author. A refusal stops that crate.

### 2.7 Rollback boundary: at the first private version, not at the first assignment

- An older image accepts any approved design anywhere. So the boundary is **the first PRIVATE set version**: the moment a private design becomes approvable for one customer only.
- **A trigger on new allocations alone is not enough.** It would refuse a private design at the wrong place, but an older image could still:
  - allocate a **standard** design for a private place;
  - hand over or send a shipment **already prepared** before a block.
- **Therefore, from the first use of the protected rules, rolling back to an unprotected image is stopped.** That moment is the first PRIVATE set version, the first assignment or the first binding requirement.
  - The deploy preflight refuses it (a detector counts private sets, assignments and requirements).
  - Only a fix forward is allowed.
- **The database guards proposed from the first version:**
  - allocation in both directions: the design must equal the line's binding requirement, and a line of a place with a requirement accepts nothing else;
  - the status changes towards dispatch (ready for pickup, a carrier request, hand-over) refuse a BLOCKED line.
  - Only after they are implemented and proven against an older image may the stop be relaxed, by a separate decision.

## 3. Physical label vs. the record: what we can and cannot know

- **What we can know: the QR identifies the sticker, not its print.**
  - At labelling the server checks that the scanned label's print job had the chosen design (`WRONG_LABEL_DESIGN`). So the **record** of a bottle's design is the design of the job that printed that QR.
- **What we cannot know from the QR:** whether the physical print really shows that design. Cases:
  - a misprint;
  - wrong pre-printed stock overprinted with QR codes;
  - a sticker applied to another bottle body.
  - **We do not promise to verify the print from the QR.**
- **How a mismatch is found:**
  - the sample checks of §2.6;
  - the return intake: an issue "etiketa neodpovídá evidenci", which never changes the binding automatically;
  - the hotel's report.
  - Each finding is a new event. The binding is corrected only by the existing supervised correction.

## 4. Matrix the implementation must pass (isolated tests)

| #   | Case                                                                                     | Expected                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A / B / standard, every cross combination at the first scan                              | refused before any write; the intended pair accepted                                                                                                                             |
| 2   | Same product, another revision, also as the first crate                                  | refused                                                                                                                                                                          |
| 3   | Remove the last crate, insert a wrong one                                                | refused                                                                                                                                                                          |
| 4   | Revoked approval: open order, prepared shipment                                          | BLOCKED until an explicit audited resolution; no generic fallback                                                                                                                |
| 5   | Assignment A → B with an older open order                                                | the order keeps A and is BLOCKED; never switched to B by itself                                                                                                                  |
| 6   | A new set version (one design changed)                                                   | unchanged designs referenced, not copied; only lines whose item changed are blocked; the others stay valid                                                                       |
| 6b  | Assignment revoked or A → B; resolution "keep A"                                         | allowed only while A is still explicitly allowed for the place; an open product approval alone keeps it blocked                                                                  |
| 6c  | The same private design version in an unrelated PRIVATE set                              | refused (DB)                                                                                                                                                                     |
| 7   | Race: revocation or assignment change vs. a first scan                                   | serialised; the scan sees the result of whichever committed first                                                                                                                |
| 8   | Race: two first crates (right and wrong)                                                 | the wrong one is always refused                                                                                                                                                  |
| 9   | Standard: legacy, explicit and unresolved places                                         | legacy and explicit accept only standard-approved designs; unresolved blocks                                                                                                     |
| 10  | Return → wash → refill → next order                                                      | the binding kept; checked as in 1                                                                                                                                                |
| 11  | Repacking                                                                                | checked again                                                                                                                                                                    |
| 12  | Sample check at labelling and at packing                                                 | recorded per session, series and crate; a refusal stops the crate                                                                                                                |
| 13  | Older image after the first use of protected rules                                       | the rollback is refused by the preflight; with the DB guards, its allocation of a private or a standard design to a private place and its dispatch of a BLOCKED line are refused |
| 13b | Revocation after the pickup or carrier request is recorded, before the call or hand-over | the line is BLOCKED; the request is not sent; an UNCERTAIN one is looked up, never re-sent; the intent is kept                                                                   |
| 14  | History                                                                                  | no event, pin, binding or requirement is rewritten                                                                                                                               |

## 5. Recommendations

- Sets and assignments are managed only by an entrusted administrator (a new permission, ADMIN only, `security_admin`).
- No warehouse exception.
- Facilities get this when they have orders.
- Legacy standard only for places with documented evidence; uncertain places are decided one by one.
- The sample check covers the first piece of every series at labelling and a sample at packing.
- The database protection comes with the first version, and the rollback to an unprotected image is stopped from the first use.

## 6. Open questions for the owner

1. **The evidence that counts for legacy standard:** a contract, a past delivery, or both?
2. **The sample check at packing:** per crate, or per order?
