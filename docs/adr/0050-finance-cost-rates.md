# ADR 0050: Finance is the one owner of AYVO's cost rates (first cut: cost rate versions)

- **Status:** Proposed. The owner asked for the implementation (2026-12-12): economics and transport, first PR = cost rates in the existing Finance. The table design is subject to the owner's PR review. Nothing on PROD.
- **Date:** 2026-12-12
- **Deciders:** the owner (AYVO); proposed and implemented by Claude Code; independent review by Codex.
- **Supersedes / Superseded by:** — Extends ADR 0049 / doc 071 (hotel margin, proposed in #205, not merged). It adds overhead, processing and a single source for Akvizice, Hotel → Ekonomika and Finance → Výsledek AYVO.

## Context

Hotel margin (doc 071 / ADR 0049, #205) needs standard prices and transport rates in Finance. The
owner extended the scope:

- one source of rates for the acquisition calculation, the hotel's economics and AYVO's result;
- overhead once per month for the whole company;
- processing costs;
- later, transport by crate or pallet.

The boundary of ADR 0039 stays:

- Finance is its own runtime unit and never reads core tables.
- The core never calls Finance.

## Decision

1. **Finance owns every cost rate**, in `finance.cost_rate_versions` (append-only, DB triggers; no UPDATE, DELETE or TRUNCATE, also for the owner role).
   - Amounts are CZK without VAT, `NUMERIC(19,4)`, ≥ 0, exact decimal strings in the API (never a float).
   - Kinds:
     - `FILL_LITRE`: per litre of a catalogue product's fill;
     - `COMPONENT_PIECE`: per catalogue component;
     - `PROCESSING_PIECE`: per processing step — `FILLING`, `WASHING`, `LABELLING`;
     - `OVERHEAD_MONTH`: one **named overhead item** per subject (`OH-…`, DB CHECK; e.g. rent, accountant), each with its own versions. AYVO's monthly overhead is the sum of the items in force — counted once for the company, never per hotel and never added again as a flat operating cost. An item ends with a version of an explicit 0.
     - Components are priced per piece only when their unit is of the COUNT dimension and they are not a bulk liquid; a liquid is covered once, by its product's `FILL_LITRE` (never a second rate in another unit).
2. **Validity and reproducibility.** Every version carries the calendar day it applies from (`effective_from`) and its recording moment (`recorded_at`, revision from a locked counter = commit order).
   - The rate of a day is the version with the latest `effective_from` ≤ day, then the highest revision, among versions recorded by `asOf` (the existing `effectiveAt` rule of the price list).
   - So a future rate never rewrites an earlier month, and a closed month is reproduced exactly from the versions recorded by its closing.
   - A correction is a new version, auditable with its author and reason.
   - A safe retry of a request already carried out returns its stored result first (the same payload, else IDEMPOTENCY_CONFLICT), even if the catalogue changed since; a new write still needs an active subject.
3. **The catalogue names the subjects; it never holds a price.**
   - Finance reads the products and components through the internal contract `GET /api/internal/v1/finance/catalog/cost-subjects` (service token + forwarded session; the core checks `finance:cost_rates_read` again).
   - An active product or component without a rate in force is `MISSING` ("Chybí cena"), never 0. A new product appears there automatically.
4. **Permissions:** `finance:cost_rates_read` and `finance:cost_rates_manage`.
   - ADMIN only in the first version: `security_admin`, so the database refuses them on a custom role.
   - Checked on every Finance route and on the core contract.
5. **Not in this cut** (separate PRs, each with its own review):
   - transport rates (per crate / pallet band by chargeable kg, direction, zone, service, surcharges, route profiles with a hotel exception; Geis only as a configurable profile, no API);
   - the acquisition calculation;
   - Hotel → Ekonomika;
   - Finance → Výsledek AYVO (plan vs confirmed, origin of every amount);
   - the CSV import with a preview.

   No change to hotels, orders, shipments, contracts or invoices. No automatic recomputation of a closed period.

## Consequences

- One table, one counter, one operation kind and two permissions (two migrations: Finance and the core catalogue). No core table.
- Later readers (calculation, economics, result) use the same `rateOn(day, asOf)` rule, so the three never disagree on a rate.
- A rate missing for a subject keeps any later result marked incomplete rather than computed with 0.
