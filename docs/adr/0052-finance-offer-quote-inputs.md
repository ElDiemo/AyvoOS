# ADR 0052: Inputs of the standalone offer calculation (Finance → Kalkulace nabídky)

- **Status:** Proposed. It is for independent review and the owner's approval before any schema or contract change. The draft #256 (the page and the server pass on existing data) does not depend on it.
- **Date:** 2026-12-19, revised after the review of #256 on the same day.
- **Deciders:** the owner (AYVO); proposed by Claude Code; independent review.
- **Relates to:** ADR 0039 (Finance boundary), ADR 0050 (cost rates), ADR 0051 (transport routes), doc 025 §10 (W1 weights).

## Context

The owner asked for a standalone internal offer calculation in Finance (2026-12-19). It has no prospect, hotel, contract or invoice. It recommends the **minimum** monthly price per room and for the whole hotel:

- required revenue = C / (1 − commission − target margin);
- C is the complete monthly direct cost, including transport, before commission;
- the price per room is rounded **up** to 2 decimals;
- the hotel's month, its CZK value, the commission and the margin reached all come from that final price.

The draft computes the whole chain in pure code (`computeOffer`, unit tested on an isolated fixture):

1. **Consumption per product.** A documented norm, or a documented yearly estimate ÷ 12.
2. **Shipped units.** The month's crates are ceil(consumption / capacity), never partly filled. Shipped units = crates × capacity, which is a different quantity from consumption. Both are shown for the same month.
3. **Costs.**
   - Fill, filling and components are priced on the **shipped** (filled) units.
   - Washing is priced on the **planned returns**.
   - The label counts only when it is applied (first equipment or renewal).
   - Equipment and installation are one-off costs, shown apart and never in C.
4. **Transport.**
   - Each visit is one shipment, quoted on its own; a per-shipment fee counts once per visit.
   - Each pallet is weighed from its own crates: full W1 gross out, documented empty weight back. Never an average, and never a pallet tariff applied to the month's summed weight.
   - One price for the whole trip, agreed in writing, counts once.
   - TEST rates are never counted.
5. **Commission and margin.** They come from the AYVO price profile, or from a chosen salesperson's documented terms.

With today's data the server pass can only list the inputs below as missing. No price is shown, and a request can never supply them.

## Ownership (decision proposed)

**Finance** owns the commercial norms and the pricing rules:

- service norms;
- the AYVO price profile;
- exchange rates;
- the return profile.

**The core** is the source of the recipes and the physical parameters:

- composition;
- crate capacity;
- W1 weights of full and empty packages.

Finance reads the core's parameters only through the internal contract (ADR 0039).

| Input                                                                  | Owner                           | Today               | Proposed                                                                                                                                                                              |
| ---------------------------------------------------------------------- | ------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service norm: units per room and month per SKU and programme           | Finance                         | none                | `finance.service_norm_versions` (append-only, versions as ADR 0050): programme, product, units per room and month, effective from, reason, author                                     |
| Documented yearly volume replacing the norm for one product            | the offer (request)             | in the draft        | it replaces only the same product's norm and names its source; no invented number ever stands in for a norm                                                                           |
| AYVO price profile: planned commission %, target contribution margin % | Finance                         | none                | cost-rate kinds `OFFER_COMMISSION_PERCENT` and `OFFER_TARGET_MARGIN_PERCENT`, subject `AYVO`, 0–100 with 2 decimals, the sum refused at ≥ 100 %; a standalone offer uses this profile |
| A salesperson's commission                                             | core (`sales_commission_terms`) | exists              | used only when a salesperson is chosen, from their documented terms in force; nothing hard-coded                                                                                      |
| Exchange rate CZK ↔ EUR/SEK                                            | Finance                         | none                | `finance.fx_rate_versions`: currency, CZK per unit > 0, the day it applies to, its source as typed (e.g. the ČNB fixing of that day), reason; no provider integration, never 1:1      |
| Return profile: share or units returned per product and month          | Finance                         | none                | a versioned planning profile (to be detailed); washing = returned units × WASHING rate, never one wash per delivery                                                                   |
| Recipe composition and crate capacity                                  | core                            | not in the contract | additive contract `catalog/offer-references`: per product the active recipe version, components per bottle, crate type capacity                                                       |
| W1 full and empty package weight                                       | core                            | full gross only     | `catalog/offer-references` also returns the empty package (tare) per crate type; null = not measured, never estimated                                                                 |
| Label, first equipment, branding, installation                         | Finance                         | none                | `ONE_OFF_PIECE` rates: the label only when applied, the rest one-off and shown apart, never in C                                                                                      |
| One price for the whole trip                                           | Finance (routes and rates)      | not representable   | decided with the pending "same rate for both directions" variants (A: direction BOTH; B: a linked pair)                                                                               |

## Rules kept

- The calculation is read only. Nothing is stored, nothing goes to a client and nothing is ordered from a carrier.
- No change to invoices, accounting, Výsledek AYVO or the transport history. Planned crate weights are an offer-only input to `quoteTransport`, and the other callers never pass them.
- Settings are never accepted from a request. Only Finance's own versioned settings feed the price, and a production request cannot substitute them.
- The integration test of the recommended price uses isolated, configured fixtures, with no final prices for a customer.
- Akvizice's `POST /finance/acquisition/preview` keeps working. The basic calculation moves out of the prospect detail only after this page has been verified.
- No PROD change.

## Open questions for the owner

1. The return profile: a share per product, or units per hotel type? And who approves it?
2. Does an AYVO price profile need several variants, such as per programme or per country?
3. **Stockholm 459 / 414 / 342 rooms.** The figures 19 000 / 16 000 / 6 000 are yearly, per hotel. Lola confirms the unit, the volume and the split by SKU. Until then they are not used in the calculation or in any fixture.
