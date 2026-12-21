# ADR 0052: Inputs of the standalone offer calculation (Finance → Kalkulace nabídky)

- **Status:** Proposed, **revision 2 (2026-12-19) for the owner's decision**. It is for independent review and the owner's approval before any schema or contract change. The draft #256 (the page and the server pass on existing data) does not depend on it.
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

## Revision 2 (2026-12-19): Finance → Nastavení ekonomiky (for the owner's decision)

The owner asked that every commercial and economic input be managed in the administration, without code changes or a deployment (brief of 2026-12-19). The methodology is in doc 072. Nothing below is implemented until approved; the P0 calculation takes the missing values only as simulation estimates.

### R2.1 One hub, no duplicate configuration

**Finance → Nastavení ekonomiky** is a single overview of every input that affects an offer:

- **Values Finance owns are managed there:** norms, the price profile, FX, the return profile, per-unit operating rates, equipment, working capital.
- **Values other modules own are only shown** there, with their current value, source and a direct link: catalogue recipes and crate capacity, W1 weights, transport routes and rates, overhead items in Nákladové sazby. They are never copied.

### R2.2 One source per value: one change reprices everything that uses it

- **Recipe price.** A cosmetics price belongs to the **recipe**, e.g. CAHM #10423 at 19.6901 EUR per 5 l. A programme position references the recipe. Soap and shower gel both reference #10423, so one price change reprices both. There are no duplicate rates; the P0 contract already enforces one price per recipe.
- **Supplier offers.** A new offer from CAHM, Geis, the bottle maker or the holder maker is one new version of the value it changes. Every calculation that uses the value picks it up from its validity date.

### R2.3 A setting value

**Proposed:** `finance.economic_setting_versions`, append-only like ADR 0050.

Each version has:

- a key and the scope it applies to;
- value, unit and currency;
- valid from;
- revision and recorded time;
- author;
- source;
- status (CONFIRMED, ESTIMATED, MEASURED);
- a note.

The allowed range is validated per key, in a catalogue defined in code. A correction is a new version. The answer as of a given time (`asOf`) is reproducible.

### R2.4 Scopes and their priority

One value is resolved in this order. The first match wins and the result shows where the value came from.

1. Simulation override, for one calculation only, never stored.
2. Customer.
3. Programme × market.
4. Programme.
5. Market (country).
6. Site.
7. Global default.

Only one exception per (key, scope) is valid on a given day; the database enforces it.

### R2.5 Methodology version and frozen offers

Saving an offer stores an immutable snapshot of:

- every resolved input, with its version, scope and source;
- the methodology version;
- the result.

A later change of a setting never changes a saved offer. A new **revision** of the offer recomputes it with the current values and can be compared with the previous revision, line by line.

### R2.6 Working capital (P1)

These keys are part of the same registry:

- supplier and customer payment terms;
- required stock;
- financing of the initial investment;
- operating reserve.

The cash flow then shows the maximum cash need before the first payments. Until then, payback is labelled partial.

### Decision asked from the owner

1. Approve R2.1–R2.5: one settings table, versioned, with scopes in that priority and frozen snapshots on save.
2. Confirm that the price belongs to the recipe and the norm to the programme position.
3. Confirm the scope order in R2.4, in particular customer over programme × market.
4. Then the next PRs follow:
   - **P0b:** the settings registry and the Nastavení ekonomiky page; the calculation reads from it instead of the simulation;
   - **P0c:** the core → Finance contract for crate capacity, BOM and W1 empty weight;
   - **P1:** snapshots and revisions, working capital, labour capacity.

## Revision 3 (2026-12-21): P0b implemented — Finance → Nastavení → Ekonomika

The owner approved the next step on 2026-12-21: "ano ať si to bere z nastavení … dáme přesně kolik stojí co cca a pak se to bere odsud". This revision records the scope actually implemented (draft PR, DEV only after approval). Scopes other than global, frozen offer snapshots and working capital stay out (R2.4–R2.6 not implemented).

### Implemented

- **Two append-only Finance tables** (one additive Finance migration, `20261221100000_economic_settings`; no core change, no new permission):
  - `finance.economic_setting_versions`: key (a code catalogue, `ECONOMIC_SETTINGS`), value or a link (see below), unit, currency, state (CONFIRMED, ESTIMATED, MEASURED), effective from, source, optional note, revision, recorded at / by. UPDATE, DELETE and TRUNCATE are refused by trigger.
  - `finance.offer_program_versions`: a programme (code, label, recipes, positions with norms in ml per guest night per scenario) as one versioned whole, checked by the same contract as the calculation's simulation programme.
- **The value of a day** is the version with the latest `effective_from` ≤ day, then the highest revision, among versions recorded by `asOf` (as ADR 0050). A version for an earlier day never overrides a later day's one; a later day waits for its day (shown as upcoming).
- **Concurrency and idempotency** as the cost rates: the newest revision of key × day the user saw is sent as expected (CONCURRENT_CHANGE otherwise); a request id replays its stored result.
- **Access:** read `finance:cost_rates_read`, write `finance:cost_rates_manage` — the existing ADMIN-only permissions of the cost rates the calculation already reads.
- **No second price for one thing:**
  - the central overhead stays in Nákladové sazby (shown with a link, never a setting);
  - transport stays in Dopravní sazby / trasy (or typed per offer);
  - a bottle, pump or label is either a value of its own or an explicit link to a catalogue component's COMPONENT_PIECE rate (never both, DB CHECK; never guessed);
  - a recipe has ONE fill price — its own or the link to its product's FILL_LITRE rate (not both); two positions filled from one recipe share it;
  - processing rates (PROCESSING_PIECE) stay unused, as before (their labour content is undocumented).
- **The calculation** (`POST offer-quote/preview`, additive `programCode`): a value typed in the request (simulation) wins for that preview only; else the setting in force; else missing (never 0). A setting's state is carried into the result (an ESTIMATED one keeps it "orientační"); a typed value is never "verified".
- **UI:** Finance → Nastavení → Ekonomika (values per group with unit, state, day, author, source, note, history and upcoming; programme editor) and, in Kalkulace nabídky, the selector of programmes in force (preselected when only one) and "z nastavení: …" hints in Pokročilé.

### Not in this step

- Scopes (customer, programme × market, country, site), frozen snapshots of saved offers, working capital, labour method B (time norms and FTE) and default hotel conditions as settings.
- The return profile, service norms per room, the core's recipe composition and W1 weights (R2 table above).
