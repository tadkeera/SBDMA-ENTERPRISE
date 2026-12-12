-- =============================================================================
-- SBDMA Phase 12 - Import / Export Management
-- File: SBDMA_Phase12_Import_Export_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database (sbdma_test)
-- Apply AFTER:
--   SBDMA_Database_Schema_v2.1.sql
--   SBDMA_Local_Authentication_Schema_v1.0.sql
--   SBDMA_Authorization_Engine_v1.0.sql (+ AUTHZ06 corrective)
--   SBDMA_Phase8_Matrix_SoD_Activation_v1.0.sql
--   SBDMA_Phase11_Delegation_v1.0.sql
--
-- Owner direction (2026-12-12): start with Import/Export, then Registration.
--
-- Scope implemented here:
--   * import.requests, permits, shipment_documents, customs_declarations,
--     arrivals, consignment_inspections, quantity_reconciliations,
--     regulatory_releases and status_history.
--   * Direction IMPORT / EXPORT on requests, permits and releases.
--   * Importer master data is intentionally reused from mdm.importers; no
--     duplicate importer_profiles table is created.
--   * Append-only status history + audit triggers on mutable tables.
--   * Grants for the runtime role sbdma_app, including the idempotency table
--     required by engine.begin_idempotent / complete_idempotent.
--   * Provisional workflow ownership: SECTION_HEAD reviews import requests,
--     DEPT_DIRECTOR approves them. This assignment is an owner-approved
--     initial option pending formal matrix review; it is documented in the
--     Phase 12 report and does not change the approved matrix version.
--   * Three blocking SoD rules: creator != reviewer, reviewer != approver,
--     creator != approver (same request entity).
--
-- Idempotent: safe to re-run. No destructive changes.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS import;

COMMENT ON SCHEMA import IS
  'Phase 12: Import/Export lifecycle (requests, permits, documents, customs, arrivals, inspections, reconciliations, releases, history). Importer master data remains in mdm.importers.';

-- ---------------------------------------------------------------------------
-- 1) Import / Export requests
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no text NOT NULL UNIQUE,
  direction text NOT NULL DEFAULT 'IMPORT'
    CHECK (direction IN ('IMPORT', 'EXPORT')),
  importer_id uuid NOT NULL REFERENCES mdm.importers(id),
  request_type text NOT NULL DEFAULT 'STANDARD'
    CHECK (request_type IN ('STANDARD', 'URGENT', 'TEMPORARY', 'RE_EXPORT')),
  origin_country_code char(3) REFERENCES ref.countries(country_code),
  supplier_name text,
  invoice_no text,
  invoice_date date,
  currency char(3),
  total_value numeric(18,2)
    CHECK (total_value IS NULL OR total_value >= 0),
  port_of_entry text,
  expected_arrival_date date,
  justification text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN (
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED',
      'PERMIT_ISSUED', 'ARRIVED', 'INSPECTED', 'RELEASED', 'CLOSED',
      'CANCELLED'
    )),
  submitted_at timestamptz,
  submitted_by uuid REFERENCES core.app_users(id),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES core.app_users(id),
  review_notes text,
  approved_at timestamptz,
  approved_by uuid REFERENCES core.app_users(id),
  approval_reason text,
  rejected_at timestamptz,
  rejected_by uuid REFERENCES core.app_users(id),
  rejection_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES core.app_users(id),
  cancel_reason text,
  closed_at timestamptz,
  closed_by uuid REFERENCES core.app_users(id),
  deleted_at timestamptz,
  deleted_by uuid REFERENCES core.app_users(id),
  created_by uuid NOT NULL REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Forward-compatible correction for the first applied draft (char(2) -> char(3)).
ALTER TABLE import.requests
  ALTER COLUMN origin_country_code TYPE char(3);

CREATE INDEX IF NOT EXISTS import_requests_status_idx
  ON import.requests (status);
CREATE INDEX IF NOT EXISTS import_requests_importer_idx
  ON import.requests (importer_id);
CREATE INDEX IF NOT EXISTS import_requests_direction_idx
  ON import.requests (direction);
CREATE INDEX IF NOT EXISTS import_requests_created_at_idx
  ON import.requests (created_at DESC);

COMMENT ON TABLE import.requests IS
  'Phase 12: import/export request header. Direction distinguishes IMPORT from EXPORT.';

-- ---------------------------------------------------------------------------
-- 2) Permits
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.permits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permit_no text NOT NULL UNIQUE,
  request_id uuid NOT NULL REFERENCES import.requests(id),
  direction text NOT NULL
    CHECK (direction IN ('IMPORT', 'EXPORT')),
  permit_type text NOT NULL DEFAULT 'IMPORT_PERMIT'
    CHECK (permit_type IN (
      'IMPORT_PERMIT', 'EXPORT_PERMIT', 'RE_EXPORT_PERMIT', 'TEMPORARY_RELEASE'
    )),
  status text NOT NULL DEFAULT 'ISSUED'
    CHECK (status IN ('ISSUED', 'USED', 'REVOKED', 'EXPIRED')),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  conditions text,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  issued_by uuid NOT NULL REFERENCES core.app_users(id),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES core.app_users(id),
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT import_permits_valid_window CHECK (valid_to >= valid_from)
);

CREATE INDEX IF NOT EXISTS import_permits_request_idx
  ON import.permits (request_id);
CREATE INDEX IF NOT EXISTS import_permits_status_idx
  ON import.permits (status);
CREATE INDEX IF NOT EXISTS import_permits_valid_to_idx
  ON import.permits (valid_to);

-- Only one active permit per request. Revoked/expired permits remain auditable.
CREATE UNIQUE INDEX IF NOT EXISTS import_permits_one_active_per_request
  ON import.permits (request_id)
  WHERE status IN ('ISSUED', 'USED');

COMMENT ON TABLE import.permits IS
  'Phase 12: regulatory import/export permit issued against an approved request.';

-- ---------------------------------------------------------------------------
-- 3) Shipment documents (linked to documents.documents)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.shipment_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  permit_id uuid REFERENCES import.permits(id),
  document_id uuid NOT NULL REFERENCES documents.documents(id),
  document_type_code text REFERENCES documents.document_types(document_type_code),
  document_no text,
  issuer text,
  issue_date date,
  expiry_date date,
  verification_status text NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_at timestamptz,
  verified_by uuid REFERENCES core.app_users(id),
  verification_notes text,
  created_by uuid NOT NULL REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (request_id, document_id)
);

CREATE INDEX IF NOT EXISTS import_shipment_documents_request_idx
  ON import.shipment_documents (request_id);
CREATE INDEX IF NOT EXISTS import_shipment_documents_permit_idx
  ON import.shipment_documents (permit_id);
CREATE INDEX IF NOT EXISTS import_shipment_documents_status_idx
  ON import.shipment_documents (verification_status);

COMMENT ON TABLE import.shipment_documents IS
  'Phase 12: shipment document metadata; file bytes and versions stay in documents.*.';

-- ---------------------------------------------------------------------------
-- 4) Customs declarations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.customs_declarations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  declaration_no text NOT NULL UNIQUE,
  declaration_date date NOT NULL,
  customs_office text,
  declared_value numeric(18,2)
    CHECK (declared_value IS NULL OR declared_value >= 0),
  currency char(3),
  status text NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'ACCEPTED', 'REJECTED')),
  accepted_at timestamptz,
  notes text,
  created_by uuid NOT NULL REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS import_customs_declarations_request_idx
  ON import.customs_declarations (request_id);

COMMENT ON TABLE import.customs_declarations IS
  'Phase 12: customs declaration recorded for an import/export request.';

-- ---------------------------------------------------------------------------
-- 5) Arrivals
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.arrivals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  arrival_no text NOT NULL UNIQUE,
  arrival_date date NOT NULL,
  port_of_entry text,
  carrier_name text,
  vehicle_reference text,
  seal_no text,
  status text NOT NULL DEFAULT 'ARRIVED'
    CHECK (status IN ('ARRIVED', 'INSPECTION', 'RELEASED', 'CANCELLED')),
  arrived_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  arrived_by uuid NOT NULL REFERENCES core.app_users(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS import_arrivals_request_idx
  ON import.arrivals (request_id);
CREATE INDEX IF NOT EXISTS import_arrivals_date_idx
  ON import.arrivals (arrival_date DESC);

COMMENT ON TABLE import.arrivals IS
  'Phase 12: physical arrival of an import consignment at a port of entry.';

-- ---------------------------------------------------------------------------
-- 6) Consignment inspections
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.consignment_inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  arrival_id uuid REFERENCES import.arrivals(id),
  inspection_id uuid REFERENCES inspection.inspections(id),
  inspection_type text NOT NULL DEFAULT 'CONSIGNMENT',
  outcome text NOT NULL
    CHECK (outcome IN ('PASSED', 'FAILED', 'CONDITIONAL')),
  findings text,
  inspected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  inspected_by uuid NOT NULL REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS import_consignment_inspections_request_idx
  ON import.consignment_inspections (request_id);
CREATE INDEX IF NOT EXISTS import_consignment_inspections_inspection_idx
  ON import.consignment_inspections (inspection_id);

COMMENT ON TABLE import.consignment_inspections IS
  'Phase 12: inspection outcome for a consignment, optionally linked to inspection.inspections.';

-- ---------------------------------------------------------------------------
-- 7) Quantity reconciliations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.quantity_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  arrival_id uuid REFERENCES import.arrivals(id),
  declared_quantity numeric(18,3) NOT NULL CHECK (declared_quantity >= 0),
  arrived_quantity numeric(18,3) NOT NULL CHECK (arrived_quantity >= 0),
  released_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (released_quantity >= 0),
  difference_quantity numeric(18,3)
    GENERATED ALWAYS AS (arrived_quantity - declared_quantity) STORED,
  unit_code text REFERENCES ref.units(unit_code),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'BALANCED', 'DISCREPANCY')),
  reconciled_at timestamptz,
  reconciled_by uuid REFERENCES core.app_users(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT import_reconciliations_released_not_above_arrived
    CHECK (released_quantity <= arrived_quantity)
);

CREATE INDEX IF NOT EXISTS import_reconciliations_request_idx
  ON import.quantity_reconciliations (request_id);
CREATE INDEX IF NOT EXISTS import_reconciliations_status_idx
  ON import.quantity_reconciliations (status);

COMMENT ON TABLE import.quantity_reconciliations IS
  'Phase 12: declared vs arrived vs released quantities; difference is generated.';

-- ---------------------------------------------------------------------------
-- 8) Regulatory releases
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.regulatory_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES import.requests(id),
  release_no text NOT NULL UNIQUE,
  direction text NOT NULL
    CHECK (direction IN ('IMPORT', 'EXPORT')),
  decision text NOT NULL
    CHECK (decision IN ('APPROVED', 'REJECTED', 'CONDITIONAL')),
  conditions text,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'REJECTED', 'REVOKED', 'EXPIRED')),
  released_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  released_by uuid NOT NULL REFERENCES core.app_users(id),
  valid_until date,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES core.app_users(id),
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS import_releases_request_idx
  ON import.regulatory_releases (request_id);
CREATE INDEX IF NOT EXISTS import_releases_status_idx
  ON import.regulatory_releases (status);

-- One active release decision per request.
CREATE UNIQUE INDEX IF NOT EXISTS import_releases_one_active_per_request
  ON import.regulatory_releases (request_id)
  WHERE status = 'ACTIVE';

COMMENT ON TABLE import.regulatory_releases IS
  'Phase 12: regulatory release decision (IMPORT/EXPORT) with conditions and validity.';

-- ---------------------------------------------------------------------------
-- 9) Status history (append-only business lifecycle trail)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import.status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL
    CHECK (entity_type IN (
      'REQUEST', 'PERMIT', 'SHIPMENT_DOCUMENT', 'CUSTOMS_DECLARATION',
      'ARRIVAL', 'CONSIGNMENT_INSPECTION', 'QUANTITY_RECONCILIATION',
      'REGULATORY_RELEASE'
    )),
  entity_id uuid NOT NULL,
  import_request_id uuid REFERENCES import.requests(id),
  from_status text,
  to_status text,
  action text NOT NULL,
  reason text,
  actor_user_id uuid REFERENCES core.app_users(id),
  http_request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS import_status_history_entity_idx
  ON import.status_history (entity_type, entity_id, occurred_at);
CREATE INDEX IF NOT EXISTS import_status_history_request_idx
  ON import.status_history (import_request_id, occurred_at);

COMMENT ON TABLE import.status_history IS
  'Phase 12: append-only business status trail. Updates and deletes are rejected by trigger.';

-- ---------------------------------------------------------------------------
-- 10) updated_at + audit triggers
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('requests'),
      ('permits'),
      ('shipment_documents'),
      ('customs_declarations'),
      ('arrivals'),
      ('consignment_inspections'),
      ('quantity_reconciliations'),
      ('regulatory_releases')
    ) AS v(table_name)
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON import.%1$I',
      r.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON import.%1$I
         FOR EACH ROW EXECUTE FUNCTION core.set_updated_at()',
      r.table_name
    );
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_audit ON import.%1$I',
      r.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_audit
         AFTER INSERT OR UPDATE OR DELETE ON import.%1$I
         FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change()',
      r.table_name
    );
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_import_status_history_append_only ON import.status_history;
CREATE TRIGGER trg_import_status_history_append_only
  BEFORE UPDATE OR DELETE ON import.status_history
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();

-- ---------------------------------------------------------------------------
-- 11) Document types used by the shipment-documents screen
-- ---------------------------------------------------------------------------
INSERT INTO documents.document_types(document_type_code, name_ar, name_en) VALUES
  ('COMMERCIAL_INVOICE', 'فاتورة تجارية', 'Commercial invoice'),
  ('PACKING_LIST', 'قائمة تعبئة', 'Packing list'),
  ('BILL_OF_LADING', 'بوليصة شحن', 'Bill of lading'),
  ('CERTIFICATE_OF_ORIGIN', 'شهادة منشأ', 'Certificate of origin'),
  ('CUSTOMS_DECLARATION', 'إقرار جمركي', 'Customs declaration'),
  ('IMPORT_PERMIT', 'تصريح استيراد', 'Import permit'),
  ('EXPORT_PERMIT', 'تصريح تصدير', 'Export permit'),
  ('PRODUCT_REGISTRATION', 'شهادة تسجيل منتج', 'Product registration certificate'),
  ('ANALYSIS_CERTIFICATE', 'شهادة تحليل', 'Certificate of analysis'),
  ('INSURANCE_CERTIFICATE', 'شهادة تأمين', 'Insurance certificate')
ON CONFLICT (document_type_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 12) Runtime grants
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA import TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA import TO sbdma_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA import TO sbdma_app;
-- status_history is append-only: remove the blanket UPDATE and never grant DELETE.
REVOKE UPDATE, DELETE ON import.status_history FROM sbdma_app;

-- The import command service calls engine.begin_idempotent/complete_idempotent
-- directly inside the actor transaction. Those functions are not SECURITY
-- DEFINER, so the runtime role needs the idempotency table write privileges.
GRANT INSERT, UPDATE ON engine.idempotency_keys TO sbdma_app;

-- Shipment-document creation reuses documents.*; the link table has a serial
-- sequence that the runtime role must also be able to advance.
GRANT INSERT ON documents.documents TO sbdma_app;
GRANT INSERT ON documents.document_versions TO sbdma_app;
GRANT INSERT ON documents.document_links TO sbdma_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA documents TO sbdma_app;

-- ---------------------------------------------------------------------------
-- 13) Permission descriptions and provisional role mapping
-- ---------------------------------------------------------------------------
UPDATE core.permissions SET description = 'Phase 12: view import/export requests, permits and shipment documents'
 WHERE permission_code = 'import.view';
UPDATE core.permissions SET description = 'Phase 12: create import/export requests and shipment documents'
 WHERE permission_code = 'import.create';
UPDATE core.permissions SET description = 'Phase 12: update draft requests, customs, arrivals and importer contact data'
 WHERE permission_code = 'import.update';
UPDATE core.permissions SET description = 'Phase 12: submit an import/export request for review'
 WHERE permission_code = 'import.submit';
UPDATE core.permissions SET description = 'Phase 12: review a submitted request, consignment inspection and document verification'
 WHERE permission_code = 'import.review';
UPDATE core.permissions SET description = 'Phase 12: approve/reject requests, issue/revoke permits and record regulatory releases'
 WHERE permission_code = 'import.approve';
UPDATE core.permissions SET description = 'Phase 12: soft-delete a DRAFT/CANCELLED request (administrative recovery)'
 WHERE permission_code = 'import.delete';

-- Provisional owner-approved initial option: SECTION_HEAD reviews, DEPT_DIRECTOR
-- approves. This is not a change to Matrix v1.0; it is a Phase 12 operational
-- assignment to be confirmed in the next matrix revision.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('SECTION_HEAD', 'import.view'),
    ('SECTION_HEAD', 'import.review'),
    ('DEPT_DIRECTOR', 'import.view'),
    ('DEPT_DIRECTOR', 'import.approve'),
    ('SYS_ADMIN', 'import.view'),
    ('SYS_ADMIN', 'import.delete')
  ) AS v(role_code, permission_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN core.permissions p ON p.permission_code = v.permission_code
ON CONFLICT DO NOTHING;

-- Reviewer/approver screens (display-only; API authorization is enforced again).
INSERT INTO security.role_screens(role_id, screen_code)
SELECT r.id, v.screen_code
  FROM (VALUES
    ('SECTION_HEAD', 'import.requests'),
    ('SECTION_HEAD', 'import.permits'),
    ('DEPT_DIRECTOR', 'import.requests'),
    ('DEPT_DIRECTOR', 'import.permits'),
    ('SYS_ADMIN', 'import.requests')
  ) AS v(role_code, screen_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN security.screens s ON s.screen_code = v.screen_code
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 14) Separation of duties for Import/Export
-- ---------------------------------------------------------------------------
INSERT INTO security.sod_rules(
  rule_code, rule_name_ar, rule_name_en,
  first_permission_code, second_permission_code,
  applies_to_same_entity, is_blocking, is_active,
  legal_reference, rationale, effective_from
) VALUES
  (
    'SOD-IMP-CREATE-REVIEW',
    'إنشاء طلب استيراد/تصدير ومراجعته',
    'Create and review the same import/export request',
    'import.create', 'import.review',
    true, true, true, NULL,
    'Phase 12: the requester may not review their own import/export request.',
    CURRENT_DATE
  ),
  (
    'SOD-IMP-REVIEW-APPROVE',
    'مراجعة طلب استيراد/تصدير واعتماده',
    'Review and approve the same import/export request',
    'import.review', 'import.approve',
    true, true, true, NULL,
    'Phase 12: the reviewer may not approve the same import/export request.',
    CURRENT_DATE
  ),
  (
    'SOD-IMP-CREATE-APPROVE',
    'إنشاء طلب استيراد/تصدير واعتماده',
    'Create and approve the same import/export request',
    'import.create', 'import.approve',
    true, true, true, NULL,
    'Phase 12: the requester may not approve the same import/export request even if review was skipped.',
    CURRENT_DATE
  )
ON CONFLICT (rule_code) DO UPDATE SET
  rule_name_ar = EXCLUDED.rule_name_ar,
  rule_name_en = EXCLUDED.rule_name_en,
  first_permission_code = EXCLUDED.first_permission_code,
  second_permission_code = EXCLUDED.second_permission_code,
  applies_to_same_entity = EXCLUDED.applies_to_same_entity,
  is_blocking = EXCLUDED.is_blocking,
  is_active = EXCLUDED.is_active,
  rationale = EXCLUDED.rationale,
  effective_from = COALESCE(security.sod_rules.effective_from, EXCLUDED.effective_from),
  updated_at = clock_timestamp();

-- ---------------------------------------------------------------------------
-- 15) Fail-closed verification
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tables integer;
  v_perms integer;
  v_sod integer;
  v_reviewers integer;
  v_approvers integer;
  v_types integer;
  v_idempotency_write boolean;
BEGIN
  SELECT count(*) INTO v_tables
    FROM information_schema.tables
   WHERE table_schema = 'import'
     AND table_name IN (
       'requests', 'permits', 'shipment_documents', 'customs_declarations',
       'arrivals', 'consignment_inspections', 'quantity_reconciliations',
       'regulatory_releases', 'status_history'
     );
  IF v_tables <> 9 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_TABLE_COUNT_MISMATCH (expected=9 actual=%)', v_tables;
  END IF;

  SELECT count(*) INTO v_perms
    FROM core.permissions
   WHERE permission_code IN (
     'import.view', 'import.create', 'import.update', 'import.submit',
     'import.review', 'import.approve', 'import.delete'
   );
  IF v_perms <> 7 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_PERMISSION_COUNT_MISMATCH (expected=7 actual=%)', v_perms;
  END IF;

  SELECT count(*) INTO v_sod
    FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-IMP-CREATE-REVIEW', 'SOD-IMP-REVIEW-APPROVE', 'SOD-IMP-CREATE-APPROVE'
   )
     AND is_active
     AND is_blocking
     AND applies_to_same_entity;
  IF v_sod <> 3 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_SOD_RULE_COUNT_MISMATCH (expected=3 actual=%)', v_sod;
  END IF;

  SELECT count(*) INTO v_reviewers
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'SECTION_HEAD'
     AND p.permission_code IN ('import.view', 'import.review');
  IF v_reviewers <> 2 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_REVIEWER_ROLE_MAPPING_MISSING (actual=%)', v_reviewers;
  END IF;

  SELECT count(*) INTO v_approvers
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'DEPT_DIRECTOR'
     AND p.permission_code IN ('import.view', 'import.approve');
  IF v_approvers <> 2 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_APPROVER_ROLE_MAPPING_MISSING (actual=%)', v_approvers;
  END IF;

  SELECT count(*) INTO v_types
    FROM documents.document_types
   WHERE document_type_code IN (
     'COMMERCIAL_INVOICE', 'PACKING_LIST', 'BILL_OF_LADING',
     'CERTIFICATE_OF_ORIGIN', 'CUSTOMS_DECLARATION', 'IMPORT_PERMIT',
     'EXPORT_PERMIT', 'PRODUCT_REGISTRATION', 'ANALYSIS_CERTIFICATE',
     'INSURANCE_CERTIFICATE'
   );
  IF v_types <> 10 THEN
    RAISE EXCEPTION 'PHASE12_IMPORT_DOCUMENT_TYPES_MISSING (expected=10 actual=%)', v_types;
  END IF;

  SELECT has_table_privilege('sbdma_app', 'engine.idempotency_keys', 'INSERT')
     AND has_table_privilege('sbdma_app', 'engine.idempotency_keys', 'UPDATE')
    INTO v_idempotency_write;
  IF NOT v_idempotency_write THEN
    RAISE EXCEPTION 'PHASE12_IDEMPOTENCY_WRITE_GRANT_MISSING';
  END IF;

  RAISE NOTICE 'PHASE12_IMPORT_EXPORT_READY: % tables, % permissions, % active SoD rules, document types=%, idempotency write granted',
    v_tables, v_perms, v_sod, v_types;
END $$;

COMMIT;
