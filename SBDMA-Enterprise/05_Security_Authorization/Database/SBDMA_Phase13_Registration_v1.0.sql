-- =============================================================================
-- SBDMA Phase 13 - Pharmaceutical Registration Management
-- File: SBDMA_Phase13_Registration_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database (sbdma_test)
-- Apply AFTER:
--   * All master-data / SIAMED mirror migrations (mdm.products,
--     mdm.manufacturers, mdm.importers, documents.*)
--   * Phase 12 migration (shared engine.idempotency_keys grants pattern)
--
-- Owner direction (2026-12-12): after closing Phase 12 (Import/Export),
-- start Registration as the next vertical slice.
--
-- Scope implemented here:
--   * registration.applications, application_documents, technical_reviews,
--     decisions, certificates and status_history.
--   * Application types NEW / RENEWAL / VARIATION. RENEWAL and VARIATION
--     must reference a previous application (previous_application_id).
--   * Product/manufacturer/importer master data is REUSED from mdm.*;
--     mdm.product_registrations remains the read-only SIAMED mirror and is
--     deliberately not used as the workflow table. A locally issued
--     registration certificate is recorded in registration.certificates.
--   * Append-only status history + audit triggers on mutable tables.
--   * Grants for the runtime role sbdma_app, including the idempotency
--     table required by engine.begin_idempotent / complete_idempotent.
--   * The seven registration.* permissions already exist in the matrix
--     seed; this migration ensures them and the provisional role mapping:
--     REGISTRATION_OFFICER creates/submits/updates, SECTION_HEAD reviews,
--     DEPT_DIRECTOR approves, SYS_ADMIN may soft-delete (administrative
--     recovery). The reviewer/approver assignment is an owner-approved
--     initial option pending formal matrix review (same basis as Phase 12);
--     it does not change Matrix v1.0.
--   * Separation of duties: SOD-REG-CREATE-REVIEW,
--     SOD-REG-CREATE-APPROVE (already seeded), SOD-REG-REVIEW-APPROVE.
--   * Eight registration document types seeded into documents.document_types.
--
-- Idempotent: safe to re-run. All DDL uses IF NOT EXISTS / ON CONFLICT.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS registration;

COMMENT ON SCHEMA registration IS
  'Phase 13: pharmaceutical registration applications lifecycle (applications, documents, technical reviews, decisions, certificates, history). Product master data remains in mdm.*; mdm.product_registrations remains the SIAMED mirror.';

-- ---------------------------------------------------------------------------
-- 1) Registration applications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_no text NOT NULL UNIQUE,
  application_type text NOT NULL DEFAULT 'NEW'
    CHECK (application_type IN ('NEW', 'RENEWAL', 'VARIATION')),
  priority text NOT NULL DEFAULT 'NORMAL'
    CHECK (priority IN ('NORMAL', 'URGENT')),
  product_id uuid NOT NULL REFERENCES mdm.products(id),
  manufacturer_id uuid REFERENCES mdm.manufacturers(id),
  importer_id uuid REFERENCES mdm.importers(id),
  mah_name text,
  applicant_name text,
  previous_application_id uuid REFERENCES registration.applications(id),
  requested_validity_years integer
    CHECK (requested_validity_years IS NULL
       OR (requested_validity_years >= 1 AND requested_validity_years <= 10)),
  justification text,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN (
      'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REGISTERED',
      'CLOSED', 'REJECTED', 'CANCELLED'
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
  created_by uuid NOT NULL REFERENCES core.app_users(id),
  deleted_at timestamptz,
  deleted_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT registration_applications_previous_required
    CHECK (application_type = 'NEW' OR previous_application_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS registration_applications_status_idx
  ON registration.applications (status);
CREATE INDEX IF NOT EXISTS registration_applications_type_idx
  ON registration.applications (application_type);
CREATE INDEX IF NOT EXISTS registration_applications_product_idx
  ON registration.applications (product_id);
CREATE INDEX IF NOT EXISTS registration_applications_created_at_idx
  ON registration.applications (created_at DESC);

COMMENT ON TABLE registration.applications IS
  'Phase 13: pharmaceutical registration application header (NEW/RENEWAL/VARIATION).';

-- ---------------------------------------------------------------------------
-- 2) Application documents (linked to documents.*)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES registration.applications(id),
  certificate_id uuid,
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
  CONSTRAINT registration_application_documents_unique_doc
    UNIQUE (application_id, document_id)
);

CREATE INDEX IF NOT EXISTS registration_application_documents_application_idx
  ON registration.application_documents (application_id);
CREATE INDEX IF NOT EXISTS registration_application_documents_status_idx
  ON registration.application_documents (verification_status);

COMMENT ON TABLE registration.application_documents IS
  'Phase 13: dossier/evidence documents attached to a registration application.';

-- ---------------------------------------------------------------------------
-- 3) Technical reviews
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.technical_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES registration.applications(id),
  outcome text NOT NULL
    CHECK (outcome IN ('RECOMMENDED', 'NOT_RECOMMENDED', 'CONDITIONAL')),
  findings text,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reviewed_by uuid NOT NULL REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS registration_technical_reviews_application_idx
  ON registration.technical_reviews (application_id);

COMMENT ON TABLE registration.technical_reviews IS
  'Phase 13: technical assessment outcome recorded during UNDER_REVIEW.';

-- ---------------------------------------------------------------------------
-- 4) Regulatory decisions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES registration.applications(id),
  decision_no text NOT NULL UNIQUE,
  decision text NOT NULL
    CHECK (decision IN ('APPROVED', 'REJECTED', 'CONDITIONAL')),
  conditions text,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'REJECTED', 'SUPERSEDED')),
  valid_until date,
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by uuid NOT NULL REFERENCES core.app_users(id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS registration_decisions_application_idx
  ON registration.decisions (application_id);
CREATE INDEX IF NOT EXISTS registration_decisions_status_idx
  ON registration.decisions (status);

-- One active (positive) decision per application.
CREATE UNIQUE INDEX IF NOT EXISTS registration_decisions_one_active_per_application
  ON registration.decisions (application_id)
  WHERE status = 'ACTIVE';

COMMENT ON TABLE registration.decisions IS
  'Phase 13: regulatory decision recorded by approve/reject commands.';

-- ---------------------------------------------------------------------------
-- 5) Registration certificates
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_no text NOT NULL UNIQUE,
  application_id uuid NOT NULL REFERENCES registration.applications(id),
  decision_id uuid REFERENCES registration.decisions(id),
  status text NOT NULL DEFAULT 'ISSUED'
    CHECK (status IN ('ISSUED', 'EXPIRED', 'REVOKED')),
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
  CONSTRAINT registration_certificates_valid_window CHECK (valid_to >= valid_from)
);

CREATE INDEX IF NOT EXISTS registration_certificates_application_idx
  ON registration.certificates (application_id);
CREATE INDEX IF NOT EXISTS registration_certificates_status_idx
  ON registration.certificates (status);
CREATE INDEX IF NOT EXISTS registration_certificates_valid_to_idx
  ON registration.certificates (valid_to);

-- Only one issued certificate per application. Revoked/expired remain auditable.
CREATE UNIQUE INDEX IF NOT EXISTS registration_certificates_one_issued_per_application
  ON registration.certificates (application_id)
  WHERE status = 'ISSUED';

COMMENT ON TABLE registration.certificates IS
  'Phase 13: registration certificate issued against an approved application.';

-- Link application documents to certificates now that certificates exist.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'registration_application_documents_certificate_fk'
  ) THEN
    ALTER TABLE registration.application_documents
      ADD CONSTRAINT registration_application_documents_certificate_fk
      FOREIGN KEY (certificate_id) REFERENCES registration.certificates(id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 6) Status history (append-only business lifecycle trail)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registration.status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL
    CHECK (entity_type IN (
      'APPLICATION', 'CERTIFICATE', 'APPLICATION_DOCUMENT',
      'TECHNICAL_REVIEW', 'DECISION'
    )),
  entity_id uuid NOT NULL,
  registration_application_id uuid REFERENCES registration.applications(id),
  from_status text,
  to_status text,
  action text NOT NULL,
  reason text,
  actor_user_id uuid REFERENCES core.app_users(id),
  http_request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS registration_status_history_entity_idx
  ON registration.status_history (entity_type, entity_id, occurred_at);
CREATE INDEX IF NOT EXISTS registration_status_history_application_idx
  ON registration.status_history (registration_application_id, occurred_at);

COMMENT ON TABLE registration.status_history IS
  'Phase 13: append-only business status trail. Updates and deletes are rejected by trigger.';

-- ---------------------------------------------------------------------------
-- 7) updated_at + audit triggers
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('applications'),
      ('application_documents'),
      ('technical_reviews'),
      ('decisions'),
      ('certificates')
    ) AS v(table_name)
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON registration.%1$I',
      r.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON registration.%1$I
         FOR EACH ROW EXECUTE FUNCTION core.set_updated_at()',
      r.table_name
    );
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_audit ON registration.%1$I',
      r.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_audit
         AFTER INSERT OR UPDATE OR DELETE ON registration.%1$I
         FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change()',
      r.table_name
    );
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_registration_status_history_append_only ON registration.status_history;
CREATE TRIGGER trg_registration_status_history_append_only
  BEFORE UPDATE OR DELETE ON registration.status_history
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();

-- ---------------------------------------------------------------------------
-- 8) Registration document types
-- ---------------------------------------------------------------------------
INSERT INTO documents.document_types(document_type_code, name_ar, name_en) VALUES
  ('REGISTRATION_APPLICATION', 'طلب تسجيل دواء', 'Registration application form'),
  ('PRODUCT_DOSSIER', 'ملف المنتج الفني', 'Product technical dossier'),
  ('GMP_CERTIFICATE', 'شهادة ممارسة تصنيع جيدة', 'GMP certificate'),
  ('FREE_SALE_CERTIFICATE', 'شهادة بيع حر', 'Free sale certificate'),
  ('LABEL_SAMPLE', 'نموذج ملصق المنتج', 'Product label sample'),
  ('STABILITY_STUDY_REPORT', 'تقرير دراسة الثبات', 'Stability study report'),
  ('BIOEQUIVALENCE_REPORT', 'تقرير التكافؤ الحيوي', 'Bioequivalence report'),
  ('MAH_AUTHORIZATION_LETTER', 'تفويض صاحب إذن التسويق', 'Marketing authorization holder authorization letter')
ON CONFLICT (document_type_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 9) Runtime grants
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA registration TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA registration TO sbdma_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA registration TO sbdma_app;
-- status_history is append-only: remove the blanket UPDATE and never grant DELETE.
REVOKE UPDATE, DELETE ON registration.status_history FROM sbdma_app;

-- The registration command service calls engine.begin_idempotent/
-- complete_idempotent directly inside the actor transaction.
GRANT INSERT, UPDATE ON engine.idempotency_keys TO sbdma_app;

-- Application-document creation reuses documents.*.
GRANT INSERT ON documents.documents TO sbdma_app;
GRANT INSERT ON documents.document_versions TO sbdma_app;
GRANT INSERT ON documents.document_links TO sbdma_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA documents TO sbdma_app;

-- ---------------------------------------------------------------------------
-- 10) Permissions and provisional role mapping
-- ---------------------------------------------------------------------------
INSERT INTO core.permissions(permission_code, description) VALUES
  ('registration.view', 'Phase 13: view registration applications, documents and certificates'),
  ('registration.create', 'Phase 13: create registration applications and application documents'),
  ('registration.update', 'Phase 13: update draft applications and cancel applications'),
  ('registration.submit', 'Phase 13: submit a registration application for review'),
  ('registration.review', 'Phase 13: review applications, technical reviews and document verification'),
  ('registration.approve', 'Phase 13: approve/reject applications, issue/revoke certificates and close registrations'),
  ('registration.delete', 'Phase 13: soft-delete a DRAFT/CANCELLED application (administrative recovery)')
ON CONFLICT DO NOTHING;

-- Provisional owner-approved initial option (same basis as Phase 12):
-- SECTION_HEAD reviews, DEPT_DIRECTOR approves, SYS_ADMIN may soft-delete.
-- REGISTRATION_OFFICER mapping is ensured for environments seeded without it.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('REGISTRATION_OFFICER', 'registration.view'),
    ('REGISTRATION_OFFICER', 'registration.create'),
    ('REGISTRATION_OFFICER', 'registration.update'),
    ('REGISTRATION_OFFICER', 'registration.submit'),
    ('SECTION_HEAD', 'registration.view'),
    ('SECTION_HEAD', 'registration.review'),
    ('DEPT_DIRECTOR', 'registration.view'),
    ('DEPT_DIRECTOR', 'registration.approve'),
    ('SYS_ADMIN', 'registration.view'),
    ('SYS_ADMIN', 'registration.delete')
  ) AS v(role_code, permission_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN core.permissions p ON p.permission_code = v.permission_code
ON CONFLICT DO NOTHING;

-- Reviewer/approver/officer screens (display-only; API authorization is enforced again).
INSERT INTO security.role_screens(role_id, screen_code)
SELECT r.id, v.screen_code
  FROM (VALUES
    ('REGISTRATION_OFFICER', 'registration.requests'),
    ('REGISTRATION_OFFICER', 'registration.products'),
    ('REGISTRATION_OFFICER', 'registration.renewals'),
    ('REGISTRATION_OFFICER', 'registration.licenses'),
    ('SECTION_HEAD', 'registration.requests'),
    ('SECTION_HEAD', 'registration.licenses'),
    ('DEPT_DIRECTOR', 'registration.requests'),
    ('DEPT_DIRECTOR', 'registration.licenses'),
    ('SYS_ADMIN', 'registration.requests')
  ) AS v(role_code, screen_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN security.screens s ON s.screen_code = v.screen_code
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 11) Separation of duties for Registration
-- ---------------------------------------------------------------------------
INSERT INTO security.sod_rules(
  rule_code, rule_name_ar, rule_name_en,
  first_permission_code, second_permission_code,
  applies_to_same_entity, is_blocking, is_active,
  legal_reference, rationale, effective_from
) VALUES
  (
    'SOD-REG-CREATE-REVIEW',
    'إنشاء ومراجعة طلب التسجيل نفسه',
    'Create and review the same registration application',
    'registration.create', 'registration.review',
    true, true, true, NULL,
    'Phase 13: the applicant may not review their own registration application.',
    CURRENT_DATE
  ),
  (
    'SOD-REG-REVIEW-APPROVE',
    'مراجعة واعتماد طلب التسجيل نفسه',
    'Review and approve the same registration application',
    'registration.review', 'registration.approve',
    true, true, true, NULL,
    'Phase 13: the reviewer may not approve the same registration application.',
    CURRENT_DATE
  ),
  (
    'SOD-REG-CREATE-APPROVE',
    'إنشاء واعتماد طلب التسجيل نفسه',
    'Create and approve the same registration application',
    'registration.create', 'registration.approve',
    true, true, true, NULL,
    'Phase 13: the applicant may not approve the same registration application even if review was skipped.',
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
-- 12) Fail-closed verification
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
   WHERE table_schema = 'registration'
     AND table_name IN (
       'applications', 'application_documents', 'technical_reviews',
       'decisions', 'certificates', 'status_history'
     );
  IF v_tables <> 6 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_TABLE_COUNT_MISMATCH (expected=6 actual=%)', v_tables;
  END IF;

  SELECT count(*) INTO v_perms
    FROM core.permissions
   WHERE permission_code IN (
     'registration.view', 'registration.create', 'registration.update',
     'registration.submit', 'registration.review', 'registration.approve',
     'registration.delete'
   );
  IF v_perms <> 7 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_PERMISSION_COUNT_MISMATCH (expected=7 actual=%)', v_perms;
  END IF;

  SELECT count(*) INTO v_sod
    FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-REG-CREATE-REVIEW', 'SOD-REG-REVIEW-APPROVE', 'SOD-REG-CREATE-APPROVE'
   )
     AND is_active
     AND is_blocking
     AND applies_to_same_entity;
  IF v_sod <> 3 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_SOD_RULE_COUNT_MISMATCH (expected=3 actual=%)', v_sod;
  END IF;

  SELECT count(*) INTO v_reviewers
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'SECTION_HEAD'
     AND p.permission_code IN ('registration.view', 'registration.review');
  IF v_reviewers <> 2 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_REVIEWER_ROLE_MAPPING_MISSING (actual=%)', v_reviewers;
  END IF;

  SELECT count(*) INTO v_approvers
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'DEPT_DIRECTOR'
     AND p.permission_code IN ('registration.view', 'registration.approve');
  IF v_approvers <> 2 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_APPROVER_ROLE_MAPPING_MISSING (actual=%)', v_approvers;
  END IF;

  SELECT count(*) INTO v_types
    FROM documents.document_types
   WHERE document_type_code IN (
     'REGISTRATION_APPLICATION', 'PRODUCT_DOSSIER', 'GMP_CERTIFICATE',
     'FREE_SALE_CERTIFICATE', 'LABEL_SAMPLE', 'STABILITY_STUDY_REPORT',
     'BIOEQUIVALENCE_REPORT', 'MAH_AUTHORIZATION_LETTER'
   );
  IF v_types <> 8 THEN
    RAISE EXCEPTION 'PHASE13_REGISTRATION_DOCUMENT_TYPES_MISSING (expected=8 actual=%)', v_types;
  END IF;

  SELECT has_table_privilege('sbdma_app', 'engine.idempotency_keys', 'INSERT')
     AND has_table_privilege('sbdma_app', 'engine.idempotency_keys', 'UPDATE')
    INTO v_idempotency_write;
  IF NOT v_idempotency_write THEN
    RAISE EXCEPTION 'PHASE13_IDEMPOTENCY_WRITE_GRANT_MISSING';
  END IF;

  RAISE NOTICE 'PHASE13_REGISTRATION_READY: % tables, % permissions, % active SoD rules, document types=%, idempotency write granted',
    v_tables, v_perms, v_sod, v_types;
END $$;

COMMIT;
