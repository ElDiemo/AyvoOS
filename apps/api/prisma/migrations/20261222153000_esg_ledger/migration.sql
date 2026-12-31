-- ADR 0055. No seed factors, no changes to historical records.
BEGIN;
CREATE TABLE esg_methods (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  version TEXT NOT NULL,
  definition JSONB NOT NULL,
  min_cycles INTEGER NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (min_cycles >= 1)
);
CREATE TABLE esg_factors (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  method_id UUID NOT NULL REFERENCES esg_methods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code TEXT NOT NULL,
  version TEXT NOT NULL,
  unit TEXT NOT NULL,
  kg_per_unit DECIMAL(32,12) NOT NULL,
  source TEXT NOT NULL,
  valid_from TIMESTAMPTZ(3) NOT NULL,
  valid_until TIMESTAMPTZ(3),
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (length(trim(source)) > 0 AND kg_per_unit >= 0 AND valid_until > valid_from)
);
CREATE TABLE esg_baselines (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  method_id UUID NOT NULL REFERENCES esg_methods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  hotel_id UUID NOT NULL REFERENCES hotels(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  version TEXT NOT NULL,
  equivalence TEXT NOT NULL,
  evidence TEXT NOT NULL,
  valid_from TIMESTAMPTZ(3) NOT NULL,
  valid_until TIMESTAMPTZ(3),
  kg_per_litre DECIMAL(32,12) NOT NULL,
  plastic_g_per_litre DECIMAL(32,12) NOT NULL,
  packs_per_litre DECIMAL(32,12) NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (kg_per_litre >= 0 AND plastic_g_per_litre >= 0 AND packs_per_litre >= 0 AND valid_until > valid_from AND length(trim(equivalence)) > 0 AND length(trim(evidence)) > 0)
);
CREATE TABLE esg_activities (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  source_key TEXT NOT NULL,
  occurred_at TIMESTAMPTZ(3) NOT NULL,
  kind TEXT NOT NULL,
  bottle_id UUID REFERENCES bottles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_id UUID REFERENCES bottle_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  pump_id UUID REFERENCES bottle_component_attachments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  shipment_id UUID REFERENCES shipments(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  quantity DECIMAL(32,12) NOT NULL,
  unit TEXT NOT NULL,
  distance_km DECIMAL(32,12),
  payload_kg DECIMAL(32,12),
  capacity_kg DECIMAL(32,12),
  plastic_g DECIMAL(32,12) NOT NULL,
  disposable_packs DECIMAL(32,12) NOT NULL,
  evidence JSONB NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (quantity >= 0 AND plastic_g >= 0 AND disposable_packs >= 0),
  CHECK (kind NOT IN ('outbound','return') OR
    (distance_km IS NOT NULL AND distance_km >= 0 AND payload_kg IS NOT NULL
     AND payload_kg > 0 AND capacity_kg IS NOT NULL AND capacity_kg >= payload_kg)),
  CHECK (kind NOT IN ('bottle','retirement','damage','loss') OR bottle_id IS NOT NULL),
  CHECK (kind NOT IN ('pump','pumpEnd') OR (pump_id IS NOT NULL AND bottle_id IS NOT NULL))
);
CREATE TABLE esg_cycles (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  delivery_id UUID NOT NULL REFERENCES bottle_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  bottle_id UUID NOT NULL REFERENCES bottles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  hotel_id UUID NOT NULL REFERENCES hotels(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  group_key TEXT,
  country TEXT NOT NULL,
  delivered_at TIMESTAMPTZ(3) NOT NULL,
  volume_ml INTEGER NOT NULL,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (volume_ml > 0 AND country ~ '^[A-Z]{2}$')
);
CREATE TABLE esg_closures (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  cycle_id UUID NOT NULL REFERENCES esg_cycles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  event_id UUID NOT NULL REFERENCES bottle_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  closed_at TIMESTAMPTZ(3) NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE esg_assessments (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  method_id UUID NOT NULL REFERENCES esg_methods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  cycle_id UUID NOT NULL REFERENCES esg_cycles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  baseline_id UUID REFERENCES esg_baselines(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision INTEGER NOT NULL,
  missing JSONB NOT NULL,
  exclusions JSONB NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (revision > 0)
);
CREATE TABLE esg_allocations (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  revision INTEGER NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  method_id UUID NOT NULL REFERENCES esg_methods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  activity_id UUID NOT NULL REFERENCES esg_activities(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  cycle_id UUID NOT NULL REFERENCES esg_cycles(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  factor_id UUID REFERENCES esg_factors(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  share DECIMAL(32,12) NOT NULL,
  basis TEXT NOT NULL,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (revision > 0 AND share > 0 AND share <= 1)
);
CREATE TABLE esg_snapshots (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  method_id UUID NOT NULL REFERENCES esg_methods(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  period_start TIMESTAMPTZ(3) NOT NULL,
  period_end TIMESTAMPTZ(3) NOT NULL,
  as_of TIMESTAMPTZ(3) NOT NULL,
  scope JSONB NOT NULL,
  inputs JSONB NOT NULL,
  result JSONB NOT NULL,
  missing JSONB NOT NULL,
  engine TEXT NOT NULL,
  author_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  recorded_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (period_end > period_start)
);
CREATE UNIQUE INDEX esg_methods_version_key ON esg_methods (version);
CREATE UNIQUE INDEX esg_factors_method_id_code_version_key ON esg_factors (method_id,code,version);
CREATE UNIQUE INDEX esg_baselines_method_id_hotel_id_product_id_version_key ON esg_baselines (method_id,hotel_id,product_id,version);
CREATE UNIQUE INDEX esg_activities_source_key_key ON esg_activities (source_key);
CREATE UNIQUE INDEX esg_cycles_delivery_id_key ON esg_cycles (delivery_id);
CREATE UNIQUE INDEX esg_closures_cycle_id_key ON esg_closures (cycle_id);
CREATE UNIQUE INDEX esg_closures_event_id_key ON esg_closures (event_id);
CREATE UNIQUE INDEX esg_assessments_method_id_cycle_id_revision_key ON esg_assessments (method_id,cycle_id,revision);
CREATE UNIQUE INDEX esg_alloc_version_key ON esg_allocations (method_id,activity_id,cycle_id,revision);

CREATE UNIQUE INDEX esg_body_once ON esg_activities (bottle_id) WHERE kind = 'bottle';
CREATE UNIQUE INDEX esg_end_once ON esg_activities (bottle_id) WHERE kind IN ('loss','retirement');
CREATE UNIQUE INDEX esg_pump_once ON esg_activities (pump_id,kind) WHERE kind IN ('pump','pumpEnd');

CREATE FUNCTION esg_deny_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ESG history is immutable';
END $$;
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_methods FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_factors FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_baselines FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_activities FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_cycles FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_closures FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_assessments FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_allocations FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
CREATE TRIGGER esg_freeze BEFORE UPDATE OR DELETE OR TRUNCATE ON esg_snapshots FOR EACH STATEMENT EXECUTE FUNCTION esg_deny_edit();
COMMIT;
