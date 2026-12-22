# ADR 0055 — Evidence and allocation for circular packaging

2026-12-22 · Owner approved the v0.1 basis and DEV implementation. Production methodology,
emission factors, deployment, independent review and public claims remain open.

## Decision

Keep a separate append-only sustainability ledger in the modular monolith. Retain the identity of
each bottle, pump attachment and operational source. Never change stock, billing or bottle events.
An immutable delivery is one bottle and its actual documented fill. A return closes that observation
through a separate record. The first use counts toward service volume. A completed cycle requires
evidence of closure. For new evidence, append a versioned assessment and a full allocation revision.
Never combine revisions. Raw event corrections need a reviewed compensating entry design before live ingestion.

The functional unit is one litre of the same formulation delivered to the hotel or a documented
equivalent with the same service performance. Compare like boundaries, including losses, geography,
time and end of life. Report delivered volume, never inferred guest consumption. Baselines are specific
to property, product, version and interval. No extrapolation across hotels. Quantities use kilograms
CO2e, grams of plastic and modelled numbers of disposable packs. Positive differences mean a lower
impact for AYVO. Preserve negative results and suppress percentages if the reference is zero.

## Input contract

- Operations supplies stable source keys and confirmed dates. Record manufacture of the bottle and
  original pump once at first delivery. Capture each new pump under its own attachment ID.
  Record damage, loss, repair and end of life independently, retire a physical part once.
- Document actual outbound and return legs, shipment ID, distance in km, payload and capacity in kg,
  routing, mode, empty running and evidence. For tonne-km use payload kg × km / 1000.
  A factor including empty running must not be charged again for that same leg.
- Record metered wash energy, water, detergent, filling, crates, bulk packaging, labels, rejects
  and waste. Each activity row is a single factor term. Record material and pack quantities once.
  No implicit zero factors. Exclusions must have a documented reason. Missing evidence blocks totals.
- Pin factor ID, version, unit, source, geography, time window and method. The method definition
  holds boundaries, uncertainty, equivalence rules, allocation bases and exclusions.
  A factor must be valid at activity time, a baseline at delivery time. Windows are half-open.
- Before ingestion validate source ownership, component-to-bottle and delivery-to-event relationships.
  Obtain a complete dataset through exported module services. Check reconciliation against source counts,
  fuel, utilities and freight records. A complete assessment must list missing expected activities,
  including any replacements or end-of-life events. Never infer completeness from a populated row.

## Two views

Activity totals record impacts when they occur. Cohort totals allocate an activity once across
deliveries according to evidenced shares. Both views must reconcile over full history. Never add them.
For example an initial packaging batch is visible in the activity month. Reusing the bottle may spread
that burden over more documented deliveries in a later vintage of the cohort report. Do not invent
a service life. Choose one complete revision per activity and methodology in a transaction.
The engine validates shares across **all** recipients before publishing a scoped aggregate.
Use only allocation shares of authorised deliveries for scoped figures. Do not pass an untrusted
scope into the engine. A calendar report uses UTC delivery periods and an explicit as-of timestamp.
Results may include later returns for that cohort. Never sum different snapshot vintages.

First recovery is the first timestamp a previously negative cumulative reference-minus-AYVO balance
reaches zero or better, including all events at that timestamp. Use full history for bottle and hotel
break-even. A period-only crossing is scoped to the cohort. Later impacts may reverse the sign.
Three completed cycles is a configurable display threshold, never an assumption of positive savings.
DEV v0.1.1 uses the threshold per bottle for passports. Aggregates apply it to the sum of
completed cycles of the selected bottles within the authorised scope through the cutoff, including
earlier history in that scope. This is a draft display rule pending owner review. All selected
deliveries remain in both totals regardless of maturity. Missing evidence suppresses comparisons
(incomplete), no deliveries means insufficient data, below threshold means collecting, and eligible
is an internal candidate only. No status authorises public release.
Next-month return rate counts deliveries in the selected interval with a fully observed following UTC
calendar month by the earlier of the period end and the ledger cutoff. Only a closure in that next
month counts. No observed cohort means unavailable. Do not equate this with portal returns to date.
Snapshots carry engine version v0.1.1. Replay older drafts with the original v0.1.0 code.
Internal activity and cohort reports are available from the first use. Passport projection requires
full bottle scope, enough completed cycles and explicit server approval. It is not routed publicly.

## PR 1 review and release boundaries

- Base ba042bea. Additive Prisma schema and PostgreSQL migration, pure calculator, UTC report and
  PDF/CSV adapters, snapshot encoder/replay, and synthetic unit tests under apps/api/src/sustainability.
  No coefficients, live records, network routes, UI or production jobs. No changes to the existing portal.
- Local checks on the draft include strict isolated TypeScript, unit tests, Prettier, Prisma schema
  WASM validation and a PGlite smoke migration with stub parent tables and a test UUID generator.
  The latter checks mutation rejection and constraints, not upgrade compatibility on an AYVO database.
  Consult the PR for the tested commit and CI. Local checks do not replace independent review.
- Next validate the full migration against a disposable AYVO database with the restricted runtime role.
  Verify tenant grants and date windows for every report before connecting any route, including exports.
  Persist snapshots atomically with pinned inputs, allocation revisions, evidence manifest and author.
  Restrict the manifest to authorised operators. The hash detects accidental corruption only.
- Review decimal rounding and reconciliation at scale before external use. The draft uses JS numbers,
  keeps full precision until output and accepts a share sum tolerance of 1e-10. A revision must
  assign any decimal residual explicitly. No approvals are inferred from the presence of a version.
- Agree the publication workflow, regional periods, correction policy, uncertainty and language
  templates before release. Local PDF/CSV adapters produce internal English drafts only.
  No deployment or merge in this change. For rollback leave unused tables intact and disable readers.

Method references for review are the [EU Environmental Footprint recommendation](https://eur-lex.europa.eu/eli/reco/2021/2279/oj/eng)
and [GHG Protocol Product Standard](https://ghgprotocol.org/product-standard).
No certification or conformity claim is implied.
