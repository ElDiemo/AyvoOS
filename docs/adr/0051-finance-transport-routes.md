# ADR 0051: Finance chooses the transport rate of a movement (default routes and hotel exceptions)

- **Status:** Proposed. The owner asked for it (2026-12-13) after #249 on DEV: per direction a hotel exception first, else the default of site + zone; a missing or ambiguous rate visibly unpriced; routes versioned; a hotel's later change never reprices a past month. The table design is subject to the owner's PR review. Not on DEV or PROD.
- **Date:** 2026-12-13
- **Deciders:** the owner (AYVO); proposed and implemented by Claude Code; independent review by Codex.
- **Supersedes / Superseded by:** — Extends ADR 0050 §5 (transport rates of #247: "route profiles with a hotel exception").

## Context: what the core records (checked in the schema, 2026-12-13)

| Needed                     | Outbound (shipment)                                                                                                                                        | Return                                                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Hotel id                   | `orders.hotel_id` (shipment → order)                                                                                                                       | crate line → `order_crate_allocations` → order. `return_receipts.hotel_id` is optional and only informative |
| Serving site               | `shipments.site_id` (= the order's site)                                                                                                                   | `return_receipts.site_id` (where it came back)                                                              |
| Delivery zone of that time | `orders.country_code`, `orders.postal_code`: the order's address snapshot. The hotel's later address never changes it                                      | the delivered order's snapshot (the same as outbound)                                                       |
| Direction                  | a shipment is outbound                                                                                                                                     | a return receipt line is a return                                                                           |
| Quantity                   | `shipment_parcels`: one crate = one parcel                                                                                                                 | `return_receipt_lines` of kind CRATE completing an allocation: one line per crate                           |
| Moment                     | the order's first `HANDED_TO_CARRIER` event. `order_events` has no `recorded_at`: its `uuidv7()` id carries the insertion moment, which is used for `asOf` | `scanned_at` (the scan's recording moment)                                                                  |

What returns do **not** give:

- A box without a QR (`CONTAINER`, R1 history) and a crate without an allocation have no order. So they have no zone of their time.
  - They are counted apart and never priced.
- Bottles scanned one by one (`BOTTLES` line) are no transport unit. They are not counted.
- The core does not know whether a return went by carrier: a scanned crate is taken as one returned crate, as agreed for the result (proposal 2026-12-12, scenario 1).
- No weight of returned content (W1 is the full packed crate).

## Decision

1. **The core gives movements, never prices.** The existing contract `POST /api/internal/v1/finance/operations/quantities` gets an optional `transport` section: movements of the month with day, reference (shipment or receipt), hotel, site, zone snapshot and crates, plus the unattributed returns.
   - It is read only, under the same `finance:cost_rates_read` and the same `asOf` cutoff.
   - It adds no core table.
   - A Finance reading an older core without the section shows transport as `NOT_AVAILABLE`, never as zero.
2. **Finance owns the routes**, in `finance.transport_routes` and `finance.transport_route_versions`. Both are append-only (DB triggers).
   - A route is a key per direction:
     - `ZONE`: site + country + optional postal range of equal-length digits. Unique per key.
     - `HOTEL`: the core's hotel id, without a FK across units; the code is kept for display. Unique per hotel and direction.
   - A version names the rate (`transport_rates`) from a day.
   - On write, the rate must have the same direction. A zone route also needs the same site and country, and a rate with a postal range covers the route's range.
3. **The choice for one movement, per direction:**
   - It uses the versions in force on the movement's day as recorded by `asOf` (the `effectiveAt` rule of every Finance rate).
   - The hotel's exception goes first.
     - Its rate must serve the movement's site, country and postal code, otherwise `RATE_ELSEWHERE`. This happens, for example, when the hotel is later served from another site or moved within the country.
     - It never falls back silently to the zone default.
   - Else the zone routes of the movement's site and country:
     - a postal range beats the whole country;
     - several matches at that level are `AMBIGUOUS`;
     - none is `NO_ROUTE`.
   - The rate version of the day is then priced by the shared `quoteTransport`.
   - A missing version is `MISSING_RATE`; the quote's own `MISSING_WEIGHT` and `NO_BAND` stay as they are.
4. **What is counted (Codex review of #250).**
   - **TEST rates:** a movement priced only by a TEST rate is `TEST_RATE`.
     - Its price is an `estimate` in the breakdown, never in a line, a total or the completeness.
     - In the regular economics the movement is unpriced.
   - **Returns:** a scanned crate is not proof of a paid transport; the hotel may have brought it.
     - A RETURN movement is `UNCONFIRMED_RETURN`, priced only as an explicit `estimate`.
     - The RETURN line keeps the crate count and stays `NOT_AVAILABLE` until a transport is documented or confirmed (a later step). It is 0.00 only when nothing came back.
   - **Postal code of an exception:** the rate of a hotel exception must also cover the order's postal code (the rate's own range, the zone rule). Otherwise it is `RATE_ELSEWHERE`, for example when the hotel moved within one country and site.
   - **Výsledek AYVO:** one OUTBOUND line.
     - Its amount is shown only when every movement has a counted amount. Otherwise it is `MISSING_RATE` and the result stays incomplete; a partial 0 is never shown.
     - The RETURN line is as above.
     - Returns without an order are a separate unpriced line.
     - Every movement's choice and estimate are listed (`transport` details).
5. **History is never repriced.** A movement keeps its order's zone and its day. A later exception, route version or rate version applies only from its own day and is invisible to an earlier `asOf`.

## Not in this cut

- Pallet tariffs in the result: W1 weights are not read here, so a pallet route stays `MISSING_WEIGHT`.
- A UI to edit routes. The API exists; the screen is the next step.
- Akvizice variants.
- Hotel → Ekonomika.
- Confirmed carrier invoices.
- No change to orders, shipments, carriers (PPL), returns or the hotel model.

## Gap: no way back to the default (proposal, 2026-12-14)

A hotel exception can only be pointed at another rate by a new version. There is no versioned "exception ended", so the hotel cannot return to the zone default from a day.

**Proposal** (separate decision, needs a Finance migration):

- a route version may carry no rate (`rate_id` NULL, a reason required), meaning "from this day no exception";
- the choice skips it and takes the zone default;
- the history stays: nothing is deleted or updated;
- the settings screen offers "Ukončit výjimku od …".

## Consequences

- Two Finance tables, two counters, two operation kinds and one Finance migration. No core migration.
- Every unpriced movement says why. A month's transport is complete only when every movement is priced.
