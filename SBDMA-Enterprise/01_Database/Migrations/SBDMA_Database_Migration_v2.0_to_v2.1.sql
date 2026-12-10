-- SBDMA v2.0 -> v2.1 migration patch
-- Apply only to a verified v2.0 database. Test on a restored staging copy first.
-- This patch assumes the v2.0 objects exist exactly as in SBDMA_Database_Schema_v2.sql.
-- Corrective fixes approved by the project owner on 2026-12-10 (Phase 2):
--   * MIG-01: facility_id was part of the v2.0 composite PK and stays NOT NULL
--     after the PK replacement; DROP NOT NULL restores organization-wide
--     assignments (NULL means organization-wide in v2.1).
--   * Constraint-name unification: the revoked_at CHECK is named
--     user_roles_check, matching the clean v2.1 schema exactly.
BEGIN;
ALTER TABLE core.user_roles DROP CONSTRAINT user_roles_pkey;
ALTER TABLE core.user_roles ADD COLUMN id uuid DEFAULT gen_random_uuid();
ALTER TABLE core.user_roles ALTER COLUMN id SET NOT NULL;
ALTER TABLE core.user_roles ADD CONSTRAINT user_roles_pkey PRIMARY KEY(id);
ALTER TABLE core.user_roles ALTER COLUMN facility_id DROP NOT NULL;
ALTER TABLE core.user_roles ADD COLUMN revoked_at timestamptz;
ALTER TABLE core.user_roles ADD CONSTRAINT user_roles_check CHECK (revoked_at IS NULL OR revoked_at >= granted_at);
CREATE UNIQUE INDEX uq_user_roles_scope_active ON core.user_roles(user_id,role_id,COALESCE(facility_id,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE revoked_at IS NULL;
CREATE INDEX ix_user_roles_user_active ON core.user_roles(user_id) WHERE revoked_at IS NULL;


-- =============================================================================
-- v2.1 ADDITIONS: governance, rule versioning, workflow history and integrity
-- =============================================================================

-- Rule catalog: legal citations are stored as references, not hard-coded assumptions.
CREATE TABLE regulatory.rule_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code text NOT NULL UNIQUE,
  domain text NOT NULL,
  title_ar text NOT NULL,
  title_en text,
  description text,
  owner_department text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE regulatory.rule_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES regulatory.rule_definitions(id),
  version_no integer NOT NULL CHECK (version_no > 0),
  rule_status text NOT NULL DEFAULT 'DRAFT'
    CHECK (rule_status IN ('DRAFT','IN_REVIEW','APPROVED','ACTIVE','RETIRED')),
  legal_instrument_type text,
  legal_instrument_title text,
  legal_instrument_no text,
  legal_instrument_date date,
  legal_article_reference text,
  legal_document_id uuid REFERENCES documents.documents(id),
  effective_from date,
  effective_to date,
  decision_authority_role_id uuid REFERENCES core.roles(id),
  evaluation_mode text NOT NULL DEFAULT 'MANUAL_REVIEW'
    CHECK (evaluation_mode IN ('AUTOMATIC','ASSISTED','MANUAL_REVIEW')),
  rule_expression jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_action text NOT NULL DEFAULT 'REVIEW'
    CHECK (failure_action IN ('BLOCK','REVIEW','REQUIRE_ACTION','WARN')),
  approved_by uuid REFERENCES core.app_users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(rule_id, version_no),
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from),
  CHECK (rule_status NOT IN ('APPROVED','ACTIVE') OR
         (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX ix_rule_versions_effective
  ON regulatory.rule_versions(rule_id, rule_status, effective_from, effective_to);

CREATE TABLE regulatory.rule_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  evaluated_by uuid REFERENCES core.app_users(id),
  evaluation_context jsonb NOT NULL DEFAULT '{}'::jsonb,
  overall_outcome text NOT NULL
    CHECK (overall_outcome IN ('ALLOW','BLOCK','REVIEW','REQUIRE_ACTION','WARN')),
  correlation_id text
);
CREATE INDEX ix_rule_evaluations_entity
  ON regulatory.rule_evaluations(entity_schema, entity_table, entity_id, evaluated_at);

CREATE TABLE regulatory.rule_evaluation_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evaluation_id uuid NOT NULL REFERENCES regulatory.rule_evaluations(id),
  rule_version_id uuid NOT NULL REFERENCES regulatory.rule_versions(id),
  outcome text NOT NULL CHECK (outcome IN ('PASS','FAIL','REVIEW','NOT_APPLICABLE')),
  reason_code text,
  explanation text,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(evaluation_id, rule_version_id)
);

-- Workflow templates and immutable transition history.
CREATE TABLE workflow.definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_code text NOT NULL UNIQUE,
  name_ar text NOT NULL,
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  version_no integer NOT NULL DEFAULT 1 CHECK (version_no > 0),
  is_active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workflow_code, version_no)
);

CREATE TABLE workflow.states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_definition_id uuid NOT NULL REFERENCES workflow.definitions(id),
  state_code text NOT NULL,
  state_name_ar text NOT NULL,
  is_initial boolean NOT NULL DEFAULT false,
  is_terminal boolean NOT NULL DEFAULT false,
  UNIQUE(workflow_definition_id, state_code)
);

CREATE TABLE workflow.transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_definition_id uuid NOT NULL REFERENCES workflow.definitions(id),
  from_state_id uuid NOT NULL REFERENCES workflow.states(id),
  to_state_id uuid NOT NULL REFERENCES workflow.states(id),
  transition_code text NOT NULL,
  required_permission_id uuid REFERENCES core.permissions(id),
  required_rule_version_id uuid REFERENCES regulatory.rule_versions(id),
  requires_note boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE(workflow_definition_id, transition_code),
  CHECK (from_state_id <> to_state_id)
);

CREATE TABLE workflow.instances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_definition_id uuid NOT NULL REFERENCES workflow.definitions(id),
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  current_state_id uuid NOT NULL REFERENCES workflow.states(id),
  opened_by uuid REFERENCES core.app_users(id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE(workflow_definition_id, entity_schema, entity_table, entity_id)
);

CREATE TABLE workflow.state_history (
  id bigserial PRIMARY KEY,
  workflow_instance_id uuid NOT NULL REFERENCES workflow.instances(id),
  from_state_id uuid REFERENCES workflow.states(id),
  to_state_id uuid NOT NULL REFERENCES workflow.states(id),
  transition_id uuid REFERENCES workflow.transitions(id),
  changed_by uuid REFERENCES core.app_users(id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reason text,
  rule_evaluation_id uuid REFERENCES regulatory.rule_evaluations(id),
  request_id text
);
CREATE INDEX ix_workflow_history_instance
  ON workflow.state_history(workflow_instance_id, changed_at);

-- Explicit inspection findings, sample custody events and delivery-line receipts.
CREATE TABLE inspection.findings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id uuid NOT NULL REFERENCES inspection.inspections(id),
  finding_code text,
  finding_type text NOT NULL,
  description text NOT NULL,
  severity text CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  legal_reference text,
  evidence_document_id uuid REFERENCES documents.documents(id),
  recorded_by uuid REFERENCES core.app_users(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sampling.custody_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_case_id uuid NOT NULL REFERENCES sampling.sample_cases(id),
  event_type text NOT NULL CHECK (event_type IN
    ('COLLECTED','SEALED','HANDED_OVER','RECEIVED','OPENED','STORED','DISPATCHED','RETURNED')),
  event_at timestamptz NOT NULL DEFAULT now(),
  from_facility_id uuid REFERENCES core.facilities(id),
  to_facility_id uuid REFERENCES core.facilities(id),
  actor_user_id uuid REFERENCES core.app_users(id),
  seal_no text,
  condition_description text,
  document_id uuid REFERENCES documents.documents(id),
  notes text
);
CREATE INDEX ix_sample_custody_time
  ON sampling.custody_events(sample_case_id, event_at);

CREATE TABLE transport.receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES transport.receipts(id),
  permit_line_id uuid NOT NULL REFERENCES transport.permit_lines(id),
  received_quantity numeric(18,3) NOT NULL CHECK (received_quantity >= 0),
  condition_status text,
  discrepancy_reason text,
  UNIQUE(receipt_id, permit_line_id)
);

-- Strengthen common data integrity and source traceability.
ALTER TABLE mdm.product_registrations
  ADD COLUMN IF NOT EXISTS source_last_modified_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_record_id text,
  ADD COLUMN IF NOT EXISTS source_payload_hash text,
  ADD COLUMN IF NOT EXISTS source_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS uq_registration_source_record
  ON mdm.product_registrations(source_system, source_record_id)
  WHERE source_record_id IS NOT NULL;

ALTER TABLE integration.import_batches
  ADD COLUMN IF NOT EXISTS finished_at timestamptz,
  ADD COLUMN IF NOT EXISTS validation_version text,
  ADD COLUMN IF NOT EXISTS error_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT ck_import_batch_row_accounting
  CHECK (valid_rows + error_rows + skipped_rows <= total_rows);

ALTER TABLE integration.staging_records
  ADD COLUMN IF NOT EXISTS source_payload_hash text,
  ADD COLUMN IF NOT EXISTS target_entity_id uuid,
  ADD COLUMN IF NOT EXISTS committed_at timestamptz;

CREATE INDEX IF NOT EXISTS ix_staging_batch_source
  ON integration.staging_records(batch_id, entity_type, source_key);

ALTER TABLE logistics.shipment_lines
  ADD CONSTRAINT ck_shipment_accepted_not_over_declared
  CHECK (accepted_quantity IS NULL OR accepted_quantity <= declared_quantity);

ALTER TABLE logistics.inventory_ledger
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS posted_by_service text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_ledger_idempotency
  ON logistics.inventory_ledger(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE transport.permit_lines
  ADD CONSTRAINT ck_permit_reserved_not_over_requested
  CHECK (reserved_quantity <= requested_quantity);

ALTER TABLE recall.case_lots
  ADD CONSTRAINT ck_recall_recovered_not_over_target
  CHECK (target_quantity IS NULL OR recovered_quantity <= target_quantity),
  ADD CONSTRAINT ck_recall_destroyed_not_over_recovered
  CHECK (destroyed_quantity <= recovered_quantity);

-- Do not allow approved laboratory results to be silently altered or deleted.
CREATE OR REPLACE FUNCTION laboratory.guard_approved_result()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'Approved laboratory results cannot be deleted; create a superseding version';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.approved_at IS NOT NULL THEN
    IF (to_jsonb(NEW) - 'is_locked') IS DISTINCT FROM (to_jsonb(OLD) - 'is_locked') THEN
      RAISE EXCEPTION 'Approved laboratory results are immutable; create a superseding version';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_guard_approved_lab_result
  BEFORE UPDATE OR DELETE ON laboratory.test_results
  FOR EACH ROW EXECUTE FUNCTION laboratory.guard_approved_result();

-- Audit actor context is supplied by the trusted server inside each transaction:
-- SET LOCAL app.user_id = '<authenticated-user-uuid>';
-- Never accept this setting directly from an untrusted browser/client.
CREATE OR REPLACE FUNCTION audit.current_actor_id()
RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE v text;
BEGIN
  v := NULLIF(current_setting('app.user_id', true), '');
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN v::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION audit.capture_row_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
  v_request_id text;
BEGIN
  v_request_id := NULLIF(current_setting('app.request_id', true), '');
  IF TG_OP = 'DELETE' THEN
    BEGIN v_id := (to_jsonb(OLD)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(actor_user_id, action, entity_schema, entity_table, entity_id,
                             request_id, before_data)
    VALUES (audit.current_actor_id(), 'DELETE', TG_TABLE_SCHEMA, TG_TABLE_NAME,
            v_id, v_request_id, to_jsonb(OLD));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    BEGIN v_id := (to_jsonb(NEW)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(actor_user_id, action, entity_schema, entity_table, entity_id,
                             request_id, before_data, after_data)
    VALUES (audit.current_actor_id(), 'UPDATE', TG_TABLE_SCHEMA, TG_TABLE_NAME,
            v_id, v_request_id, to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSE
    BEGIN v_id := (to_jsonb(NEW)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(actor_user_id, action, entity_schema, entity_table, entity_id,
                             request_id, after_data)
    VALUES (audit.current_actor_id(), 'INSERT', TG_TABLE_SCHEMA, TG_TABLE_NAME,
            v_id, v_request_id, to_jsonb(NEW));
    RETURN NEW;
  END IF;
END $$;

-- Add audit coverage to high-value operational entities.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('mdm','product_ingredients'),('mdm','registration_history'),
      ('documents','documents'),('documents','document_versions'),
      ('documents','certificates'),('regulatory','decisions'),
      ('regulatory','restrictions'),('regulatory','rule_definitions'),
      ('regulatory','rule_versions'),('logistics','shipments'),
      ('logistics','shipment_lines'),('logistics','lots'),
      ('logistics','inventory_accounts'),('logistics','inventory_ledger'),
      ('sampling','sample_cases'),('sampling','custody_events'),
      ('laboratory','test_orders'),('laboratory','test_results'),
      ('transport','permits'),('transport','permit_lines'),
      ('transport','receipts'),('inspection','inspections'),
      ('inspection','findings'),('inspection','violations'),
      ('inspection','corrective_actions'),('recall','cases'),
      ('recall','case_lots'),('complaints','cases'),
      ('workflow','instances'),('workflow','state_history'),
      ('workflow','approvals')
    ) AS t(sch, tbl)
  LOOP
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change()',
                   'trg_'||r.tbl||'_audit', r.sch, r.tbl);
  END LOOP;
END $$;

-- Useful indexes for operational queues and expiry monitoring.
CREATE INDEX IF NOT EXISTS ix_shipments_status_arrival
  ON logistics.shipments(status, arrival_date);
CREATE INDEX IF NOT EXISTS ix_lots_expiry
  ON logistics.lots(expiry_date) WHERE expiry_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_inspections_status_planned
  ON inspection.inspections(status, planned_at);
CREATE INDEX IF NOT EXISTS ix_lab_orders_status_received
  ON laboratory.test_orders(status, received_at);
CREATE INDEX IF NOT EXISTS ix_permits_status_requested
  ON transport.permits(status, requested_at);
CREATE INDEX IF NOT EXISTS ix_complaints_status_priority
  ON complaints.cases(status, priority, received_at);


COMMIT;
-- Important: the full v2.1 file contains the complete schema bootstrap. This patch
-- is a delta aid, not a substitute for validating the actual v2.0 database state.
