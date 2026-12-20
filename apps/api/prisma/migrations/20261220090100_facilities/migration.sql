-- Zákazníci — facility types and facilities beside hotels (ADR 0053; owner 2026-12-20: one list
-- from two sources, each under its own permission).
--
-- Purely additive: no existing table, column, trigger, constraint or counter changes. `hotels`,
-- the counter 'hotel', `hotels_code_check` and every hotel path stay exactly as they are, so an
-- older image keeps creating hotels on this schema (test/facilities-migration). Facilities have
-- their own numbering (counter 'facility', CHECK code = FC + serial); "Hotel" is never a type.
--
-- Atomic by an explicit transaction (as 20261117090100): a failure leaves no permission, grant,
-- table, counter or trigger behind.

BEGIN;

-- --- Permissions: ADMIN explicitly; hotels:* unchanged -----------------------------------------
-- facilities:types_manage is `security_admin` for now (2026-12-20): ADMIN only, never a custom
-- role, until the owner decides otherwise.

SELECT set_config('ayvo.catalogue_migration', 'on', false);

INSERT INTO "permissions" ("code", "description", "warehouse_scoped", "security_admin", "site_scoped", "site_capability") VALUES
  ('facilities:read', 'Zákazníci: view facilities (other than hotels), their address, capacity and serving site, and the active facility types', false, false, false, NULL),
  ('facilities:manage', 'Zákazníci: create facilities (type, address and serving site chosen explicitly)', false, false, false, NULL),
  ('facilities:types_manage', 'Zákazníci: create facility types and deactivate or reactivate them (with a reason); ADMIN only for now', false, true, false, NULL);

INSERT INTO "role_permissions" ("role_code", "permission_code") VALUES
  ('ADMIN', 'facilities:read'),
  ('ADMIN', 'facilities:manage'),
  ('ADMIN', 'facilities:types_manage');

SELECT set_config('ayvo.catalogue_migration', 'off', false);

INSERT INTO "code_counters" ("name", "last_value") VALUES ('facility', 0);

-- CreateTable
CREATE TABLE "facility_types" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name" TEXT NOT NULL,
    "default_capacity_unit" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "operation_request_id" UUID NOT NULL,

    CONSTRAINT "facility_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facility_type_status_changes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "facility_type_id" UUID NOT NULL,
    "active" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" UUID NOT NULL,
    "operation_request_id" UUID NOT NULL,

    CONSTRAINT "facility_type_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facilities" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "serial" BIGINT NOT NULL,
    "code" TEXT NOT NULL,
    "facility_type_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address_line1" TEXT NOT NULL,
    "address_line2" TEXT,
    "postal_code" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "fulfillment_site_id" UUID NOT NULL,
    "capacity" INTEGER,
    "capacity_unit" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID NOT NULL,
    "operation_request_id" UUID NOT NULL,

    CONSTRAINT "facilities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "facility_types_operation_request_id_key" ON "facility_types"("operation_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "facility_type_status_changes_operation_request_id_key" ON "facility_type_status_changes"("operation_request_id");

-- CreateIndex
CREATE INDEX "facility_type_status_changes_facility_type_id_idx" ON "facility_type_status_changes"("facility_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "facilities_serial_key" ON "facilities"("serial");

-- CreateIndex
CREATE UNIQUE INDEX "facilities_code_key" ON "facilities"("code");

-- CreateIndex
CREATE UNIQUE INDEX "facilities_operation_request_id_key" ON "facilities"("operation_request_id");

-- CreateIndex
CREATE INDEX "facilities_facility_type_id_idx" ON "facilities"("facility_type_id");

-- CreateIndex
CREATE INDEX "facilities_fulfillment_site_id_idx" ON "facilities"("fulfillment_site_id");

-- AddForeignKey
ALTER TABLE "facility_types" ADD CONSTRAINT "facility_types_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facility_types" ADD CONSTRAINT "facility_types_operation_request_id_fkey" FOREIGN KEY ("operation_request_id") REFERENCES "operation_requests"("request_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facility_type_status_changes" ADD CONSTRAINT "facility_type_status_changes_facility_type_id_fkey" FOREIGN KEY ("facility_type_id") REFERENCES "facility_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facility_type_status_changes" ADD CONSTRAINT "facility_type_status_changes_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facility_type_status_changes" ADD CONSTRAINT "facility_type_status_changes_operation_request_id_fkey" FOREIGN KEY ("operation_request_id") REFERENCES "operation_requests"("request_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_facility_type_id_fkey" FOREIGN KEY ("facility_type_id") REFERENCES "facility_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_fulfillment_site_id_fkey" FOREIGN KEY ("fulfillment_site_id") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_operation_request_id_fkey" FOREIGN KEY ("operation_request_id") REFERENCES "operation_requests"("request_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- --- Invariants ------------------------------------------------------------------------------

-- A type is data with a real name; "Hotel" is never a type (hotels are their own table, ADR 0053).
ALTER TABLE "facility_types"
  ADD CONSTRAINT "facility_types_name_check"
    CHECK (btrim("name") <> '' AND char_length("name") <= 80 AND lower(btrim("name")) <> 'hotel'),
  ADD CONSTRAINT "facility_types_default_capacity_unit_check"
    CHECK ("default_capacity_unit" IS NULL OR "default_capacity_unit" IN ('ROOM', 'BED', 'RESIDENT', 'EMPLOYEE', 'STUDENT', 'DISPENSING_POINT', 'DISPENSER', 'BATHROOM', 'SHOWER', 'BUILDING'));
-- One type per name, regardless of case and surrounding spaces.
CREATE UNIQUE INDEX "facility_types_name_key" ON "facility_types" (lower(btrim("name")));

ALTER TABLE "facility_type_status_changes"
  ADD CONSTRAINT "facility_type_status_changes_reason_check" CHECK (btrim("reason") <> '');

-- FC numbering of its own: never HT, never another serial than the code says.
ALTER TABLE "facilities"
  ADD CONSTRAINT "facilities_code_check" CHECK ("code" = ayvo_format_code('FC-', "serial")),
  ADD CONSTRAINT "facilities_name_check" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "facilities_country_code_check" CHECK ("country_code" ~ '^[A-Z]{2}$'),
  -- Optional operational capacity (never the billed unit): a positive whole number with its unit,
  -- both or neither.
  ADD CONSTRAINT "facilities_capacity_check"
    CHECK (("capacity" IS NULL) = ("capacity_unit" IS NULL) AND ("capacity" IS NULL OR "capacity" > 0)),
  ADD CONSTRAINT "facilities_capacity_unit_check"
    CHECK ("capacity_unit" IS NULL OR "capacity_unit" IN ('ROOM', 'BED', 'RESIDENT', 'EMPLOYEE', 'STUDENT', 'DISPENSING_POINT', 'DISPENSER', 'BATHROOM', 'SHOWER', 'BUILDING'));

-- A new facility only of an active type, read under the type's row lock: a deactivation
-- (which updates that row) and a facility creation never pass each other on a stale check.
CREATE FUNCTION facilities_type_active() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  PERFORM 1 FROM "facility_types" WHERE "id" = NEW."facility_type_id" AND "active" FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'AYVO: a new facility needs an active facility type' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "facilities_type_active" BEFORE INSERT ON "facilities"
  FOR EACH ROW EXECUTE FUNCTION facilities_type_active();

-- The type's flag follows its append-only status history, in the same transaction and only
-- through it: a status change sets the flag; nothing else updates a type.
CREATE FUNCTION facility_type_status_apply() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  UPDATE "facility_types" SET "active" = NEW."active" WHERE "id" = NEW."facility_type_id";
  RETURN NEW;
END
$$;
CREATE TRIGGER "facility_type_status_apply" AFTER INSERT ON "facility_type_status_changes"
  FOR EACH ROW EXECUTE FUNCTION facility_type_status_apply();

CREATE FUNCTION facility_types_guard() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR pg_trigger_depth() < 2
     OR (to_jsonb(NEW) - 'active') IS DISTINCT FROM (to_jsonb(OLD) - 'active') THEN
    RAISE EXCEPTION 'AYVO: a facility type is never deleted or rewritten; its status changes by a recorded change'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "facility_types_guard" BEFORE UPDATE OR DELETE ON "facility_types"
  FOR EACH ROW EXECUTE FUNCTION facility_types_guard();
CREATE TRIGGER "facility_types_no_truncate" BEFORE TRUNCATE ON "facility_types"
  FOR EACH STATEMENT EXECUTE FUNCTION ayvo_reject_modification();

-- A site serving a facility stays active, also against an older image. The image 3a510239 does
-- not know FACILITIES_SERVED: its deactivation checks only stock, the last active site, hotels,
-- open orders and parcels in transit. So the database refuses it, whatever the image
-- (ADR 0053 §Rollback; test/facilities-migration). A site without facilities is unaffected.
CREATE FUNCTION sites_keep_facility_site_active() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "facilities" WHERE "fulfillment_site_id" = NEW."id") THEN
    RAISE EXCEPTION 'AYVO: this site serves facilities and stays active (FACILITIES_SERVED)'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "sites_keep_facility_site_active" BEFORE UPDATE OF "active" ON "sites"
  FOR EACH ROW WHEN (OLD."active" AND NOT NEW."active")
  EXECUTE FUNCTION sites_keep_facility_site_active();

-- History is append-only (ADR 0006); facilities are not edited in this step and never deleted.
CREATE TRIGGER "facility_type_status_changes_immutable" BEFORE UPDATE OR DELETE ON "facility_type_status_changes"
  FOR EACH ROW EXECUTE FUNCTION ayvo_reject_modification();
CREATE TRIGGER "facility_type_status_changes_no_truncate" BEFORE TRUNCATE ON "facility_type_status_changes"
  FOR EACH STATEMENT EXECUTE FUNCTION ayvo_reject_modification();
CREATE TRIGGER "facilities_immutable" BEFORE UPDATE OR DELETE ON "facilities"
  FOR EACH ROW EXECUTE FUNCTION ayvo_reject_modification();
CREATE TRIGGER "facilities_no_truncate" BEFORE TRUNCATE ON "facilities"
  FOR EACH STATEMENT EXECUTE FUNCTION ayvo_reject_modification();

COMMIT;
