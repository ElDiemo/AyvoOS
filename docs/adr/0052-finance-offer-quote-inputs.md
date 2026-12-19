# ADR 0052: Inputs of the standalone offer calculation (Finance → Kalkulace nabídky)

- **Status:** Proposed — for independent review and the owner's approval. The first PR (the page and the server pass on existing data) does not depend on it.
- **Date:** 2026-12-19
- **Deciders:** the owner (AYVO); proposed by Claude Code; independent review.
- **Relates to:** ADR 0039 (Finance boundary), ADR 0050 (cost rates), ADR 0051 (transport routes), doc 025 §10 (W1 weights).

## Context

The owner asked for a standalone internal offer calculation in Finance (2026-12-19), with no prospect, hotel, contract or invoice. It recommends a monthly price per room and for the whole hotel:

- revenue = C / (1 − commission − target margin);
- C is the complete monthly direct cost, including transport, before commission.

C is built from the service norm, the recipes, Finance's cost rates and a per-visit transport plan:

- whole crates or pallets per visit;
- full weight out, empty crates back.

The first PR computes what existing data allows. These inputs do not exist yet:

| Input                                                          | Today                                                  | Gap                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Service norm (units per room and month per SKU, per programme) | none                                                   | no table, no versions                                                                   |
| Target contribution margin for offers                          | none                                                   | no documented setting                                                                   |
| Commission rate for offers                                     | per salesperson in the core (`sales_commission_terms`) | none for an offer without a salesperson                                                 |
| Exchange rate CZK ↔ EUR/SEK                                    | none                                                   | no dated rate in Finance                                                                |
| Recipe composition (components per bottle) and crate capacity  | core catalogue only                                    | not in the Finance contract (`catalog/cost-subjects` gives names and nominal fill only) |
| Empty crate weight (W1 tare)                                   | core W1 references                                     | the contract gives only the full package gross (`catalog/shipping-references`)          |
| One written price for the whole trip                           | not representable (one direction per rate)             | see the earlier variants A/B of "same rate for both directions"                         |
| First equipment, own branding, installation                    | none                                                   | no one-off price                                                                        |

## Decision (proposed)

1. **Service norms in Finance.** Add `finance.service_norm_versions`, append-only and versioned like ADR 0050:
   - each version holds the programme code, product code and units per room and month (exact), effective from, revision, reason and author;
   - the products are named by the core's catalogue contract;
   - in the advanced breakdown, a documented yearly estimate replaces the norm for the same product.
2. **Offer settings as cost-rate kinds** (ADR 0050 table, no new table):
   - `OFFER_COMMISSION_PERCENT` and `OFFER_TARGET_MARGIN_PERCENT`, subject `AYVO`, values 0–100 with 2 decimals;
   - the sum of the two is refused at 100 % or more;
   - one-off prices as `ONE_OFF_PIECE` (first equipment, branding, installation), always shown apart and never in C.
3. **Exchange rates.** Add `finance.fx_rate_versions`, append-only:
   - fields: currency, CZK per unit, the day it applies to, its source as typed (e.g. the ČNB fixing of that day), reason and author;
   - no provider integration and never 1:1;
   - the customer price and the margin breakdown are in one currency, and the cost sources stay in CZK.
4. **Core → Finance contract, additive.** Extend `catalog/shipping-references` (or add `catalog/offer-references`) with, per product:
   - the active recipe version;
   - components per bottle;
   - the crate type's capacity;
   - the empty package weight (W1 tare).

   Null means not measured, never estimated. The core still checks `finance:cost_rates_read`.

5. **Whole-trip price.** Decided together with the pending "same rate for both directions" variants (A: a rate direction BOTH; B: a linked pair):
   - the offer counts such a price once per visit and puts the return at 0, as already implemented in `priceTransportPlan`;
   - manual rates, TEST rates and special or first deliveries stay apart.
6. **Rounding.** The price per room is rounded once, then multiplied by the rooms. The first PR uses half up to 2 decimals; the owner confirms or names another rule (e.g. up to whole units).

## Not in scope

- No change to invoices, accounting, Výsledek AYVO or the transport history: an empty-weight estimate is a planning input only.
- No client sharing and no stored offers.
- PROD is not changed.
- The basic calculation moves out of the Akvizice detail only after this page has been verified; `POST /finance/acquisition/preview` keeps working.

## Open questions for the owner

1. Norms in Finance (as proposed) or in the core catalogue?
2. Offer commission: one company rate, or the salesperson's terms when one is chosen?
3. Which per-unit processing steps the norm includes. The first PR counts FILLING and WASHING per delivered unit; LABELLING is counted only in the first equipment.
4. The rounding rule (6.).
5. The meaning of the Stockholm consumption figures 19 000 / 16 000 / 6 000 units: per year, per product, or for all three hotels together? This must be clarified before they become an advanced estimate. They are not used in any fixture.
