-- Finance → Nastavení → Ekonomika (owner 2026-12-21, ADR 0052 revision 3 "P0b"). The offer
-- calculation's own inputs, set once in the administration: append-only versions, each with the
-- day it applies from, its unit (and currency), source, a note and its state (CONFIRMED,
-- ESTIMATED, MEASURED). The value of a day is the version with the latest effective_from ≤ that
-- day, then the highest revision; a version recorded later never changes an earlier answer
-- (recorded_at ≤ asOf). Missing is a missing row, never 0. Additive only: no existing table changes.
--
-- Nothing here duplicates another owner's value: the central overhead stays in Nákladové sazby,
-- transport in Dopravní sazby/trasy; a bottle, pump or label may instead LINK to the catalogue
-- component's COMPONENT_PIECE rate, and a recipe may link to its product's FILL_LITRE rate (one
-- price per recipe, never both).

INSERT INTO "finance"."code_counters" ("name", "last_value") VALUES
  ('economic_setting_revision', 0), ('offer_program_revision', 0);

ALTER TABLE "finance"."operation_requests" DROP CONSTRAINT "operation_requests_kind_check";
ALTER TABLE "finance"."operation_requests" ADD CONSTRAINT "operation_requests_kind_check"
  CHECK ("kind" IN ('FINANCE_DOCUMENT_RECEIVE', 'FINANCE_DOCUMENT_TAKEOVER',
                    'ACCOUNTING_EXPORT_CREATE', 'ACCOUNTING_EXPORT_HANDOVER',
                    'BILLING_CUSTOMER_CREATE', 'BILLING_CUSTOMER_VERSION',
                    'BILLING_PRICE_VERSION', 'BILLING_AGREEMENT_CREATE', 'BILLING_AGREEMENT_VERSION',
                    'ISSUER_VERSION', 'ISSUER_ACCOUNT_CREATE', 'ISSUER_ACCOUNT_VERSION',
                    'ISSUER_DEFAULT_ACCOUNT', 'INVOICE_TEST_ISSUE', 'INVOICE_TEST_CANCEL', 'INVOICE_TEST_RUN',
                    'PAYMENTS_SIMULATE', 'PAYMENTS_IMPORT_BANK', 'PAYMENT_ALLOCATE',
                    'INVOICE_DELIVERY_REQUEST', 'INVOICE_DELIVERY_RETRY',
                    'BILLING_RUN_SETTINGS_VERSION', 'BILLING_TERMS_RESTORE',
                    'COMMISSION_STATEMENT_APPROVE', 'COMMISSION_SALESPERSON_INVOICE',
                    'COST_RATE_VERSION',
                    'TRANSPORT_RATE_CREATE', 'TRANSPORT_RATE_VERSION',
                    'TRANSPORT_ROUTE_CREATE', 'TRANSPORT_ROUTE_VERSION',
                    'ECONOMIC_SETTING_VERSION', 'OFFER_PROGRAM_VERSION'));

CREATE TABLE "finance"."economic_setting_versions" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  -- Commit order (counter economic_setting_revision, its row locked until commit): never tied.
  "revision" bigint NOT NULL UNIQUE,
  -- A key of the catalogue in code (packages/types ECONOMIC_SETTINGS), e.g. holdersPerRoom.
  "key" text NOT NULL CHECK ("key" ~ '^[a-z][A-Za-z0-9]{1,60}$'),
  -- The value itself (exact, ≥ 0; the range per key is checked by the service) …
  "value" numeric(19, 6) CHECK ("value" >= 0),
  -- … or, for a bottle, pump or label only, an explicit link to a catalogue component whose
  -- COMPONENT_PIECE rate (Nákladové sazby) is used — never both, never neither.
  "cost_rate_subject" text CHECK (length(btrim("cost_rate_subject")) BETWEEN 1 AND 80),
  "unit" text NOT NULL CHECK (length(btrim("unit")) BETWEEN 1 AND 40),
  "currency" char(3) CHECK ("currency" IN ('CZK', 'EUR', 'SEK')),
  "status" text NOT NULL CHECK ("status" IN ('CONFIRMED', 'ESTIMATED', 'MEASURED')),
  "effective_from" date NOT NULL,
  "source" text NOT NULL CHECK (length(btrim("source")) BETWEEN 1 AND 200),
  "note" text CHECK (length(btrim("note")) BETWEEN 1 AND 500),
  "recorded_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "recorded_by" uuid NOT NULL,
  "recorded_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE,
  CONSTRAINT "economic_setting_versions_value_or_link_check"
    CHECK (("value" IS NULL) <> ("cost_rate_subject" IS NULL)),
  CONSTRAINT "economic_setting_versions_link_keys_check"
    CHECK ("cost_rate_subject" IS NULL OR "key" IN ('bottleCzk', 'pumpCzk', 'labelCzk'))
);
CREATE INDEX "economic_setting_versions_lookup_idx"
  ON "finance"."economic_setting_versions" ("key", "effective_from", "revision");

CREATE TRIGGER "economic_setting_versions_append_only" BEFORE UPDATE OR DELETE
  ON "finance"."economic_setting_versions"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "economic_setting_versions_no_truncate" BEFORE TRUNCATE
  ON "finance"."economic_setting_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();

-- A product programme of the offer: its recipes (each with ONE fill price — its own, or the link
-- to the catalogue product's FILL_LITRE rate) and its positions with norms in ml per guest night
-- per scenario (doc 072). A change is a new version of the whole programme (checked as a whole by
-- the same contract as the calculation's simulation programme).
CREATE TABLE "finance"."offer_program_versions" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "revision" bigint NOT NULL UNIQUE,
  "code" text NOT NULL CHECK ("code" ~ '^[A-Z0-9-]{1,30}$'),
  "label" text NOT NULL CHECK (length(btrim("label")) BETWEEN 1 AND 80),
  "content" jsonb NOT NULL CHECK (jsonb_typeof("content") = 'object'
    AND jsonb_typeof("content" -> 'recipes') = 'array'
    AND jsonb_typeof("content" -> 'products') = 'array'),
  "effective_from" date NOT NULL,
  "source" text NOT NULL CHECK (length(btrim("source")) BETWEEN 1 AND 200),
  "note" text CHECK (length(btrim("note")) BETWEEN 1 AND 500),
  "recorded_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "recorded_by" uuid NOT NULL,
  "recorded_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE
);
CREATE INDEX "offer_program_versions_lookup_idx"
  ON "finance"."offer_program_versions" ("code", "effective_from", "revision");

CREATE TRIGGER "offer_program_versions_append_only" BEFORE UPDATE OR DELETE
  ON "finance"."offer_program_versions"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "offer_program_versions_no_truncate" BEFORE TRUNCATE
  ON "finance"."offer_program_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();

GRANT SELECT, INSERT ON "finance"."economic_setting_versions" TO "ayvo_finance_rw";
GRANT SELECT, INSERT ON "finance"."offer_program_versions" TO "ayvo_finance_rw";
