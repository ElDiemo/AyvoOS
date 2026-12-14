-- Finance → Dopravní trasy (ADR 0051; owner 2026-12-13). Which transport rate prices a movement:
-- per direction, a HOTEL exception first, else the ZONE default of the serving site + the delivery
-- country / postal zone. A route is a key; what it points to is an append-only VERSION (the rate
-- from a day, recorded at a moment) — so a closed month is reproduced exactly, and a hotel's later
-- exception never reprices an earlier month. Finance only; hotels are referenced by the core's id
-- (no FK to the core, ADR 0039).

INSERT INTO "finance"."code_counters" ("name", "last_value") VALUES
  ('transport_route', 0), ('transport_route_revision', 0);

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
                    'TRANSPORT_ROUTE_CREATE', 'TRANSPORT_ROUTE_VERSION'));

CREATE TABLE "finance"."transport_routes" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "serial" bigint NOT NULL UNIQUE,
  "code" text NOT NULL UNIQUE CHECK ("code" ~ '^RT-[0-9]{6,}$'),
  -- ZONE: the default of a site + country (+ optional postal range); HOTEL: one hotel's exception.
  "scope" text NOT NULL CHECK ("scope" IN ('ZONE', 'HOTEL')),
  "direction" text NOT NULL CHECK ("direction" IN ('OUTBOUND', 'RETURN')),
  "site_code" text CHECK ("site_code" ~ '^[A-Z0-9-]{2,40}$'),
  "country_code" char(2) CHECK ("country_code" ~ '^[A-Z]{2}$'),
  "postal_from" text CHECK ("postal_from" ~ '^[0-9]{3,10}$'),
  "postal_to" text CHECK ("postal_to" ~ '^[0-9]{3,10}$'),
  -- The core's hotel id (no FK across units) and its code at the time, for display only.
  "hotel_id" uuid,
  "hotel_code" text,
  "created_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "created_by" uuid NOT NULL,
  "created_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE,
  CONSTRAINT "transport_routes_scope_fields_check" CHECK (
    ("scope" = 'ZONE' AND "site_code" IS NOT NULL AND "country_code" IS NOT NULL
       AND "hotel_id" IS NULL AND "hotel_code" IS NULL)
    OR ("scope" = 'HOTEL' AND "hotel_id" IS NOT NULL AND "hotel_code" IS NOT NULL
       AND "site_code" IS NULL AND "country_code" IS NULL AND "postal_from" IS NULL)
  ),
  CHECK (("postal_from" IS NULL) = ("postal_to" IS NULL)),
  CHECK ("postal_from" IS NULL OR (length("postal_from") = length("postal_to") AND "postal_from" <= "postal_to"))
);
-- One key per zone and direction, one exception per hotel and direction. Overlapping postal ranges
-- of different keys are allowed here and shown as ambiguous on use (never a silent choice).
CREATE UNIQUE INDEX "transport_routes_zone_key" ON "finance"."transport_routes"
  ("direction", "site_code", "country_code", COALESCE("postal_from", ''), COALESCE("postal_to", ''))
  WHERE "scope" = 'ZONE';
CREATE UNIQUE INDEX "transport_routes_hotel_key" ON "finance"."transport_routes" ("direction", "hotel_id")
  WHERE "scope" = 'HOTEL';

CREATE TABLE "finance"."transport_route_versions" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "revision" bigint NOT NULL UNIQUE,
  "route_id" uuid NOT NULL REFERENCES "finance"."transport_routes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "effective_from" date NOT NULL,
  "rate_id" uuid NOT NULL REFERENCES "finance"."transport_rates" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reason" text NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 500),
  "recorded_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "recorded_by" uuid NOT NULL,
  "recorded_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE
);
CREATE INDEX "transport_route_versions_lookup_idx"
  ON "finance"."transport_route_versions" ("route_id", "effective_from", "revision");

CREATE TRIGGER "transport_routes_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_routes"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_routes_no_truncate" BEFORE TRUNCATE ON "finance"."transport_routes"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_route_versions_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_route_versions"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_route_versions_no_truncate" BEFORE TRUNCATE ON "finance"."transport_route_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();

GRANT SELECT, INSERT ON "finance"."transport_routes", "finance"."transport_route_versions"
  TO "ayvo_finance_rw";
