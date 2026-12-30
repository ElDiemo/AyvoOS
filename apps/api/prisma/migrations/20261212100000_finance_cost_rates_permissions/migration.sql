-- Finance cost rates (owner 2026-12-12; doc 071 / ADR 0049 from #205, ADR 0050) — the permissions.
--
-- `finance:cost_rates_read`: see AYVO's cost rates in Finance → Nastavení → Nákladové sazby and
-- read the catalogue subjects the core names for them (internal contract).
-- `finance:cost_rates_manage`: record new versions of those rates.
-- ADMIN only in the first version: `security_admin` makes role_permissions_guard refuse both
-- outside the system ADMIN role (never a custom role). Catalogue only — no table or trigger.
--
-- Atomic: BEGIN … COMMIT, so a failure never leaves a permission without its ADMIN grant.

BEGIN;

SELECT set_config('ayvo.catalogue_migration', 'on', false);

INSERT INTO "permissions" ("code", "description", "warehouse_scoped", "security_admin", "site_scoped", "site_capability") VALUES
  ('finance:cost_rates_read', 'Finance: see AYVO''s cost rates (fill, components, processing, overhead) and the catalogue subjects named for them', false, true, false, NULL),
  ('finance:cost_rates_manage', 'Finance: record new versions of AYVO''s cost rates with the day they apply from', false, true, false, NULL);

INSERT INTO "role_permissions" ("role_code", "permission_code") VALUES
  ('ADMIN', 'finance:cost_rates_read'),
  ('ADMIN', 'finance:cost_rates_manage');

SELECT set_config('ayvo.catalogue_migration', 'off', false);

COMMIT;
