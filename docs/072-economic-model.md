# 072 — The AYVO economic model (methodology v1)

- **Status:** implemented as P0 in Finance → Kalkulace nabídky (`POST /api/admin/finance/offer-quote/preview`, read only). Settings that would be stored need ADR 0052 rev. 2 to be approved first.
- **Date:** 2026-12-19.
- **Owner's brief:** "Sjednocení ekonomického modelu AYVO OS", 2026-12-19.
- **Code:** `apps/api/src/finance/offer-economics.ts` (the model), `offer-quote.ts` (crates per visit and transport by tariff), `offer-quote.controller.ts` (the origin of each input).
- **Methodology version:** every result carries `methodology` = `doc 072 v1 · …`. A change of a formula raises the version.

## 1. Business model

AYVO bills a fixed monthly price per available hotel room, without VAT. Actual consumption drives AYVO's costs and margin, not its revenue.

One model serves four uses:

- offers;
- production planning;
- hotel evaluation (plan vs. actual, P1);
- the company result (Výsledek AYVO, ADR 0050).

## 2. Sources of every input

Each value records its origin, status, unit and source:

- **Origin:**
  - `SYSTEM`: Finance data, such as overhead items, transport routes and rates;
  - `SIMULATION`: a temporary estimate for this calculation only. It is never stored and never changes a system rate;
  - `MISSING`.
- **Status:** `CONFIRMED`, `ESTIMATED`, `MEASURED` or `MISSING`.

Trust of the result:

| State                   | When                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| INCOMPLETE (neúplná)    | any input is missing; no economics and no price are shown                                                                       |
| INDICATIVE (orientační) | at least one simulation value or estimate is used. A simulation value never makes a result verified, whatever status it claims. |
| VERIFIED (ověřená)      | every input comes from verified system settings (after ADR 0052 rev. 2)                                                         |

A missing cost is never replaced by 0. An explicit 0 is allowed only as a stated input with its source.

## 3. Consumption

Three sources are never swapped automatically:

- **A. modelled:** from guest nights;
- **B. historical:** supplied by the customer. It is shown only until its unit, volume and split by SKU are confirmed;
- **C. measured:** from AYVO OS (P1/P2).

Formulas, per hotel:

```
guest nights / year      = rooms × operating days × occupancy × guests per occupied room
used litres / year (p)   = guest nights × norm_p(scenario) [ml] / 1000
exchanges / month (p)    = used litres / 12 / (bottle volume × (1 − residual))
filled litres / month    = exchanges × bottle volume
purchased litres / month = filled litres / (1 − fill loss)
```

- **Scenarios:** LOW, MID, PLAN and HIGH, from the programme's norms per product.
- **Stress scenario:** X exchanges per room and month, split by the PLAN norms. It applies instead of the norms.
- **Norms:** working assumptions, editable and versioned (ADR 0052). They are not measurements.

**Planned filling vs. shipped units.**

- The steady month prices the planned filling, which follows consumption.
- Whole crates decide only the transport and the hotel's stock. The over-stock of the last crate is carried over to the next period and never repeated every month.
- Example (unit test): 25 a month in crates of 24, starting from zero. Month 1 delivers 48 (stock 23), month 2 delivers 24 (stock 22). Over a year 312 units are delivered for 300 consumed.
- The initial stock is a one-off in the investment (first fill), never part of the monthly cost.

## 4. Costs

The cost structure keeps these groups apart:

| Group                 | Basis                                           | Example (Stockholm reference)                                                                                                                        |
| --------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Variable per exchange | exchanges                                       | labour 15 Kč (summary rate), washing technology 5 Kč (water, chemicals, energy, **no labour**), damage and losses 2 Kč                               |
| Cosmetics             | purchased litres × price of the recipe (via FX) | CAHM #10423 used by two positions (soap and shower gel) with ONE price                                                                               |
| Variable per room     | rooms                                           | other operations 10 Kč, inbound freight from the producer 12.50 Kč                                                                                   |
| Transport per hotel   | its own plan (deliveries and returns apart)     | route and tariff, or a documented estimate per direction, or one whole-trip price counted once                                                       |
| Fixed per hotel       | per hotel                                       | 5 000 Kč                                                                                                                                             |
| Equipment             | investment ÷ payback horizon                    | bottles, pumps and labels × sets in circulation; holders; crates in circulation (crates of one delivery × documented rounds); branding; installation |
| Central overhead      | **once for the company**                        | 50 000 Kč. It is never multiplied by the number of hotels.                                                                                           |
| Commercial reserve    | % of revenue                                    | shown apart from the central overhead and from costs actually incurred                                                                               |
| Commission            | % of the final revenue                          | —                                                                                                                                                    |

**Avoiding double counting:**

- **Labour.** Labour is counted either as the summary rate per exchange, or by activity from system processing rates whose content is stated. Never both.
- **Washing.** Washing technology excludes labour.
- **Central overhead.** It comes from one source with priority: the simulation replaces the overhead items of the system and is never added to them. If the 50 000 Kč already includes a reserve, the commercial reserve is 0 %.
- **Equipment.** Equipment is never bought again at each exchange. Damage is its own per-exchange rate.
- **First fill and first delivery.** They belong to the investment and cash flow, never to the steady month.
- **Inbound freight vs. outbound transport.** The two flows (from the producer, to the hotel) are kept apart.
- **Transport estimates.** A transport price from a route is a planning figure, because returns are assumed equal to the exchanges. It is always marked as an estimate.
- **Crate weights from the catalogue (owner 2026-12-29).** A pallet tariff needs the weight of each crate. The calculation takes it from the catalogue only through the recipe's explicit link to a catalogue product (`catalogProductCode`, the same link that prices its fill) and the core contract `catalog/shipping-references`:
  - **out:** W1's full shipping package of the active recipe (40 × finished bottle + tare, + extra packaging when not in the tare; ADR 0021);
  - **back:** the returned crate, derived as approved by the owner: tare + capacity × the empty bottle (body + pump + label of the active recipe from their W1 references; no liquid, no extra packaging);
  - used only when the catalogue's crate capacity is known and equals the capacity the calculation plans with (never rescaled); an older core that sends no capacity gives no weight for either direction, named as such;
  - asked only after the routes are selected, only when a direction in use (no estimate, no joint price) has a valid pallet tariff, once per offer; per-crate tariffs and estimates never depend on it;
  - the core unavailable: the directions that need kilograms are not priced and say why, everything else stands; 401/403 stay the user's answer; the core answers PRODUCT only for a product not in the catalogue, any other fault fails the call (no internals);
  - a priced pallet direction names per product the catalogue product and kg per crate (out: full crate; back: derived, without fill residue);
  - any unknown part stays unknown, never 0, and the breakdown names it (product, missing measurement); a recipe without a link takes no weight;
  - a per-crate tariff's price does not depend on the weight, and its breakdown claims no weight.

## 5. Price and margin

Two pricing modes:

- **A. TARGET:** the recommended price;
- **B. MANUAL:** the economics of a typed price.

Two methods, always labelled in the result:

```
ECONOMIC (default):  price = (direct + central) / (rooms × (1 − target margin − commission − reserve))
CONTRIBUTION:        price = direct / (rooms × (1 − target margin − commission − reserve))
break-even price     = (direct + central) / (rooms × (1 − commission − reserve))
```

- The price is converted to the offer currency by a dated rate, never 1:1.
- It is rounded **up** to the price step of the offer currency.
- A sum of rates of 100 % or more is refused.
- From the final rounded price the model derives:
  - revenue;
  - commission and reserve;
  - contribution after direct costs;
  - the result after the central overhead;
  - the economic margin;
  - the price per room per day (× 12 / 365);
  - yearly figures.

**Group of hotels:**

- Each hotel row has its own consumption, costs and logistics. Identical hotels are counted `count` times, never merged into one shipment.
- The group price comes from the total costs and the total billed rooms, never from an average of hotel prices.
- At the group price each hotel shows its contribution and its result after the central overhead allocated by rooms. A loss-making hotel is flagged.

**Payback.** One formula, defined in §7 ("One cash basis") and computed exactly so by the code: investment ÷ monthly operating cash, where the operating cash = result after overhead + equipment allocation + the owner's unpaid work. It is partial: working capital and the first delivery are not in it.

## 6. Stockholm reference scenario (regression)

The fixture is `apps/api/test/fixtures/offer-reference-stockholm.json` (anonymized hotels):

- 459, 414 and 342 rooms;
- Signature, SE, EUR, occupancy 72.2 %, 1.5 guests, 365 days, 36 ml PLAN;
- 24.50 CZK/EUR, commission 0 %;
- one delivery and one return a month;
- a tested price of 28.90 EUR. This is not an approved price list.

The historical 19 000, 16 000 and 6 000 units per year are shown only and never used.

**Control values** (API e2e and UI walk):

| Value                        | Result                                    |
| ---------------------------- | ----------------------------------------- |
| Guest nights / year          | 480 283.425                               |
| Used litres / year           | 17 290.203                                |
| Equivalent exchanges / month | 4 851.348                                 |
| Purchased litres / month     | 1 633.617                                 |
| Revenue                      | 35 113.50 EUR / month, 421 362 EUR / year |

**Without crate capacity, holders per room, branding, installation and transport, the result is INCOMPLETE.** The model does not invent those values.

The complete variant uses labelled test estimates:

- crate of 24 (a synthetic test variant only, not a real crate: the crates in use hold 40 bottles, ADR 0021);
- 2 crate rounds;
- 1 holder per room;
- branding and installation 0;
- transport 5 000 + 3 000 Kč per hotel and month (synthetic).

Results of the complete variant (checked against an independent calculation):

- direct costs 160 669.20, 146 226.14 and 123 046.41 Kč per hotel;
- total direct costs 429 941.75 Kč; with central overhead 479 941.75 Kč;
- result 380 339.00 Kč a month, margin 44.21 %;
- break-even price 16.13 EUR;
- recommended price at a 33 % economic margin and a 0.10 EUR step: 24.10 EUR;
- investment 1 679 105.01 Kč.

**Difference to the external model** (674 689 Kč of costs, a 21.6 % margin, ≈ 3.85 mil. Kč of investment). The difference comes from inputs the external model has and this variant does not:

- the real transport tariff instead of the synthetic 8 000 Kč per hotel;
- holders per room (1 here);
- branding and installation (0 here);
- possibly further items of the external model.

Every line in the result names its calculation, so the comparison can be made line by line once those inputs are documented.

### What is missing for a usable Stockholm offer (for Codex, 2026-12-20)

**Today the model computes the Stockholm group only with labelled test estimates.** It is not an offer: no value below is decided here, and nothing goes to the customer. Each missing input has its place in the existing model:

| Input                                                                 | Today in the reference                                          | Where it comes from in the model                                                                                                 |
| --------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Transport out and back per hotel (SE)                                 | missing (variant: synthetic 5 000 + 3 000 Kč)                   | Finance → transport routes and rates for SE (zone, site, postal code of each hotel); otherwise a labelled estimate per hotel row |
| Postal codes and serving site of the 3 hotels                         | null                                                            | the hotel row (`postalCode`, `siteCode`); needed to pick a route                                                                 |
| Crate capacity and crate rounds                                       | missing (test variant: 24 and 2; real crates hold 40, ADR 0021) | request estimates `crateCapacity`, `crateRoundsInCirculation`, until the crate type is linked                                    |
| Holders per room                                                      | missing (variant: 1, sensitivity 5)                             | estimate `holdersPerRoom`: an owner question                                                                                     |
| Branding and installation                                             | missing (variant: 0)                                            | estimates `brandingPerHotelCzk`, `installationPerRoomCzk`                                                                        |
| Product programme: recipes, consumption norms, price per litre        | from the request                                                | recipe prices in the request, or FILL_LITRE in Finance → cost rates via the linked catalogue product                             |
| Central overhead                                                      | 50 000 Kč estimate                                              | Finance → cost rates, overhead items (ADR 0050); a request estimate replaces them, never adds to them                            |
| Labour                                                                | 15 Kč per exchange (method A)                                   | method A rate, or method B time norms and hourly costs; owner vs. employee shares stay an owner decision                         |
| Washing, damage, other operations, inbound freight, hotel fixed costs | working assumptions of 19. 12. 2026                             | request estimates; no Finance setting exists yet (ADR 0052)                                                                      |
| Bottle and holder prices, sets in circulation, payback horizon        | estimates                                                       | request estimates; supplier documents once confirmed                                                                             |
| Exchange rate CZK/EUR                                                 | 24.50 (regression rate)                                         | a dated rate per offer; never 1:1                                                                                                |
| Target margin, price step, commission, reserve                        | 0 % commission and reserve; margin and step only in simulations | owner and sales decision per offer                                                                                               |
| Working capital (payment and stock days, reserve)                     | not in the reference                                            | estimates in `workingCapital`; without a programme it is unknown                                                                 |

**Until these inputs are documented, every Stockholm result stays INDICATIVE or INCOMPLETE.** The tested 28.90 EUR is not an approved price.

### Simulations, not approved prices (API e2e)

These are simulations for comparison only. Neither is an approved price, and the default values stay unchanged.

- **25 EUR per room and month, compared side by side:**
  - revenue 1 215 × 25 × 24.50 = 744 187.50 Kč;
  - result 264 245.75 Kč a month.
- **A 25 % economic margin** gives a recommended price of 21.50 EUR (0.10 EUR step).

### Sensitivity: holders per room, 1 vs. 5

Five holders per room instead of one is a sensitivity, not a claim about the real count:

- costs rise by 4 × 1 215 × 500 Kč ÷ 24 months = **101 250 Kč a month**, to 581 191.75 Kč;
- the investment rises by **2 430 000 Kč**, to 4 109 105.01 Kč.

The real count is an open question for the owner.

### What explains the difference to the external model

The external model has 674 689 Kč of costs a month. This variant has 479 941.75 Kč, a difference of 194 747.25 Kč. Only parts of that difference are documented:

- **Transport.** The synthetic 8 000 Kč per hotel and month is a placeholder, not a tariff.
- **Holders.** Each holder above one per room adds 25 312.50 Kč a month (see the sensitivity above).
- **Branding and installation.** Both are 0 in this variant.

The rest cannot be explained until the external model's line items are available. It is not attributed here.

## 7. Labour, working capital and stock (P1 without schema, methodology v1)

### Labour

Two methods are available. **Only one applies, never both for the same work.**

- **A. NORMATIVE (default):** a summary rate per exchange (e.g. 15 Kč).
- **B. CAPACITY:**
  - minutes per exchange, summed over the activities: receiving returns, sorting and inspection, washing operation, filling, assembly, labelling, packing, dispatch;
  - every step needs its time or a conscious 0 (a step not used); a missing step makes labour, and so the calculation, incomplete and lists the missing steps — no recommendation is derived from incomplete labour; each norm keeps its own source;
  - × the hourly cost of whoever does the work, weighted by shares that must add up to exactly 100 % (decimal arithmetic, e.g. 0.02 + 67.82 + 32.16);
  - in B the summary rate is not an input.

Who does the work under method B:

| Who       | Economic cost                             | Cash cost |
| --------- | ----------------------------------------- | --------- |
| Owner     | the cost of replacing them by an employee | 0         |
| Employees | their hourly cost                         | the same  |
| Externals | their hourly rate                         | the same  |

The price includes the owner's economic value by default; the owner's replacement wage stays in economics only and is never paid out.

### One cash basis

```
operating cash a month = economic result after overhead (after the commercial reserve)
                       + equipment allocation + owner's unpaid work
paid costs a month     = costs excl. commission − equipment allocation − owner's unpaid work
payback (months)       = investment ÷ operating cash a month,
                         rounded UP to 0.1 month
```

- **Investment:** the equipment (bottles, pumps, labels, holders, crates in circulation, branding, installation) plus the first fill, × the count of identical hotels.
- **Equipment allocation:** equipment ÷ the input "payback horizon" (`paybackMonths`, default estimate 24). This horizon is an input that spreads the equipment over months; it is not the computed payback.
- **The owner's unpaid work** (method B only) is the owner's replacement wage. It is inside the costs at its economic value and added back **once** to the operating cash. A paid employee at the same hourly cost gives the same economics, a lower operating cash by exactly that amount, and so a longer payback. Under method A there is no owner share, so 0 is added.
- **No made-up payback:**
  - with an operating cash of 0 or less, there is no payback (null) and no payback note;
  - while the calculation is incomplete (any input missing), there is also no payback, and no investment or operating cash is guessed.
- **Regression:** `finance-offer-quote.e2e.test.ts`, "payback at a fixed price" (owner vs. one paid employee, rounding, negative cash).

The equipment is only an investment (bottles, pumps, labels, holders, crates, branding, installation, first fill); its monthly allocation is economic, not paid. The cash flow and the payback use the same basis.

What the model reports:

- hours a month;
- FTE (hours ÷ hours per FTE);
- capacity utilisation (FTE ÷ available FTE);
- **a capacity warning (method B, information only):**
  - It appears when the exact hours needed by all hotels (× count) exceed the total available hours of all people (available FTE × hours per FTE). It names the hours needed, available and still to cover.
  - Unknown capacity is not 0, so it gives no warning. A capacity of 0 gives the whole need as missing, with no division.
  - It changes no price, trust, wage, margin or capacity, and never proposes how to cover the hours.
  - Method B values work at the hours used, not at a fixed monthly wage: paid idle time is not counted. Whether a fixed company-wide labour cost should replace the hours used is an open owner question.
- the labour budget: production employees, externals, owner (economic and cash), administration, management;
- labour cost per processed bottle.

Administration and management, including the managing director's pay, are company-wide lines shown apart from the central overhead and counted once. A profit share is never an operating cost. If they are entered here, they must not also be inside the central overhead.

### Working capital (partial)

```
receivables = revenue × customer payment days / 30
payables    = cosmetics purchases × supplier payment days / 30
stock       = cosmetics purchases × stock days / 30
cash before the customer's first payment (partial estimate)
            = investment + operating reserve
            + paid costs × customer days / 30
            − cosmetics × min(supplier days, customer days) / 30
            + stock, only when supplier days < customer days
```

Assumptions (also returned with the result): the investment and the reserve are paid up front;
commission is paid out of the customer's payment and the commercial reserve is not paid out; the
supplier's term defers only the cosmetics bought from him, at most until the customer's first
payment — wages and other paid costs stay. Without a programme the cosmetics (stock, payables) are
unknown, never 0. It is a partial estimate without a payment schedule or the first dispatch, never
called a maximum.

### Stock simulation

The simulation runs 1–36 months from zero, per hotel and product:

- whole crates are delivered only when the stock does not cover the month;
- the empties of a month come back at the next month's visit and are washed;
- delivered = consumed + the stock left (tested).

## 8. Not yet (P1/P2)

- Saved offers (frozen snapshots) and their revisions. These need ADR 0052 rev. 2.
- The settings registry. Until then, inputs are simulation estimates.
- Plan vs. actual per hotel.
- A full facility economics.
- The consolidated AYVO result.
- Norms updated from measured consumption.
