# 071 — Hotel margin: first DEV version (hotel × month)

Status: **proposal for the owner's approval** (owner brief 2026-11-19). Nothing here is implemented,
migrated or switched on. Finance code waits for the approval of the boundary (ADR 0049 §2). Every
point is marked **[OWNER]** (an explicit owner decision of 2026-11-19) or **[PROPOSAL]**.
Revised 2026-11-29 after the architecture review of #205 (against `main` bf0133c): the commission
comes from the authoritative closing per invoice line (§3.4), `priceAsOf` is not a source snapshot
(§4), one oversized hotel is `TOO_LARGE` (§3.6), unassigned returns are their own source (§3.5) and
a refill never prices a washed pump (§3.1). Proposed final decisions: §8a.
Reproducible calculation on fictional data: `docs/prototypes/071-hotel-margin.mjs`, check with
`node --test docs/prototypes/071-hotel-margin.test.mjs`; reading in batches (separate example):
`docs/prototypes/071-margin-batches.mjs`, `node --test docs/prototypes/071-margin-batches.test.mjs`.

## 1. What the overview answers

For one hotel and one month, what the hotel brought and what it cost:

| Line                       | Source                                                                                             | Note                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Výnos** (revenue)        | Finance `invoice_lines` of the hotel, billed month = M, not cancelled                              | [PROPOSAL] without VAT; DEV = TEST invoices, LIVE once doc 040 §5/§13 opens       |
| **Materiál** (materials)   | core: actual consumption of the bottles dispatched to the hotel, priced by Finance standard prices | [OWNER] new bottle = packaging + fill per consumption, refill = fill only         |
| **Doprava tam** (outbound) | core: crates dispatched to the hotel × Finance rate per crate                                      | [OWNER] at dispatch                                                               |
| **Doprava zpět** (return)  | core: returned crates received from the hotel × Finance rate per crate                             | [OWNER] only at the receipt of that crate                                         |
| **Provize** (commission)   | the authoritative Finance closing per invoice line of the hotel (approved items + what is open)    | [PROPOSAL] by the line's billed month, any statement period; approved only (§3.4) |
| **Marže před provizí**     | revenue − materials − outbound − return                                                            | [OWNER] shown separately                                                          |
| **Marže po provizi**       | margin before − commission                                                                         | [OWNER] shown separately                                                          |

[OWNER] A hotel's margin is its **contribution**. It is not the company result: rent, the
accountant, wages and other overheads are never allocated to a hotel (§6).

## 2. Map of today's sources (summary)

Details: the map of 19. 11. 2026, checked against `main` bf0133c on 29. 11. 2026.

| Input               | Today                                                                                               | Gap                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Revenue             | Finance `invoice_lines` (hotel × month, rooms × price)                                              | TEST only                                                                              |
| Prices              | core procurement per receipt line (`goods_receipt_lines`, `goods_receipt_line_costs`)               | **not used** [OWNER]: standard prices in Finance instead                               |
| Consumption         | core `inventory_movements` (LABEL_APPLICATION, FILL, …) linked to bottle events and BOM lines       | quantities only, which is all that is needed                                           |
| First use vs refill | `bottle_fill_circulations` (anchor LABEL_APPLIED vs REUSE_READY, R3a #152) and refilling (R3b #154) | none: the refill's FILL skips the recipe's PUMP lines; the washed pump has no movement |
| Crate out           | orders → allocations → crate cycles DISPATCHED, shipments/parcels                                   | no transport cost anywhere                                                             |
| Crate back          | `return_receipts` (+ lines with the returned cycle)                                                 | no return-transport cost anywhere                                                      |
| Commission          | Finance closing `computeClosing` + approved statements (#196–#202, #224)                            | per invoice line; a late line is due after the latest statement (§3.4)                 |

## 3. Boundary and contract [PROPOSAL]

### 3.1 Core contract (read-only, ADR 0039)

`GET /api/internal/v1/finance/margin/activity?month=YYYY-MM&hotelIds=…` (service token, ≤ 200
hotels per call, like the commission contract). It returns **events and quantities, never money**:

- `dispatches[]`: `crateCycleId`, `hotelId`, `dispatchedOn` (Prague day). The dispatch is the
  **only source of the recipient** of everything in that crate.
- `circulations[]`: one per bottle in a crate dispatched in M.
  - Fields: `crateCycleId` (the crate the bottle was **dispatched** in), `bottleId`,
    optionally `filledInCrateCycleId` (where it was filled, if different — information only).
  - No hotel of its own: the hotel comes from the dispatch of `crateCycleId` (§3.3).
  - `kind`: `FIRST_USE` (anchor LABEL_APPLIED) or `REFILL` (anchor REUSE_READY, R3a).
  - `consumed[]`: `movementId` (the core inventory movement), `item` (inventory item code),
    `itemKind` (BOTTLE_BODY | LABEL | PUMP | LIQUID | OTHER), `unit`, `qty` (exact decimal
    string), `on` (day of the movement).
- `replacementIssues[]` (per circulation, **not on `main` today**): a part really issued from stock
  to replace a broken one, as its own core event and movement. Never a washed pump (§ Rules).
- `returns[]`: one per return receipt line actually scanned whose cycle's dispatch names a hotel
  of the call. Returns without a proven cycle or hotel are **not** in the hotel pages: they are
  the month's own source `unassignedReturns` (§3.5).
  - `returnLineId` (core `return_receipt_lines.id`), `kind` (`CRATE` = the crate's QR scanned |
    `CONTAINER` = a box without a crate QR).
  - `crateCycleId`: the returned cycle (unique per line in the DB), null for a CONTAINER.
  - `hotelId`: the hotel of **that cycle's dispatch** (cycle → allocation → order), or null. Never
    the hotel picked on the receipt; that one comes only as `receiptHotelId`, a hint.
  - `scannedOn`: the Prague day of the line's scan (`scanned_at`).

Rules:

- The core reports **only actual consumption**. For a refill that is the fill: on `main` the
  refill consumes the FILL lines without PUMP lines (`filling.service.ts`), and the washed pump
  comes from the pool without a stock record.
- If the core ever reported a bottle body, a label **or a pump** on a refill, Finance refuses it
  as a data error (`REFILL_CARRIES_PACKAGING`). The old body, label and washed pump are never
  priced again, and a washed pump never gets a cost invented for it.
- A replacement really issued from stock is a **different event** (`replacementIssues`). Until the
  owner confirms its rule (Q3) it is listed, never priced, and makes the month NEÚPLNÉ
  (`REPLACEMENT_RULE_OPEN`). `main` has no such event today.
- Core down for a single hotel's detail = Finance 503. A many-hotel overview is read over several
  calls (§3.6); a hotel that was not read whole is shown as PARTIAL, never computed from part of
  its rows.

### 3.2 Finance tables (not implemented)

- `margin_standard_prices`:
  - columns: `item`, `unit`, `price` NUMERIC(19,4), `currency` = CZK, `vat` = EXCLUDED,
    `effective_from` (day), `recorded_at`, `recorded_by`, `reason`;
  - append-only, a correction is a new version;
  - unique (`item`, `effective_from`, `recorded_at`); CHECK price ≥ 0.
- `margin_transport_rates`:
  - `kind` OUTBOUND_CRATE | RETURN_CRATE, other columns as above, the unit is a crate.
- No table of results: the overview is **computed on read** in v1, like the commission preview.
  A frozen monthly snapshot is a later decision (Q8).
- Permissions: `finance:margin_read` and `finance:margin_prices_manage`, both ADMIN only, granted
  in the migration. They are new ADMIN codes, so they need #204 deployed first.

### 3.3 Recipient after a repack, and one unique key per amount [PROPOSAL]

**Recipient.** A filled bottle can be repacked (doc 025 „Přeložit lahev / hotové lahve“) into
another crate before dispatch. A repack has **no inventory movement** (doc 025: never a second
consumption), so it moves no cost and adds none.

- The recipient of a bottle's consumption is the hotel of the crate it was **dispatched** in,
  never the crate it was filled in.
- The costing month is that crate's dispatch month (§4); the consumption keeps its own day for
  the price.
- A circulation whose crate was never dispatched (a cancelled cycle, a bottle still in stock)
  has no recipient. The core does not report it. If it ever did, Finance refuses it
  (`CIRCULATION_NOT_DISPATCHED`) and never guesses a hotel.

**Unique key.** Every amount has exactly one key from its source row:

| Amount     | Key                                                                         |
| ---------- | --------------------------------------------------------------------------- |
| Revenue    | `REVENUE:<invoice_lines.id>`                                                |
| Material   | `MATERIAL:<inventory_movements.id>`                                         |
| Outbound   | `OUTBOUND:<crate_cycles.id>` (one cycle = one circulation, dispatched once) |
| Return     | `RETURN:<return_receipt_lines.id>` (and each returned cycle at most once)   |
| Commission | `COMMISSION:<statement item id>` (and one closing answer per invoice line)  |

- The keys are checked over the **whole input**, not only the hotel × month, so a movement can
  never land in two hotels or two months.
- A duplicate is a data error of the whole computation (`DUPLICATE_COST_KEY`), never priced
  twice and never silently dropped.
- The overview's detail lists every line with its key, so the admin can trace each koruna to its
  source.

### 3.4 Commission from the authoritative closing, per invoice line [PROPOSAL]

**Why not "the salesperson's statement for M is approved"** (review 2026-11-29, P1): an approved
statement of M without an item for the hotel proves nothing. `computeClosing`
(`apps/api/src/finance/commission-closing.ts`, doc 069 §5a) makes a line due in its billed month
or, if the salesperson's latest statement is already that late, in the month **after** it. So:

- an invoice for October issued after October was approved is due in November's statement;
- a correction (`CANCELLED`, `REATTRIBUTED:<revision>`) of an approved item is due after the latest
  statement too, also when the new recipient is the Firemní hotel (a reversal only).

**Rule.** The commission of hotel × M is read **per Finance invoice line** of that hotel with billed
month M (also a cancelled line that was booked), from the closing's own result, never from a second
rate calculation:

- `approvedItems`: every REGULAR / CORRECTION item of the line in an **approved** statement,
  **whatever the statement's period**. They count in M, the line's billed month, exactly once
  (key `COMMISSION:<item id>`).
- `open`: what the closing still has for the line, evaluated without the cut-off of one month:
  - `PENDING` an item not approved yet, with its `dueMonth` (may be later than M);
  - `FLAG` a blocking flag (`TERMS_MISSING`, `CURRENCY_UNSUPPORTED`, `BEFORE_COMMISSION_START`,
    `EARLIER_PERIOD_OPEN`);
  - `UNRESOLVED` a line nobody gets (`UNASSIGNED`, `BEFORE_COMMISSION_START`);
  - nothing.

Implementation note (after the ADR approval, not now): the per-line part of `computeClosing` is
extracted into one pure function that both the closing and the margin call, with the same tests;
no rate, binding or due rule is duplicated.

| State of hotel × M   | When                                                                                | Commission                           | Month       |
| -------------------- | ----------------------------------------------------------------------------------- | ------------------------------------ | ----------- |
| `NONE_COMPANY_HOTEL` | every line settled, Firemní hotel (`recipient: null`), no item                      | 0.00 (explicit)                      | complete    |
| `NONE_BEFORE_START`  | every line is the closing's `UNRESOLVED BEFORE_COMMISSION_START` (Q14)              | 0.00 (explicit)                      | complete    |
| `APPROVED`           | every line settled                                                                  | Σ approved items (a reversal → 0.00) | complete    |
| `NOT_YET_APPROVED`   | an item is `PENDING` (any due month), or a valid revenue line has no closing answer | approved items only, listed apart    | **NEÚPLNÉ** |
| `BLOCKED`            | a closing `FLAG` on a line                                                          | approved items only                  | **NEÚPLNÉ** |
| `UNASSIGNED`         | a line `UNRESOLVED UNASSIGNED`                                                      | approved items only                  | **NEÚPLNÉ** |

- „Bez provize“ is shown only from an explicit answer of the closing. It is **never inferred** from
  a missing or an approved statement.
- The detail shows each open line with its due month, so the admin sees where it will be approved.
- A preview estimate is never used as a commission cost (Q7).
- „Bez provize“ is no shortcut for the rest: a missing standard price still makes a Firemní
  hotel's month incomplete (§5).

### 3.5 Unassigned costs [PROPOSAL — recommended DEV default, for the owner to confirm]

- A return line is a hotel's cost only when the crate was **scanned** (`CRATE`), its cycle is
  known and that cycle's dispatch names the hotel.
- Otherwise it is a **nezařazený náklad** of the month (the return rate on the scan day):
  - `NO_CYCLE`: a box without a crate QR (CONTAINER);
  - `NO_HOTEL`: a scanned crate whose dispatch hotel the core cannot prove.
- The admin sees each one with its key, reason, day, rate and the receipt's hotel as a **hint**
  only. Nothing assigns it to a hotel automatically; an assignment by hand would be a later,
  separate decision (not in v1).
- Unassigned costs are real costs of the company: they appear in the company view (§6), never in
  a hotel's contribution.
- **Their own source** (review 2026-11-29): the core returns them in one separate read per month
  (`unassignedReturns`, with its own count and `readAt`), including a CONTAINER without a
  `hotelId`. They are never copied onto each hotel page; a hotel page carrying a return of
  another or of no hotel is `UNRECONCILED` (`FOREIGN_RETURN`). Not read = PARTIAL, never "none".
- The same default holds for a repacked bottle (§3.3): costed **once**, at the hotel of the
  actual dispatch.

### 3.6 Large volume: several calls, a hard deadline, partial, unreconciled or changing source [PROPOSAL]

Decision text: ADR 0049 §4. Reproducible model: `docs/prototypes/071-margin-batches.mjs` (§7b).

**Why one time watermark is not enough** (re-review 2026-11-20):

- `now()` in PostgreSQL is the **start** of the writing transaction.
- A transaction that starts before the first page and commits between two pages has rows with
  `recorded_at` ≤ the watermark that the first page could not see. Later pages then see them, so
  the listing can show half of a transaction: a state that never existed.
- A sequence value is taken at the insert, before the commit. A keyset cursor over `seq` can
  therefore pass a value that commits later, and that row is lost for ever.
- The prototype test shows both effects on one late transaction.

No variant holds a DB transaction across the network. `pg_export_snapshot()` would need its
exporting transaction open for the whole read, so it is rejected.

**Variant S — a stable listing over several calls** (workable, needs a core migration):

- The first call returns the core's `pg_current_snapshot()` as a token.
- Every later call filters each source row by
  `pg_visible_in_snapshot(row.created_xid, token)`, in its own short transaction.
- Each append-only source table needs `created_xid xid8 NOT NULL DEFAULT pg_current_xact_id()`:
  inventory movements, crate (cycle) events, return receipt lines, and their link rows.
- Every page then sees exactly the committed state of the first call's moment, whatever commits
  later. The token is 64-bit, so there is no wraparound.
- Rows that change in place cannot be read this way. Their append-only events are used instead.
- The token's lifetime is bounded by the overview's deadline.

**Variant H — recommended for v1** (no core schema change, with a narrower validity):

- Each call returns **whole hotels only**, ≤ 200 hotels and ≤ 1 000 circulations, and never
  splits a hotel.
- **One hotel over the page limit** (more than 1 000 circulations in M): the core answers
  `TOO_LARGE` for it with its count and no rows. Finance shows that hotel PARTIAL (`TOO_LARGE`),
  without money, and does not retry it; a hotel that arrives with more rows than the limit, or
  with fewer rows than its own total, is refused the same way — never a truncated success. A
  bigger limit or Variant S is a later decision, measured on real volume.
- A cursor that does not advance stops the chunk (`NO_PROGRESS`): never an endless retry.
- Each call is read in **one short read-only REPEATABLE READ transaction**, so every hotel is
  internally consistent as of that call's `readAt`.
- **What it does not promise:** two hotels may describe two different moments. Each hotel row
  shows its own `readAt`.
- **The fingerprint covers every value that changes money**, not only keys and counts:
  - hotel, crate cycle, dispatch day, bottle count and crate state;
  - the circulation kind;
  - each consumption's movement, item, item kind, unit, quantity and day;
  - each return line's kind, cycle, hotel and scan day.

  The core computes it (SHA-256 over a canonical text, fixed field order, rows sorted by key) in
  the same transaction as the rows. Finance recomputes it from what arrived, and any difference is
  `FINGERPRINT_MISMATCH`. For example, the same keys and counts with a quantity of 0.300 instead
  of 0.330 is a mismatch.

- **Two moments in one hotel row, never claimed as one:**
  - the core part is as of `readAt`;
  - Finance reads its own inputs (revenue, commissions, standard prices, rates) in its own short
    transaction, at `financeReadAt`;
  - the row shows both;
  - a core verification cannot cover Finance's inputs, so no common Finance + core moment is
    claimed.
- **No sum over hotels in v1:**
  - neither the company view nor totals across hotels;
  - a late transaction can be in one hotel's read and not in another's (§7b);
  - a sum returns only with a proposal that proves the consistency of **all** its inputs, core and
    Finance (for example Variant S plus Finance read in one transaction at the same moment). That
    is not part of v1.
- An inconsistent aggregation is **never merged**.

**Time limits (proposal values):**

- one hard total budget of 60 s for the whole build, checked **before every try**, retries
  included;
- each try gets `min(10 s, remaining budget)`;
- one retry of a failed page, only if budget remains;
- with no budget left, nothing more is tried, and the overview never keeps reading in the
  background.

**States of a hotel's source:**

| State          | When                                                                                                                                             | Shown                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| `COMPLETE`     | read whole in one call; counts and fingerprint agree                                                                                             | the hotel × month (§1, §5) with its `readAt`               |
| `PARTIAL`      | not read: `NOT_READ`, `DEADLINE`, `SOURCE_UNAVAILABLE`, `NO_PROGRESS`; `TOO_LARGE` (not retried)                                                 | **„Zdroj nenačten celý“**, no costs, no margin, retry      |
| `UNRECONCILED` | read but does not add up: `COUNT_MISMATCH`, `CRATE_COUNT_MISMATCH`, `FOREIGN_CRATE`, `FOREIGN_RETURN`, `FINGERPRINT_MISMATCH`, `DUPLICATE_HOTEL` | **„Zdroj nesjednocený“**, no costs, no margin, the reasons |

**The aggregate** has its own state: a consistent sum with `asOf`, or none, because the source is
incomplete, it changed during the read, the deadline came, or the scope is too large.

- Unlike a missing price (§5), a PARTIAL or UNRECONCILED hotel shows **no known costs so far**,
  because part of the rows could look like a final, lower cost.
- The overview header shows the counts COMPLETE / PARTIAL / UNRECONCILED and the aggregate state.

## 4. Validity of prices and rates [PROPOSAL]

- The version in force on the **day of the cost event**:
  - the greatest `effective_from` ≤ that day;
  - among versions with that same `effective_from`, the latest `recorded_at` ≤ `priceAsOf`
    (by default the moment of the computation).
- Day of each cost event:
  - material: the day of the consumption movement;
  - outbound: the dispatch day (the hand-over to the carrier, cycle `DISPATCHED`);
  - return: the day **that crate was scanned** on the return receipt (§3.5, §10.1).
- Days are Europe/Prague. A version is never edited. A correction for the same effective day is a
  new version with a reason.
- **`priceAsOf` is not a snapshot of the sources** (review 2026-11-29). It reproduces the choice of
  price and rate versions for the **same inputs**, nothing more. A late invoice, a recipient
  correction, a commission item or a return that arrives later changes the result of the same
  `priceAsOf`. v1 therefore shows three moments and promises nothing else:
  - the core part as of `readAt` (per hotel, §3.6);
  - Finance's inputs as of `financeReadAt`;
  - the price versions as of `priceAsOf`.
    Reproducing a whole earlier report needs an explicit snapshot of all sources (Q8), not in v1.
- Prices are CZK without VAT; anything else is refused. The unit must equal the consumption's
  unit, and nothing is converted.
- Month of each cost:
  - materials in the **dispatch month** of the crate to the hotel;
  - return transport in the **month of the crate's scan**;
  - commission in the item's **billed month**;
  - revenue in the **billed month**.
- Rounding: each cost line = qty × price, half-up to 0.01 CZK. Totals are sums of rounded lines.
  The accountant confirms this together with O9 of ADR 0046.

## 5. Incompleteness is visible [PROPOSAL]

A hotel × month is **NEÚPLNÉ** when any of these is missing:

- a standard price for a consumed item on its day (or a different unit);
- a transport rate on the dispatch or receipt day;
- a valid invoice line for the month;
- the commission of a line is open in the closing (`NOT_YET_APPROVED` with its due month,
  `BLOCKED`, `UNASSIGNED`, no closing answer — §3.4); a Firemní hotel or a month before the
  commission start is complete with 0.00;
- a replacement issued from stock waits for its rule (`REPLACEMENT_RULE_OPEN`, Q3).

Then:

- the overview lists every reason (item, day, bottle or crate);
- the known costs are shown as **"známé náklady zatím"**;
- the margin before and after commission is **not shown**;
- a missing value is **never 0**;
- the company view (§6) is also incomplete.

A hotel whose **source** is PARTIAL or UNRECONCILED (§3.6) is a different case: no costs at all
are shown, only the state and its reasons.

## 6. Hotel contribution vs company result [OWNER]

- **Hotel contribution** = margin after commission of that hotel × month, made only of costs
  directly caused by the hotel (§1).
- **Company result** is a different figure:
  - Σ hotel contributions − unassigned costs (§3.5) − overheads that belong to no hotel: rent,
    the accountant, wages,
    washing and labour, depreciation, software, …;
  - it comes from accounting, not from this overview;
  - v1 does **not** show it (no sum over hotels, §3.6); the prototype's `companyView` only
    defines the difference, and it is never called "zisk hotelu".
- The overview is labelled **"Příspěvek hotelu"**, never "zisk".

## 7. Example with two circulations (fictional; the prototype test)

Fictional hotel _Hotel Smyšlený_, one crate of 40 bottles.

**Prices (CZK without VAT):**

| Item           | From 1. 9. 2026 | From 1. 11. 2026                                      |
| -------------- | --------------- | ----------------------------------------------------- |
| bottle         | 18.00           |                                                       |
| label          | 2.50            |                                                       |
| pump           | 9.00            |                                                       |
| liquid         | 120.00 / l      | 130.00 / l (a correction to 128.00, recorded 20. 11.) |
| outbound crate | 95.00           |                                                       |
| return crate   | 80.00           |                                                       |

**Revenue and commission:** revenue 4 500.00 a month; commission 900.00 a month (approved).

|                          | October: circulation 1 (new bottles)                       | November: circulation 2 (refill)                               |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------- |
| Events                   | filled 5. 10., dispatched 6. 10.                           | crate CC-1 received 3. 11.; refilled 4. 11., dispatched 5. 11. |
| Materials                | 40 × (18.00 + 2.50 + 9.00 + 0.330 × 120.00) = **2 764.00** | 40 × 0.330 × 130.00 = **1 716.00** (no bottle, label or pump)  |
| Outbound                 | 95.00                                                      | 95.00                                                          |
| Return                   | 0.00 (not yet back)                                        | **80.00** (the October crate, at its receipt)                  |
| Commission               | 900.00                                                     | 900.00                                                         |
| Margin before commission | **1 641.00**                                               | **2 609.00**                                                   |
| Margin after commission  | **741.00**                                                 | **1 709.00**                                                   |

Further cases from the same test:

- **The correction:** November recomputed after the 128.00 correction gives materials
  1 689.60 and margin before 2 635.40. Computed with `priceAsOf` 15. 11. it stays 2 609.00.
- **Price change vs source change:** with the same `priceAsOf` 15. 11., a return scan of an older
  crate on 10. 11. that arrives later raises November's return transport to 160.00. `priceAsOf`
  keeps the price versions, not the sources.
- **Late invoice of an approved month (P1):** S1's October was approved without hotel H2. An
  October invoice for H2 arrives later; the closing makes it due in November. Until November is
  approved, H2's October is NEÚPLNÉ (`NOT_YET_APPROVED`, due 2026-11), with no early zero. After
  the approval, the item (statement period 2026-11) counts in H2's **October**, once, and not in
  November.
- **Correction and re-attribution:** a correction due in December leaves November NEÚPLNÉ with
  only the approved 900.00 counted; a re-attribution of H to the Firemní hotel reverses S1's
  October item in November, and after its approval October nets to 0.00, complete.
- **Washed pump and replacement:** a refill reporting a PUMP is refused
  (`REFILL_CARRIES_PACKAGING`); a replacement pump issued from stock leaves November at 1 716.00
  materials and NEÚPLNÉ (`REPLACEMENT_RULE_OPEN`), never priced.
- **December is incomplete.** Two replacement bottles use a new label variant without a price,
  and the commission is not approved. The margin is not shown, the reasons are listed, and the
  known costs so far are 313.48.
- **Firemní hotel (zero commission fixture):** a second fictional hotel with `recipient: null`,
  revenue 3 000.00, one crate of 40 new bottles in October: materials 2 764.00, outbound 95.00,
  commission **0.00 explicitly** (`NONE_COMPANY_HOTEL`), complete, margin before = after =
  **141.00**. The same line pending in the closing is NEÚPLNÉ; flagged (`TERMS_MISSING`) it is
  BLOCKED; the closing's `BEFORE_COMMISSION_START` gives 0.00 (Q14); nobody's (`UNASSIGNED`) or
  without any closing answer it is NEÚPLNÉ. Without the pump price it is NEÚPLNÉ despite no
  commission.
- **Repack:** a bottle filled on 10. 11. in crate CC-7 (cancelled) and repacked into CC-8,
  dispatched to the Firemní hotel on 12. 11., costs that hotel 72.40 once, under the four
  movement keys of 10. 11.; Hotel Smyšlený's November is unchanged. Reporting the same movements
  under another crate too is refused (`DUPLICATE_COST_KEY`); a circulation of the undispatched
  CC-7 is refused (`CIRCULATION_NOT_DISPATCHED`).
- **Company contrast:** with fictional rent 15 000.00 and accountant 3 000.00, November gives a
  hotel contribution of 1 709.00 and a company result of −16 291.00. These are two different
  figures.

- **Unassigned return:** in November a box without a QR (receipt hotel hint: Hotel Smyšlený) and
  a scanned crate without a provable hotel are two unassigned costs of 80.00 each (160.00).
  Hotel Smyšlený keeps its 80.00 and its contribution 1 709.00. The company result with a
  fictional 18 000.00 overhead is 1 709.00 − 160.00 − 18 000.00 = −16 451.00.

### 7b. Separate example: reading over several calls (fictional; `071-margin-batches.test.mjs`)

450 fictional hotels, one crate of 40 bottles each. The fake core takes 1 s per call and pages 25
whole hotels.

| Case                                                                                                                                                    | Calls                                                               | Result                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| normal                                                                                                                                                  | 18 pages (≤ 200 hotels a call)                                      | 450 COMPLETE, each with its `readAt` (1 s … 18 s); **no sum** (`NOT_IN_V1`)                                                 |
| deadline 12 s                                                                                                                                           | 12 pages, no 13th try                                               | 300 COMPLETE, 150 PARTIAL (`DEADLINE`)                                                                                      |
| **hard deadline 20 s, page 9 slow**                                                                                                                     | try 9 gets min(10 s, 12 s left) = 10 s, the retry only the last 2 s | elapsed exactly 20 s; hotels 201–450 PARTIAL (`DEADLINE`)                                                                   |
| a page times out twice within 60 s                                                                                                                      | the other calls still run                                           | 200 PARTIAL (`SOURCE_UNAVAILABLE`)                                                                                          |
| hotel 007 sends 39 of 40 bottles                                                                                                                        | normal                                                              | 007 UNRECONCILED (counts, crate count, fingerprint)                                                                         |
| **a value changes, keys and counts stay** (8 cases: quantity, unit, item, consumption day, circulation kind, dispatch day, dispatch hotel, crate state) | normal                                                              | 007 UNRECONCILED (`FINGERPRINT_MISMATCH`), 449 COMPLETE; a keys-and-counts fingerprint would not have seen it               |
| **late commit** of one transaction for hotels 007 (call 1) and 030 (call 2), after call 1                                                               | normal                                                              | 007 whole before it (40 bottles, `readAt` 1 s), 030 whole after it (80, `readAt` 2 s); a sum would mix two moments, so none |
| **one hotel with 1 001 circulations** (or sent anyway, whole or truncated)                                                                              | normal, no extra try                                                | 007 PARTIAL (`TOO_LARGE`, 1 001), no money; 449 COMPLETE                                                                    |
| a cursor that does not advance                                                                                                                          | 2 calls                                                             | PARTIAL (`NO_PROGRESS`), no endless retry                                                                                   |
| **unassigned returns** (a CONTAINER without hotel, a crate without a provable hotel)                                                                    | 1 own call after the hotels                                         | own source COMPLETE with 2 rows; a hotel page carrying one → `FOREIGN_RETURN`; out of budget → PARTIAL (`DEADLINE`)         |
| **why not a watermark / seq cursor** (fake DB, one late transaction)                                                                                    | page 1, the late commit, page 2                                     | watermark: r4 without r2 (half a transaction); seq: r2, r4 lost; snapshot visibility (Variant S): exactly page 1's state    |

## 8. Questions for the owner (not decided)

1. Margin per hotel or per payer? The invoice is per payer, the overview per hotel (revenue
   lines are per hotel).
2. The month of material costs: the dispatch month (proposal), the fill month or the delivery
   month?
3. A replacement really issued from stock on a refill (a broken pump replaced): it is a separate
   core event (none exists on `main`). Priced as actual consumption once the event exists and the
   owner confirms it, or never? Until then NEÚPLNÉ, never priced; the washed pump is never priced.
4. Is a liquid lost in production (not in a dispatched bottle) a cost of no hotel (proposal) or
   shared?
5. A crate that never comes back: no return cost (proposal). Should a bottle loss carry a cost
   (depreciation, write-off)? This is outside v1.
6. Washing, labour and the washed-pump pool: outside v1 (proposal), or a standard cost per refill?
7. Commission in the overview: approved statements only (proposal), or the preview marked as an
   estimate?
8. Computed on read (proposal) or a frozen monthly snapshot with a fingerprint like the
   commission statement?
9. Where the overview lives: Finance → Přehledy (proposal), or Obchod?
10. **Recommended DEV default, to confirm:** a return without a proven cycle or hotel is an
    unassigned cost shown to the admin, never assigned automatically (§3.5) — not to the
    receipt's hotel.
11. **Recommended DEV default, to confirm:** a repacked bottle is costed once, at the hotel of the
    actual dispatch (§3.3), also when that hotel differs from its original order.
12. The limits of §3.6 (200 hotels, 1 000 rows, 10 s per try within a hard 60 s budget, one
    retry): proposal values, to be measured on real DEV volume before LIVE — never derived from
    the number of customers (no year's or production volume is estimated from it).
13. v1 with Variant H (per-hotel moments, no sum over hotels; recommended, Codex 2026-11-20 concurs) — or Variant S at once (a core
    migration adding `created_xid` to the source tables)?

14. **Recommended DEV default, to confirm:** a line the closing leaves `UNRESOLVED
BEFORE_COMMISSION_START` (no revision in force before the first paid month) is an explicit
    0.00 „před začátkem provize“; a `FLAG BEFORE_COMMISSION_START` (attribution in force, k < 1)
    blocks like any closing flag.

## 8a. Proposed final decisions for the owner (DEV v1, to confirm)

Recommended together (Codex review 2026-11-29 concurs); each is a default for the first TEST
version on DEV, never LIVE:

1. **Hotel × month**, no sum over hotels and no company view (Variant H, Q13).
2. **Materials by the actual dispatch:** costed to the hotel and the month of the crate's
   dispatch (Q2, Q11), each consumption priced on **its own day**.
3. **Return transport on the day of the crate's scan**; returns without a proven cycle or hotel
   are an explicit unassigned source for the admin, never assigned automatically (Q10).
4. **Commission from the authoritative closing per line**, approved items only (Q7); an open line
   makes the month NEÚPLNÉ (§3.4); before the start 0.00 (Q14).
5. **CZK without VAT only**; overheads (rent, accountant, wages, washing, labour) never in a
   hotel (Q6); computed on read, no frozen snapshot (Q8); TEST invoices only; **no payout**.
6. **Refill = the fill only**; a replacement from stock stays NEÚPLNÉ until its rule (Q3).
7. Limits of §3.6 as proposals, measured on DEV (Q12).

After the approval of ADR 0049 §2 and these defaults (above all Q3, Q8, Q10–Q14): **one small
read-only core contract** first (§3.1, tests on real rows), nothing else in parallel.

## 9. Not in this batch

- Any Finance or core code, migration or permission (only after approval of ADR 0049 §2).
- Procurement valuation, FIFO or averages.
- Depreciation, overhead allocation, the company result.
- LIVE revenue.
- VAT logic, accounting integration, payments.

## 10. Acceptance of the first DEV version [PROPOSAL]

### 10.1 Transport only at the crate's scan — the rule against today's `main`

| Rule (owner 2026-11-19)                            | Today on `main` (09e82e7)                                                                                                                                                                                                | Fit                | What v1 needs                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------ |
| Outbound per crate **at dispatch**                 | the hand-over confirms the whole shipment; every crate cycle `DISPATCHED` (doc 029); 1 crate = 1 parcel                                                                                                                  | yes                | the contract reports the cycle and the hand-over day                           |
| Return rate only at the **scan of that crate**     | `return_receipt_lines` kind `CRATE` with `scanned_at`; the DB allows it only for a delivered cycle held by its live allocation; `returned_cycle_id` unique; a line is never deleted, it changes only by its one emptying | yes                | day = `scanned_at` (not the receipt's opening or closing)                      |
| …of **that** returned crate                        | the hotel follows from the cycle → allocation → order; the receipt's own `hotel_id` is optional and picked by hand                                                                                                       | yes, via the cycle | `hotelId` from the dispatch, the receipt's hotel only as a hint (§3.5)         |
| A box without a crate QR                           | kind `CONTAINER`, no cycle (DB CHECK)                                                                                                                                                                                    | no hotel           | unassigned cost `NO_CYCLE` (§3.5)                                              |
| A crate whose delivery the carrier never confirmed | it cannot be scanned as `CRATE` (the DB requires a delivered parcel)                                                                                                                                                     | gap                | stays a CONTAINER or waits; shown as unassigned, never guessed — note for R1.1 |
| An unreturned crate                                | no line                                                                                                                                                                                                                  | yes                | no return cost (Q5)                                                            |

### 10.2 Acceptance criteria

Each criterion is met by a test on real rows (core contract, Finance) and by the overview UI;
today the prototype shows the expected result.

| #   | Criterion                                                                                                                                                                                                                                            | Prototype case today                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| A1  | New bottle = body + label + pump + liquid as consumed; refill = fill only; body / label / pump on a refill refused; a replacement from stock NEÚPLNÉ, never priced                                                                                   | circulation 1 / 2; `REFILL_CARRIES_PACKAGING`; replacement  |
| A2  | Standard price in force on the day; a correction is a new version; `priceAsOf` keeps the price versions, not the sources                                                                                                                             | validity; price change vs source change                     |
| A3  | Only CZK without VAT; another currency refused                                                                                                                                                                                                       | only CZK without VAT                                        |
| A4  | Outbound at the hand-over; return at the crate's scan, in the scan month                                                                                                                                                                             | circulation 2 (RL-1 on 3. 11.)                              |
| A5  | A missing price or rate: NEÚPLNÉ, reasons, „známé náklady zatím“, no margin, never 0                                                                                                                                                                 | December; Firemní hotel without the pump price              |
| A6  | Commission per invoice line from the authoritative closing: a late line, a correction or a re-attribution after an approved month is NEÚPLNÉ until approved, then counted once in its billed month; bez provize only from an explicit closing answer | late invoice; correction and re-attribution; closing states |
| A7  | A repacked bottle costed once, at the actual dispatch's hotel                                                                                                                                                                                        | repack                                                      |
| A8  | One unique key per amount over the whole input; duplicates refused                                                                                                                                                                                   | unique key                                                  |
| A9  | A return without a proven cycle or hotel: unassigned cost for the admin, never auto-assigned                                                                                                                                                         | unassigned return                                           |
| A10 | Whole hotels per call; value fingerprint; hard budget before every try; one oversized hotel `TOO_LARGE`; no endless retry; unassigned returns their own source; PARTIAL / UNRECONCILED never computed; no sum over hotels in v1                      | `071-margin-batches.test.mjs`                               |
| A11 | Hotel contribution ≠ company result; unassigned costs only in the company view                                                                                                                                                                       | company contrast; unassigned return                         |
| A12 | ADMIN only (`finance:margin_read`, `finance:margin_prices_manage`); SALES and a hotel get 403; no session 401                                                                                                                                        | — (needs the code; after #204 on DEV)                       |
| A13 | Phone 390 px and desktop without sideways scrolling; TEST data only on DEV                                                                                                                                                                           | — (UI)                                                      |
