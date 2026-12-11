-- =============================================================================
-- SBDMA SIAMED Integration Schema v1.0 (Phase 6)
-- Owner prompt: file-based migration only. No external SIAMED connection is
-- assumed or fabricated; a future connector can be enabled behind the same
-- staging/commit pipeline without changing master-data entities.
--
-- Adaptation of the supplied SIAMED master schema onto the existing SBDMA
-- schema (no parallel md_* tables): the existing mdm.* and ref.* tables
-- already carry siamed_* identifiers, UUID keys and source_system, and the
-- existing integration.* tables already model batches, staging, code
-- mappings and sync runs. This migration only adds what is missing:
-- review/match state on staging, GMP/notes on manufacturers, notifications,
-- reference-code seeds, integration permission codes, runtime grants, and
-- the read-only mirror guard for SIAMED-sourced records.
-- Requires: Schema v2.1 + Security Extension + Authorization Engine +
--           Resolver + Engine v1.1 + AUTHZ-06 Corrective + Local Auth Schema.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1) Staging review / reconciliation state.
-- -----------------------------------------------------------------------------
ALTER TABLE integration.staging_records
  ADD COLUMN IF NOT EXISTS match_status text
    CHECK (match_status IN ('NEW', 'MATCHED', 'CONFLICT')),
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'PENDING'
    CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES core.app_users(id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

CREATE INDEX IF NOT EXISTS ix_staging_review
  ON integration.staging_records(batch_id, review_status);

-- -----------------------------------------------------------------------------
-- 2) Manufacturer GMP fields from the supplied SIAMED schema (additive only).
-- -----------------------------------------------------------------------------
ALTER TABLE mdm.manufacturers
  ADD COLUMN IF NOT EXISTS gmp_cert_no text,
  ADD COLUMN IF NOT EXISTS gmp_expiry_date date,
  ADD COLUMN IF NOT EXISTS notes text;

-- -----------------------------------------------------------------------------
-- 3) Notifications (created by the outbox publisher; read by owners only).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS integration.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  title text NOT NULL,
  body text,
  link text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_notifications_user_unread
  ON integration.notifications(user_id) WHERE is_read = false;

-- -----------------------------------------------------------------------------
-- 4) Reference vocabulary seeds adapted from the supplied SIAMED schema (S6).
--    Column names follow the existing ref.* tables (siamed_code).
-- -----------------------------------------------------------------------------
INSERT INTO ref.countries(country_code, siamed_code, name_ar, name_en) VALUES
  ('DEU', 'DE', 'ألمانيا', 'Germany'),
  ('ARE', 'AE', 'الإمارات العربية المتحدة', 'United Arab Emirates'),
  ('CYP', 'CY', 'قبرص', 'Cyprus'),
  ('DNK', 'DK', 'الدنمارك', 'Denmark'),
  ('JOR', 'JO', 'الأردن', 'Jordan'),
  ('IND', 'IN', 'الهند', 'India'),
  ('EGY', 'EG', 'مصر', 'Egypt'),
  ('YEM', 'YE', 'اليمن', 'Yemen')
ON CONFLICT (country_code) DO NOTHING;

INSERT INTO ref.dosage_forms(form_code, siamed_code, name_ar, name_en) VALUES
  ('TAB', 'TABLET', 'أقراص مغلفة', 'Film-Coated Tablet'),
  ('CAP', 'CAPSULE', 'كبسولات', 'Hard Gelatin Capsule'),
  ('EC_CAP', 'ENT_CAP', 'كبسولات معوية', 'Enteric-Coated Capsule'),
  ('INJ_VIAL', 'VIAL', 'فيال للحقن', 'Powder for Injection (Vial)'),
  ('PEN', 'INJ_PEN', 'قلم حقن مسبق التعبئة', 'Pre-filled Injection Pen'),
  ('SYR', 'SYRUP', 'شراب / معلق فموي', 'Oral Suspension / Syrup')
ON CONFLICT (form_code) DO NOTHING;

INSERT INTO ref.routes(route_code, siamed_code, name_ar, name_en) VALUES
  ('ORAL', 'PO', 'فموي', 'Oral'),
  ('IV_IM', 'IV/IM', 'وريدي / عضلي', 'Intravenous / Intramuscular'),
  ('SC', 'SC', 'تحت الجلد', 'Subcutaneous'),
  ('TOPICAL', 'TOP', 'موضعي', 'Topical')
ON CONFLICT (route_code) DO NOTHING;

INSERT INTO ref.units(unit_code, siamed_code, symbol, name_ar, name_en) VALUES
  ('MG', 'mg', 'mg', 'ملليغرام', 'Milligram'),
  ('G', 'g', 'g', 'غرام', 'Gram'),
  ('MCG', 'mcg', 'mcg', 'ميكروغرام', 'Microgram'),
  ('IU_ML', 'IU/ml', 'IU/ml', 'وحدة دولية/مل', 'International Unit per ml'),
  ('ML', 'ml', 'ml', 'ملليلتر', 'Milliliter'),
  ('PCT', '%', '%', 'نسبة مئوية', 'Percent')
ON CONFLICT (unit_code) DO NOTHING;

-- REG_STATUS fallback mappings from the supplied siamed_column_map.json.
INSERT INTO integration.code_mappings(source_code, domain, source_value, target_value, notes)
VALUES
  ('SIAMED', 'REG_STATUS', 'REGISTERED', 'REGISTERED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'ACTIVE', 'REGISTERED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'VALID', 'REGISTERED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'UNDER_RENEWAL', 'UNDER_RENEWAL', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'RENEWAL', 'UNDER_RENEWAL', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'SUSPENDED', 'SUSPENDED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'CANCELLED', 'CANCELLED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'REVOKED', 'CANCELLED', 'column_map fallback'),
  ('SIAMED', 'REG_STATUS', 'EXPIRED', 'EXPIRED', 'column_map fallback')
ON CONFLICT (source_code, domain, source_value) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 5) Integration permission codes (prompt section 8) and role grants.
-- -----------------------------------------------------------------------------
INSERT INTO core.permissions(permission_code, description) VALUES
  ('integration.view', 'Phase 6 API: view integration dashboard and batches'),
  ('integration.upload', 'Phase 6 API: create batches and stage rows'),
  ('integration.validate', 'Phase 6 API: validate batches and run dry-runs'),
  ('integration.review', 'Phase 6 API: review staging rows and resolve conflicts'),
  ('integration.approve', 'Phase 6 API: approve import batches (SoD enforced)'),
  ('integration.execute', 'Phase 6 API: commit batches and publish the outbox'),
  ('integration.rollback', 'Phase 6 API: roll back non-committed batches'),
  ('integration.audit.view', 'Phase 6 API: view integration audit trail')
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code LIKE 'integration.%'
 WHERE r.role_code = 'SYS_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code IN
    ('integration.view', 'integration.upload', 'integration.validate',
     'integration.review', 'integration.execute', 'integration.approve',
     'integration.rollback')
 WHERE r.role_code = 'IMPORT_OFFICER'
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code IN
    ('integration.view', 'integration.audit.view')
 WHERE r.role_code IN ('INTERNAL_AUDITOR', 'READ_ONLY_AUDITOR')
ON CONFLICT DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6) Read-only mirror guard: SIAMED-sourced master records may be written
--    only by the import-commit path (app.import_commit = 'on' set inside the
--    commit transaction). Ordinary API edits are rejected. Local drafts
--    (no SIAMED key, or source_system LOCAL for registrations) stay editable.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION security.reject_siamed_mirror_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_product_id uuid;
BEGIN
  IF current_setting('app.import_commit', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_TABLE_NAME = 'manufacturers' AND (v_old ->> 'siamed_mfg_id') IS NOT NULL THEN
    RAISE EXCEPTION 'READ_ONLY_SIAMED_RECORD';
  END IF;
  IF TG_TABLE_NAME = 'importers' AND (v_old ->> 'siamed_agent_id') IS NOT NULL THEN
    RAISE EXCEPTION 'READ_ONLY_SIAMED_RECORD';
  END IF;
  IF TG_TABLE_NAME = 'products' AND (v_old ->> 'siamed_product_id') IS NOT NULL THEN
    RAISE EXCEPTION 'READ_ONLY_SIAMED_RECORD';
  END IF;
  IF TG_TABLE_NAME = 'product_registrations' AND (v_old ->> 'source_system') = 'SIAMED' THEN
    RAISE EXCEPTION 'READ_ONLY_SIAMED_RECORD';
  END IF;
  IF TG_TABLE_NAME = 'product_presentations' THEN
    v_product_id := (v_old ->> 'product_id')::uuid;
    IF EXISTS (SELECT 1 FROM mdm.products p
                WHERE p.id = v_product_id AND p.siamed_product_id IS NOT NULL) THEN
      RAISE EXCEPTION 'READ_ONLY_SIAMED_RECORD';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS trg_mdm_manufacturers_readonly ON mdm.manufacturers;
CREATE TRIGGER trg_mdm_manufacturers_readonly
  BEFORE UPDATE OR DELETE ON mdm.manufacturers
  FOR EACH ROW EXECUTE FUNCTION security.reject_siamed_mirror_mutation();

DROP TRIGGER IF EXISTS trg_mdm_importers_readonly ON mdm.importers;
CREATE TRIGGER trg_mdm_importers_readonly
  BEFORE UPDATE OR DELETE ON mdm.importers
  FOR EACH ROW EXECUTE FUNCTION security.reject_siamed_mirror_mutation();

DROP TRIGGER IF EXISTS trg_mdm_products_readonly ON mdm.products;
CREATE TRIGGER trg_mdm_products_readonly
  BEFORE UPDATE OR DELETE ON mdm.products
  FOR EACH ROW EXECUTE FUNCTION security.reject_siamed_mirror_mutation();

DROP TRIGGER IF EXISTS trg_mdm_presentations_readonly ON mdm.product_presentations;
CREATE TRIGGER trg_mdm_presentations_readonly
  BEFORE UPDATE OR DELETE ON mdm.product_presentations
  FOR EACH ROW EXECUTE FUNCTION security.reject_siamed_mirror_mutation();

DROP TRIGGER IF EXISTS trg_mdm_registrations_readonly ON mdm.product_registrations;
CREATE TRIGGER trg_mdm_registrations_readonly
  BEFORE UPDATE OR DELETE ON mdm.product_registrations
  FOR EACH ROW EXECUTE FUNCTION security.reject_siamed_mirror_mutation();

-- Locally created registration drafts must not inherit the SIAMED default.
SELECT set_config('app.import_commit', 'on', true);
UPDATE mdm.product_registrations
   SET source_system = 'LOCAL'
 WHERE source_system = 'SIAMED' AND siamed_reg_no LIKE 'P5B-%';

-- -----------------------------------------------------------------------------
-- 7) Runtime grants for integration reads and staging writes.
-- -----------------------------------------------------------------------------
GRANT SELECT ON ALL TABLES IN SCHEMA integration TO sbdma_app;
GRANT INSERT, UPDATE ON integration.import_batches TO sbdma_app;
GRANT INSERT, UPDATE ON integration.staging_records TO sbdma_app;
GRANT INSERT, UPDATE ON integration.code_mappings TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON integration.notifications TO sbdma_app;
GRANT INSERT, UPDATE ON integration.sync_runs TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.manufacturers TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.importers TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.products TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.product_presentations TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.product_registrations TO sbdma_app;
GRANT INSERT ON mdm.product_ingredients TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA ref TO sbdma_app;

COMMIT;
