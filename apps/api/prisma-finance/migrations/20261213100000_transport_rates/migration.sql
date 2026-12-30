-- Finance → Nastavení → Dopravní sazby (ADR 0050 §5, transport cut; owner 2026-12-12). Manual,
-- versioned transport rates owned by Finance: a rate LINE (carrier, service, site, country / postal
-- zone, direction, price model) and its append-only VERSIONS with the day they apply from, their
-- chargeable-kg bands and surcharges. No carrier API, no live order, no import. A TEST source is a
-- carrier's test price list — never a production price.

INSERT INTO "finance"."code_counters" ("name", "last_value") VALUES
  ('transport_rate', 0), ('transport_rate_revision', 0);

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
                    'TRANSPORT_RATE_CREATE', 'TRANSPORT_RATE_VERSION'));

CREATE TABLE "finance"."transport_rates" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "serial" bigint NOT NULL UNIQUE,
  "code" text NOT NULL UNIQUE CHECK ("code" ~ '^TR-[0-9]{6,}$'),
  "carrier" text NOT NULL CHECK ("carrier" IN ('PPL', 'GEIS', 'OTHER')),
  "service" text NOT NULL CHECK (length(btrim("service")) BETWEEN 1 AND 80),
  "site_code" text NOT NULL CHECK ("site_code" ~ '^[A-Z0-9-]{2,40}$'),
  "country_code" char(2) NOT NULL CHECK ("country_code" ~ '^[A-Z]{2}$'),
  "postal_from" text CHECK ("postal_from" ~ '^[0-9]{3,10}$'),
  "postal_to" text CHECK ("postal_to" ~ '^[0-9]{3,10}$'),
  "direction" text NOT NULL CHECK ("direction" IN ('OUTBOUND', 'RETURN')),
  "model" text NOT NULL CHECK ("model" IN ('PER_CRATE', 'PALLET_BAND')),
  "pallet_unit" text CHECK ("pallet_unit" IN ('PER_PALLET', 'PER_SHIPMENT')),
  "created_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "created_by" uuid NOT NULL,
  "created_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE,
  -- A postal zone: both bounds or neither, from ≤ to.
  CHECK (("postal_from" IS NULL) = ("postal_to" IS NULL)),
  CHECK ("postal_from" IS NULL OR "postal_from" <= "postal_to"),
  -- A pallet unit exactly for the pallet model.
  CHECK (("model" = 'PALLET_BAND') = ("pallet_unit" IS NOT NULL))
);

CREATE TABLE "finance"."transport_rate_versions" (
  "id" uuid PRIMARY KEY DEFAULT uuidv7(),
  "revision" bigint NOT NULL UNIQUE,
  "rate_id" uuid NOT NULL REFERENCES "finance"."transport_rates" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "effective_from" date NOT NULL,
  "source" text NOT NULL CHECK ("source" IN ('QUOTE', 'CONTRACT', 'TEST')),
  "crate_price" numeric(19, 4) CHECK ("crate_price" >= 0),
  "crates_per_pallet" integer CHECK ("crates_per_pallet" BETWEEN 1 AND 500),
  "pallet_tare_kg" numeric(12, 3) CHECK ("pallet_tare_kg" >= 0),
  "pallet_length_mm" integer CHECK ("pallet_length_mm" > 0),
  "pallet_width_mm" integer CHECK ("pallet_width_mm" > 0),
  "pallet_height_mm" integer CHECK ("pallet_height_mm" > 0),
  "stackable" boolean,
  "volumetric_kg_per_m3" numeric(12, 3) CHECK ("volumetric_kg_per_m3" >= 0),
  -- Where the chargeable-kg rules apply (per pallet or once per shipment); the service requires it
  -- for a price per shipment with rules.
  "chargeable_rule_scope" text CHECK ("chargeable_rule_scope" IN ('PER_PALLET', 'PER_SHIPMENT')),
  "min_chargeable_kg" numeric(12, 3) CHECK ("min_chargeable_kg" >= 0),
  "chargeable_step_kg" numeric(12, 3) CHECK ("chargeable_step_kg" >= 0),
  "reason" text NOT NULL CHECK (length(btrim("reason")) BETWEEN 1 AND 500),
  "recorded_at" timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  "recorded_by" uuid NOT NULL,
  "recorded_by_name" text NOT NULL,
  "request_id" uuid NOT NULL UNIQUE,
  -- A volumetric rule needs the tariff's whole pallet: never a volumetric weight from part of it.
  CONSTRAINT "transport_rate_versions_volumetric_dims_check" CHECK (
    "volumetric_kg_per_m3" IS NULL OR "volumetric_kg_per_m3" = 0
    OR ("pallet_length_mm" IS NOT NULL AND "pallet_width_mm" IS NOT NULL AND "pallet_height_mm" IS NOT NULL)
  )
);
CREATE INDEX "transport_rate_versions_lookup_idx"
  ON "finance"."transport_rate_versions" ("rate_id", "effective_from", "revision");

CREATE TABLE "finance"."transport_rate_bands" (
  "version_id" uuid NOT NULL REFERENCES "finance"."transport_rate_versions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "from_kg" numeric(12, 3) NOT NULL CHECK ("from_kg" >= 0),
  "to_kg" numeric(12, 3) NOT NULL,
  "price" numeric(19, 4) NOT NULL CHECK ("price" >= 0),
  PRIMARY KEY ("version_id", "from_kg"),
  CHECK ("to_kg" > "from_kg")
);

CREATE TABLE "finance"."transport_rate_surcharges" (
  "version_id" uuid NOT NULL REFERENCES "finance"."transport_rate_versions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "line_no" integer NOT NULL CHECK ("line_no" >= 1),
  "label" text NOT NULL CHECK (length(btrim("label")) BETWEEN 1 AND 120),
  "kind" text NOT NULL CHECK ("kind" IN ('PERCENT', 'PER_UNIT', 'PER_SHIPMENT')),
  "value" numeric(19, 4) NOT NULL CHECK ("value" >= 0),
  PRIMARY KEY ("version_id", "line_no")
);

CREATE TRIGGER "transport_rates_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_rates"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rates_no_truncate" BEFORE TRUNCATE ON "finance"."transport_rates"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_versions_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_rate_versions"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_versions_no_truncate" BEFORE TRUNCATE ON "finance"."transport_rate_versions"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_bands_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_rate_bands"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_bands_no_truncate" BEFORE TRUNCATE ON "finance"."transport_rate_bands"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_surcharges_append_only" BEFORE UPDATE OR DELETE ON "finance"."transport_rate_surcharges"
  FOR EACH ROW EXECUTE FUNCTION "finance"."reject_modification"();
CREATE TRIGGER "transport_rate_surcharges_no_truncate" BEFORE TRUNCATE ON "finance"."transport_rate_surcharges"
  FOR EACH STATEMENT EXECUTE FUNCTION "finance"."reject_modification"();

GRANT SELECT, INSERT ON "finance"."transport_rates", "finance"."transport_rate_versions",
  "finance"."transport_rate_bands", "finance"."transport_rate_surcharges" TO "ayvo_finance_rw";
