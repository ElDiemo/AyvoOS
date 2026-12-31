# ADR 0053: Zákazníci — facility types and facilities as a second source beside hotels

- **Status:** Proposed. The concrete technical variant (two sources, no shared table) was recommended by Codex. The owner approved the **direction** on 2026-12-20, after #259 went to DEV: one list from two sources, each under its own permission. The owner did not approve the schema details; they are subject to the owner's PR review. Not on DEV or PROD.
- **Date:** 2026-12-20
- **Deciders:** the owner (AYVO) decides the direction. Codex recommended the technical variant and reviews independently. Claude Code proposed the details and implemented them.
- **Supersedes / Superseded by:** none. Extends doc 028 (hotels) without changing it. Builds on #259 (web only).

## Context

- AYVO serves more customer segments than hotels: schools, care homes, wellness and others (revize-3, owner principle 2026-12-19). Hotels are wired into orders, plans, shipments, returns, the portal and the Finance contract. They must not change.
- The decision paper (2026-12-19, §7 rev. 4) compared two options:
  - a stored shared table `service_locations`, which needs a composite FK `(id, kind, code)`, a trigger on `hotels` and a backfill under a lock;
  - two separate sources read side by side.
- The hotel insert of the running version (`92943596`, `hotels.service.ts:254`) writes `hotels` directly. The first option makes that path depend on a new trigger.

## Decision

1. **Two sources, no shared stored table.**
   - New tables `facility_types` and `facilities`. No `service_locations` table, no trigger and no column on `hotels`. The HT numbering stays as it is: counter `hotel`, `hotels_code_check`, `byCode`.
   - A customer place is always named by **kind + id/code**: `HOTEL` with HT, `FACILITY` with FC. Nothing resolves a bare number across both. A future single reference to "any place" carries `(kind, id)`. A stored shared table is a separate, later ADR, needed before the first core table that must point to either kind with one FK (orders or plans of facilities).
2. **Own FC codes.**
   - `facilities.serial` is unique in its own table and allocated from its own counter `facility`.
   - DB CHECK `code = ayvo_format_code('FC-', serial)`.
   - `HT-000001` and `FC-000001` may both exist.
   - Facility routes accept only `^FC-\d{6,}$`; a bare number is refused because it would be ambiguous. Hotel routes stay `^HT-\d{6,}$`.
3. **Facility types are data, not code.**
   - Name, an optional suggested unit (ROOM or BED), active/inactive. The type only suggests the unit; it never decides it.
   - "Hotel" is never a type row. A hotel is known only by its own table. A missing or unknown type is never read as a hotel.
   - An active type can be chosen before it has any facility.
   - An inactive type cannot take a new facility. The DB refuses it under the type's row lock.
   - Existing facilities keep showing an inactive type under its own name, marked inactive.
   - Types and facilities are never deleted (DB trigger). Deactivation is a recorded status change with a reason.
4. **A facility**
   - Fields: type (NOT NULL, FK), name, delivery address (line 1, optional line 2, postal code, city, country), serving AYVO site (NOT NULL, chosen explicitly as for hotels, doc 022 §7), and an optional operational capacity: a positive whole number with its unit.
   - **Country:** the place's own, from the officially assigned ISO 3166-1 alpha-2 list. The same list is in the form and in the API. It is never a market list of our own, never the browser's extra codes (EU, UN, ZZ) and never derived from the serving site.
   - **Unit:** preselected from the type's default and following a change of type, until the user chooses one by hand.
   - **Unit: ROOM or BED only** (owner 2026-12-20, which replaces the broader revize-3 catalogue). The monthly service of every place, a hotel or any facility, is billed the same way: contracted rooms **or** beds × the price per that unit and month. Nothing is charged per dispenser, person, exchange or visit.
   - The place's size is only a record, used to prefill an offer or a contract. Billing always uses the confirmed contract terms of the period.
   - Rooms and beds are never added together, and one is never derived from the other.
   - Creating a facility creates no payer, customer, billing agreement, role, user, portal account or grant.
5. **Separate permissions**, by migration, granted to ADMIN explicitly. `hotels:*` unchanged.
   - `facilities:read`: the facilities list and detail, the active types.
   - `facilities:manage`: create a facility.
   - `facilities:types_manage`: create, deactivate and reactivate types. **ADMIN only for now** (`security_admin`): no custom role may hold it until the owner decides otherwise.
   - Old hotel routes, orders, plans, the portal and the core → Finance contract keep returning hotels only, under `hotels:*`.
   - Přidat zařízení needs `facilities:manage` **and** `facilities:read`, because it reads the active types. Manage alone opens no page, and no permission is ever added automatically. The server enforces the same: creating a facility and reading its serving sites need `manage` and `read`; `manage` alone gets 403 and writes nothing.
6. **One list in the web, two requests.**
   - Zákazníci (`/hotels`) opens with `hotels:read` **or** `facilities:read`.
   - The page loads hotels only with `hotels:read`, and facilities and active types only with `facilities:read`. Counts, filter options (type, country, city, site) and the stored filter come only from what was loaded.
   - A user with one permission never sees the other kind, its numbers or its options.
   - The hotel pages (`/hotels/HT-…`, plan, portal accounts) keep requiring `hotels:read`.
7. **Audit:** `FACILITY_TYPE_CREATED`, `FACILITY_TYPE_STATUS_CHANGED` (with reason) and `FACILITY_CREATED` in the shared audit. Every write is idempotent per `requestId` (`operation_requests`).
8. **Not in this step:** orders, plans, transport, the portal, Finance (payer, agreement, invoice), economics, editing or moving a facility, a serving-site change effective from a date. Each is a later step with its own review.

## Rollback boundary

- **What the old image does with a facility's site (Codex P1, 2026-12-20).** The image `3a510239` has no `FACILITIES_SERVED`. Its site deactivation checks only:
  - stock;
  - the last active site;
  - hotels;
  - open orders and parcels in transit.
    A site that serves only a facility therefore had no blocker in the old image. Once a second site was active, the old image would deactivate it.
  - **The protection is in the database:** trigger `sites_keep_facility_site_active` refuses `active → false` while a facility names the site, whatever the image.
  - The old image then gets an error instead of its clean 409, but the site stays active.
  - `test/facilities-migration` reproduces the old path as SQL: zero blockers, the update refused, a site without facilities deactivated as before.
- The old image's capability change (removing WAREHOUSE) is already refused while the site has a warehouse, and a serving site always has one.
- **Rolling back the application image** (to `3a510239` or older) is safe also after the first type or FC, **because of this guard**. Without the trigger it would not be: then no unconditional rollback after the first FC. The rest of the migration is additive: the old image ignores the new tables, enum values and permissions.
  - Old Prisma clients never read the new rows.
  - The old access code filters unknown permission codes (`isPermissionCode`) and keeps grants held only in the DB.
  - Hotels are created by the old code path exactly as before. The test runs the old insert on the extended schema.
- **Removing the schema is a separate act, not part of an image rollback.** It is allowed only if **all** of the following are zero, checked in the same transaction as the removal:
  - facilities;
  - facility types, active or inactive;
  - audit events of the three facility types;
  - operation requests of the three facility kinds;
  - grants of the three permissions to any role other than ADMIN, and any custom role that ever held them.
  - Zero FC alone is not enough: a type or its audit trail is still history (ADR 0006).
- Otherwise only forward fixes. The schema stays and the old image keeps working beside it.
- The enum values added with `ALTER TYPE … ADD VALUE` are never removed. Unused values are harmless.

## Later (proposed, not implemented)

- **Contacts of a facility:** an optional contact person, phone and e-mail, as for hotels. Never a copy of a payer; the payer stays in Finance.
- **Audited corrections of a facility:** of the address and capacity. Each correction is a new version with a reason and its author (ADR 0006). Orders and shipments keep their own snapshot.
