-- Finance → Nastavení → Nákladové sazby (owner 2026-12-12; doc 071 / ADR 0049 from #205, ADR 0050).
-- AYVO's cost rates: append-only versions in CZK without VAT, each with the calendar day it applies
-- from. A change is a new version (never an UPDATE); the rate of a day is the version with the
-- latest effective_from ≤ that day, then the highest revision — and a closed month is reproduced
-- from the versions recorded by its closing moment (recorded_at ≤ asOf). No price is stored in the
-- core; the subject keys come from the catalogue through the internal contract.

INSERT INTO "finance"."code_counters" ("name", "last_value") VALUES ('cost_rate_revision', 0);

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
                    'COST_RATE_VERSION'));

CREATE TABLE "finance"."cost_rate_versions" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  -- Commit order (counter cost_rate_revision, its row locked until commit): never tied.
  "revision" bigint NOT NULL UNIQUE,
  "kind" text NOT NULL CHECK ("kind" IN ('FILL_LITRE', 'COMPONENT_PIECE', 'PROCESSING_PIECE', 'OVERHEAD_MONTH')),
  "subject_key" text NOT NULL CHECK (length(btrim("subject_key")) BETWEEN 1 AND 80),
  "subject_name" text NOT NULL CHECK (length(btrim("subject_name")) BETWEEN 1 AND 200),
  "amount" numeric(19, 4) NOT NULL CHECK ("amount" >= 0),
  "currency" char(3) NOT NULL DEFAULT 'CZK' CHECK ("currency" = 'CZK'),
  "effective_from" date NOT NULL,
  "reason" text NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 500),
  "recorded_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "recorded_by" uuid NOT NULL,
  "recorded_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE,
  -- The subject keys each kind may name (products and components are checked by the service
  -- against the catalogue contract; the fixed ones here).
  CONSTRAINT "cost_rate_versions_subject_check" CHECK (
    -- A named overhead item (rent, accountant …): its own key; AYVO's overhead is their sum.
    ("kind" = 'OVERHEAD_MONTH' AND "subject_key" ~ '^OH-[A-Z0-9-]{1,40}$')
    OR ("kind" = 'PROCESSING_PIECE' AND "subject_key" IN ('FILLING', 'WASHING', 'LABELLING'))
    OR ("kind" IN ('FILL_LITRE', 'COMPONENT_PIECE') AND "subject_key" !~ '^OH-')
  )
);
CREATE INDEX "cost_rate_versions_lookup_idx"
  ON "finance"."cost_rate_versions" ("kind", "subject_key", "effective_from", "revision");

CREATE TRIGGER "cost_rate_versions_append_only" BEFORE UPDATE OR DELETE ON "finance"."cost_rate_versions"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "cost_rate_versions_no_truncate" BEFORE TRUNCATE ON "finance"."cost_rate_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();

GRANT SELECT, INSERT ON "finance"."cost_rate_versions" TO "ayvo_finance_rw";
