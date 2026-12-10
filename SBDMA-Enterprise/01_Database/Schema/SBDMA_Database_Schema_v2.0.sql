-- =============================================================================
-- SBDMA - Supreme Board of Drugs and Medical Appliances (Aden)
-- Database Schema v2.0.0
-- PostgreSQL 15+ | Dedicated on-premises server | UTF-8
--
-- IMPORTANT
-- 1) This is the target SBDMA database, NOT the original SIAMED schema.
-- 2) SIAMED integration is inbound/read-only in this version.
-- 3) Review jurisdiction-specific rules, retention periods, and legal workflows
--    with SBDMA before production deployment.
-- 4) Run through a migration process in a staging environment before production.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS ref;
CREATE SCHEMA IF NOT EXISTS mdm;
CREATE SCHEMA IF NOT EXISTS integration;
CREATE SCHEMA IF NOT EXISTS documents;
CREATE SCHEMA IF NOT EXISTS regulatory;
CREATE SCHEMA IF NOT EXISTS logistics;
CREATE SCHEMA IF NOT EXISTS sampling;
CREATE SCHEMA IF NOT EXISTS laboratory;
CREATE SCHEMA IF NOT EXISTS transport;
CREATE SCHEMA IF NOT EXISTS inspection;
CREATE SCHEMA IF NOT EXISTS recall;
CREATE SCHEMA IF NOT EXISTS complaints;
CREATE SCHEMA IF NOT EXISTS workflow;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS reporting;

-- Shared timestamp trigger
CREATE OR REPLACE FUNCTION core.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

-- Stable internal identifiers; source-system identifiers remain separate.
CREATE OR REPLACE FUNCTION core.make_regulatory_uid(p_prefix text)
RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT p_prefix || '-' || upper(replace(gen_random_uuid()::text, '-', ''))
$$;

-- =============================================================================
-- CORE: organizations, staff, users, roles and locations
-- Authentication credentials should be managed by the chosen identity provider.
-- =============================================================================
CREATE TABLE core.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_code text NOT NULL UNIQUE,
  name_ar text NOT NULL,
  name_en text,
  organization_type text NOT NULL CHECK (organization_type IN
    ('SBDMA', 'IMPORTER', 'MANUFACTURER', 'LABORATORY', 'DISTRIBUTOR', 'OTHER')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES core.organizations(id),
  facility_code text NOT NULL UNIQUE,
  name_ar text NOT NULL,
  name_en text,
  governorate_code text,
  address text,
  facility_type text NOT NULL CHECK (facility_type IN
    ('HEAD_OFFICE', 'BRANCH', 'WAREHOUSE', 'LAB', 'PORT', 'OTHER')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_no text UNIQUE,
  full_name_ar text NOT NULL,
  full_name_en text,
  job_title text,
  department text,
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_identity_id text UNIQUE,
  staff_id uuid REFERENCES core.staff(id),
  username text NOT NULL UNIQUE,
  display_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_code text NOT NULL UNIQUE,
  role_name_ar text NOT NULL,
  role_name_en text,
  is_system_role boolean NOT NULL DEFAULT false
);

CREATE TABLE core.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permission_code text NOT NULL UNIQUE,
  description text NOT NULL
);

CREATE TABLE core.user_roles (
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  role_id uuid NOT NULL REFERENCES core.roles(id),
  facility_id uuid REFERENCES core.facilities(id),
  granted_by uuid REFERENCES core.app_users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id, facility_id)
);

CREATE TABLE core.role_permissions (
  role_id uuid NOT NULL REFERENCES core.roles(id),
  permission_id uuid NOT NULL REFERENCES core.permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

-- =============================================================================
-- REF: controlled vocabularies. Seed values are examples and require validation.
-- =============================================================================
CREATE TABLE ref.countries (
  country_code char(3) PRIMARY KEY,
  siamed_code text UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE ref.governorates (
  governorate_code text PRIMARY KEY,
  name_ar text NOT NULL UNIQUE,
  name_en text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE ref.dosage_forms (
  form_code text PRIMARY KEY,
  siamed_code text UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL
);

CREATE TABLE ref.routes (
  route_code text PRIMARY KEY,
  siamed_code text UNIQUE,
  name_ar text NOT NULL,
  name_en text NOT NULL
);

CREATE TABLE ref.units (
  unit_code text PRIMARY KEY,
  siamed_code text UNIQUE,
  symbol text NOT NULL,
  name_ar text NOT NULL,
  name_en text
);

CREATE TABLE ref.active_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inn_code text UNIQUE,
  name_en text NOT NULL,
  name_ar text,
  atc_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ref.regulatory_statuses (
  status_code text PRIMARY KEY,
  domain text NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  is_terminal boolean NOT NULL DEFAULT false
);

-- =============================================================================
-- MDM: manufacturers, importers, products, registrations, presentations.
-- SIAMED fields are source references, not internal primary keys.
-- =============================================================================
CREATE TABLE mdm.manufacturers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regulatory_uid text NOT NULL UNIQUE DEFAULT core.make_regulatory_uid('SBDMA-MFG'),
  siamed_mfg_id text UNIQUE,
  name_ar text,
  name_en text NOT NULL,
  country_code char(3) REFERENCES ref.countries(country_code),
  address text,
  local_regulatory_status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (local_regulatory_status IN ('ACTIVE','UNDER_REVIEW','SUSPENDED','REVOKED')),
  source_system text NOT NULL DEFAULT 'SIAMED',
  source_last_modified_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mdm.importers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regulatory_uid text NOT NULL UNIQUE DEFAULT core.make_regulatory_uid('SBDMA-IMP'),
  siamed_agent_id text UNIQUE,
  name_ar text NOT NULL,
  name_en text,
  local_license_no text UNIQUE,
  license_issue_date date,
  license_expiry_date date,
  governorate_code text REFERENCES ref.governorates(governorate_code),
  owner_name text,
  phone text,
  email text,
  local_operational_status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (local_operational_status IN ('ACTIVE','SUSPENDED','FROZEN','REVOKED','UNDER_REVIEW')),
  risk_classification text NOT NULL DEFAULT 'UNASSESSED'
    CHECK (risk_classification IN ('UNASSESSED','LOW','MEDIUM','HIGH','VERY_HIGH')),
  has_aden_warehouse boolean NOT NULL DEFAULT false,
  aden_warehouse_address text,
  source_system text NOT NULL DEFAULT 'SIAMED',
  source_last_modified_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (license_expiry_date IS NULL OR license_issue_date IS NULL
         OR license_expiry_date >= license_issue_date)
);

CREATE TABLE mdm.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regulatory_uid text NOT NULL UNIQUE DEFAULT core.make_regulatory_uid('SBDMA-PRD'),
  siamed_product_id text UNIQUE,
  trade_name text NOT NULL,
  generic_display_name text,
  mah_name text,
  source_system text NOT NULL DEFAULT 'SIAMED',
  source_last_modified_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mdm.product_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES mdm.products(id),
  siamed_reg_no text NOT NULL UNIQUE,
  manufacturer_id uuid REFERENCES mdm.manufacturers(id),
  importer_id uuid REFERENCES mdm.importers(id),
  registration_date date,
  expiry_date date,
  siamed_status text,
  local_regulatory_status text NOT NULL DEFAULT 'UNREVIEWED'
    CHECK (local_regulatory_status IN
      ('UNREVIEWED','VALIDATED','RESTRICTED','SUSPENDED','CANCELLED')),
  source_system text NOT NULL DEFAULT 'SIAMED',
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expiry_date IS NULL OR registration_date IS NULL OR expiry_date >= registration_date)
);

CREATE INDEX ix_registration_product ON mdm.product_registrations(product_id);
CREATE INDEX ix_registration_importer ON mdm.product_registrations(importer_id);
CREATE INDEX ix_registration_status_expiry
  ON mdm.product_registrations(siamed_status, expiry_date);

CREATE TABLE mdm.product_presentations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES mdm.products(id),
  registration_id uuid REFERENCES mdm.product_registrations(id),
  dosage_form_code text REFERENCES ref.dosage_forms(form_code),
  route_code text REFERENCES ref.routes(route_code),
  strength_display text,
  pack_description text,
  pack_quantity numeric(18,6),
  pack_unit_code text REFERENCES ref.units(unit_code),
  storage_conditions text,
  is_cold_chain boolean NOT NULL DEFAULT false,
  prescription_type text CHECK (prescription_type IN
    ('POM','OTC','CONTROLLED','HOSPITAL_ONLY','UNKNOWN')),
  atc_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mdm.product_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  presentation_id uuid NOT NULL REFERENCES mdm.product_presentations(id),
  ingredient_id uuid NOT NULL REFERENCES ref.active_ingredients(id),
  strength_value numeric(18,6),
  strength_unit_code text REFERENCES ref.units(unit_code),
  denominator_value numeric(18,6),
  denominator_unit_code text REFERENCES ref.units(unit_code),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (presentation_id, ingredient_id, strength_value, strength_unit_code)
);

CREATE TABLE mdm.registration_history (
  id bigserial PRIMARY KEY,
  registration_id uuid NOT NULL REFERENCES mdm.product_registrations(id),
  change_type text NOT NULL,
  old_values jsonb,
  new_values jsonb,
  source_system text NOT NULL,
  source_event_id text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES core.app_users(id),
  import_batch_id uuid
);

CREATE INDEX ix_registration_history_reg ON mdm.registration_history(registration_id, changed_at);

-- =============================================================================
-- DOCUMENTS: metadata and versioned documents; file bytes live in controlled storage.
-- =============================================================================
CREATE TABLE documents.document_types (
  document_type_code text PRIMARY KEY,
  name_ar text NOT NULL,
  name_en text
);

CREATE TABLE documents.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type_code text REFERENCES documents.document_types(document_type_code),
  document_no text,
  title text NOT NULL,
  issuer text,
  issue_date date,
  expiry_date date,
  confidentiality text NOT NULL DEFAULT 'INTERNAL'
    CHECK (confidentiality IN ('PUBLIC','INTERNAL','CONFIDENTIAL','RESTRICTED')),
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documents.document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES documents.documents(id),
  version_no integer NOT NULL,
  storage_key text NOT NULL,
  original_filename text NOT NULL,
  mime_type text,
  file_size_bytes bigint,
  sha256 text,
  uploaded_by uuid REFERENCES core.app_users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version_no)
);

CREATE TABLE documents.document_links (
  id bigserial PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents.documents(id),
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  relationship_type text NOT NULL DEFAULT 'ATTACHMENT',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documents.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  certificate_type text NOT NULL,
  certificate_no text,
  issuer text,
  manufacturer_id uuid REFERENCES mdm.manufacturers(id),
  importer_id uuid REFERENCES mdm.importers(id),
  issue_date date,
  expiry_date date,
  status text NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (status IN ('UNVERIFIED','VALID','EXPIRED','REJECTED','REVOKED')),
  document_id uuid REFERENCES documents.documents(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- INTEGRATION: SIAMED batches, raw payloads, row-level validation and mappings.
-- Do not assume DBF/FoxPro/Windows-1256 until source inspection confirms it.
-- =============================================================================
CREATE TABLE integration.source_systems (
  source_code text PRIMARY KEY,
  source_name text NOT NULL,
  integration_mode text NOT NULL CHECK (integration_mode IN
    ('API_READ_ONLY','FILE_IMPORT','READ_ONLY_DATABASE','MANUAL')),
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE integration.import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_ref text NOT NULL UNIQUE,
  source_code text NOT NULL REFERENCES integration.source_systems(source_code),
  entity_type text NOT NULL,
  source_file_name text,
  source_sha256 text,
  source_encoding text,
  total_rows integer NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  valid_rows integer NOT NULL DEFAULT 0 CHECK (valid_rows >= 0),
  error_rows integer NOT NULL DEFAULT 0 CHECK (error_rows >= 0),
  inserted_rows integer NOT NULL DEFAULT 0 CHECK (inserted_rows >= 0),
  updated_rows integer NOT NULL DEFAULT 0 CHECK (updated_rows >= 0),
  skipped_rows integer NOT NULL DEFAULT 0 CHECK (skipped_rows >= 0),
  status text NOT NULL DEFAULT 'RECEIVED'
    CHECK (status IN ('RECEIVED','STAGED','VALIDATING','VALIDATED','COMMITTING',
                      'COMMITTED','FAILED','CANCELLED','ROLLED_BACK')),
  uploaded_by uuid REFERENCES core.app_users(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE integration.code_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_code text NOT NULL REFERENCES integration.source_systems(source_code),
  domain text NOT NULL,
  source_value text NOT NULL,
  target_value text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_code, domain, source_value)
);

CREATE TABLE integration.staging_records (
  id bigserial PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES integration.import_batches(id),
  row_number integer NOT NULL,
  entity_type text NOT NULL,
  source_record_id text,
  source_key text,
  raw_payload jsonb NOT NULL,
  normalized_payload jsonb,
  validation_status text NOT NULL DEFAULT 'PENDING'
    CHECK (validation_status IN ('PENDING','VALID','ERROR','WARNING','SKIPPED')),
  planned_action text CHECK (planned_action IN ('INSERT','UPDATE','SKIP','ERROR')),
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  processed_at timestamptz,
  UNIQUE (batch_id, row_number)
);

CREATE INDEX ix_staging_batch_status ON integration.staging_records(batch_id, validation_status);
CREATE INDEX ix_staging_source_key ON integration.staging_records(entity_type, source_key);

CREATE TABLE integration.sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_code text NOT NULL REFERENCES integration.source_systems(source_code),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('RUNNING','SUCCEEDED','PARTIAL','FAILED')),
  cursor_before text,
  cursor_after text,
  records_read integer NOT NULL DEFAULT 0,
  records_created integer NOT NULL DEFAULT 0,
  records_updated integer NOT NULL DEFAULT 0,
  records_failed integer NOT NULL DEFAULT 0,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- =============================================================================
-- REGULATORY: decisions, restrictions, holds and rules.
-- A product registration's source status is not itself a complete import permit.
-- =============================================================================
CREATE TABLE regulatory.decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_no text NOT NULL UNIQUE,
  decision_type text NOT NULL,
  title text NOT NULL,
  description text,
  effective_from date,
  effective_to date,
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','APPROVED','ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  approved_by uuid REFERENCES core.app_users(id),
  approved_at timestamptz,
  document_id uuid REFERENCES documents.documents(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE regulatory.restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restriction_type text NOT NULL,
  target_schema text NOT NULL,
  target_table text NOT NULL,
  target_id uuid NOT NULL,
  reason text NOT NULL,
  decision_id uuid REFERENCES regulatory.decisions(id),
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','LIFTED','EXPIRED','CANCELLED')),
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ix_restrictions_target ON regulatory.restrictions(target_schema, target_table, target_id, status);

-- =============================================================================
-- LOGISTICS: shipments, lots, locations and inventory ledger.
-- Inventory changes must be posted through controlled transactions/services.
-- =============================================================================
CREATE TABLE logistics.locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid REFERENCES core.facilities(id),
  location_code text NOT NULL UNIQUE,
  name_ar text NOT NULL,
  location_type text NOT NULL CHECK (location_type IN
    ('PORT','AIRPORT','WAREHOUSE','CUSTOMS','LAB','DISTRIBUTOR','OTHER')),
  governorate_code text REFERENCES ref.governorates(governorate_code),
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE logistics.shipments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_no text NOT NULL UNIQUE,
  importer_id uuid NOT NULL REFERENCES mdm.importers(id),
  arrival_reference text,
  arrival_date date,
  origin_country_code char(3) REFERENCES ref.countries(country_code),
  port_of_entry text,
  status text NOT NULL DEFAULT 'REGISTERED'
    CHECK (status IN ('REGISTERED','UNDER_REVIEW','INSPECTED','HELD','RELEASED','REJECTED','CLOSED')),
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE logistics.lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  presentation_id uuid NOT NULL REFERENCES mdm.product_presentations(id),
  registration_id uuid REFERENCES mdm.product_registrations(id),
  lot_number text NOT NULL,
  manufacture_date date,
  expiry_date date,
  manufacturer_id uuid REFERENCES mdm.manufacturers(id),
  UNIQUE (presentation_id, lot_number),
  CHECK (expiry_date IS NULL OR manufacture_date IS NULL OR expiry_date >= manufacture_date)
);

CREATE TABLE logistics.shipment_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id uuid NOT NULL REFERENCES logistics.shipments(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  declared_quantity numeric(18,3) NOT NULL CHECK (declared_quantity > 0),
  unit_code text REFERENCES ref.units(unit_code),
  accepted_quantity numeric(18,3) CHECK (accepted_quantity >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE logistics.inventory_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  quantity_on_hand numeric(18,3) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  quantity_held numeric(18,3) NOT NULL DEFAULT 0 CHECK (quantity_held >= 0),
  quantity_reserved numeric(18,3) NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lot_id, location_id),
  CHECK (quantity_held + quantity_reserved <= quantity_on_hand)
);

CREATE TABLE logistics.inventory_ledger (
  id bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL,
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  movement_type text NOT NULL CHECK (movement_type IN
    ('RECEIPT','HOLD','RELEASE_HOLD','RESERVE','UNRESERVE','TRANSFER_OUT',
     'TRANSFER_IN','RETURN','DESTRUCTION','ADJUSTMENT')),
  quantity_delta numeric(18,3) NOT NULL CHECK (quantity_delta <> 0),
  reference_schema text,
  reference_table text,
  reference_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES core.app_users(id),
  reason text NOT NULL
);

CREATE INDEX ix_inventory_ledger_lot_time ON logistics.inventory_ledger(lot_id, occurred_at);

-- =============================================================================
-- SAMPLING and LABORATORY
-- =============================================================================
CREATE TABLE sampling.sample_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_case_no text NOT NULL UNIQUE,
  shipment_id uuid REFERENCES logistics.shipments(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  sample_date timestamptz NOT NULL DEFAULT now(),
  sampled_quantity numeric(18,3),
  unit_code text REFERENCES ref.units(unit_code),
  seal_no text,
  status text NOT NULL DEFAULT 'SAMPLED'
    CHECK (status IN ('SAMPLED','SENT_TO_LAB','IN_TESTING','RESULTED','CLOSED','CANCELLED')),
  sampled_by uuid REFERENCES core.app_users(id),
  notes text
);

CREATE TABLE sampling.sample_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sample_case_id uuid NOT NULL REFERENCES sampling.sample_cases(id),
  from_facility_id uuid REFERENCES core.facilities(id),
  to_facility_id uuid REFERENCES core.facilities(id),
  handed_over_by uuid REFERENCES core.app_users(id),
  received_by uuid REFERENCES core.app_users(id),
  handed_over_at timestamptz,
  received_at timestamptz,
  condition_on_receipt text,
  chain_of_custody jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE laboratory.tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_code text NOT NULL UNIQUE,
  test_name_ar text NOT NULL,
  test_name_en text,
  method_reference text,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE laboratory.test_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no text NOT NULL UNIQUE,
  sample_case_id uuid NOT NULL REFERENCES sampling.sample_cases(id),
  laboratory_facility_id uuid REFERENCES core.facilities(id),
  status text NOT NULL DEFAULT 'RECEIVED'
    CHECK (status IN ('RECEIVED','IN_PROGRESS','COMPLETED','CANCELLED')),
  received_at timestamptz,
  completed_at timestamptz
);

CREATE TABLE laboratory.test_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_order_id uuid NOT NULL REFERENCES laboratory.test_orders(id),
  test_id uuid NOT NULL REFERENCES laboratory.tests(id),
  result_value text,
  result_unit text,
  specification text,
  outcome text CHECK (outcome IN ('PASS','FAIL','INCONCLUSIVE','NOT_APPLICABLE')),
  analyst_id uuid REFERENCES core.app_users(id),
  reviewed_by uuid REFERENCES core.app_users(id),
  approved_by uuid REFERENCES core.app_users(id),
  approved_at timestamptz,
  result_version integer NOT NULL DEFAULT 1,
  is_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- TRANSPORT: permits, reservations, dispatch and receipt confirmation.
-- =============================================================================
CREATE TABLE transport.permits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permit_no text NOT NULL UNIQUE,
  importer_id uuid NOT NULL REFERENCES mdm.importers(id),
  source_location_id uuid NOT NULL REFERENCES logistics.locations(id),
  destination_location_id uuid NOT NULL REFERENCES logistics.locations(id),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','RESERVED','DISPATCHED',
                      'PARTIALLY_RECEIVED','RECEIVED','CANCELLED','REJECTED')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES core.app_users(id),
  approved_at timestamptz
);

CREATE TABLE transport.permit_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permit_id uuid NOT NULL REFERENCES transport.permits(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  requested_quantity numeric(18,3) NOT NULL CHECK (requested_quantity > 0),
  reserved_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  dispatched_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (dispatched_quantity >= 0),
  received_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  CHECK (received_quantity <= dispatched_quantity),
  CHECK (dispatched_quantity <= reserved_quantity)
);

CREATE TABLE transport.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permit_id uuid NOT NULL REFERENCES transport.permits(id),
  receipt_no text NOT NULL UNIQUE,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_by uuid REFERENCES core.app_users(id),
  discrepancy_notes text,
  document_id uuid REFERENCES documents.documents(id)
);

-- =============================================================================
-- INSPECTION, corrective actions, recall and complaints
-- =============================================================================
CREATE TABLE inspection.inspections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_no text NOT NULL UNIQUE,
  importer_id uuid REFERENCES mdm.importers(id),
  facility_id uuid REFERENCES core.facilities(id),
  inspection_type text NOT NULL,
  planned_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  lead_inspector_id uuid REFERENCES core.staff(id),
  status text NOT NULL DEFAULT 'PLANNED'
    CHECK (status IN ('PLANNED','IN_PROGRESS','COMPLETED','CANCELLED','APPROVED')),
  findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  report_document_id uuid REFERENCES documents.documents(id)
);

CREATE TABLE inspection.inspection_team (
  inspection_id uuid NOT NULL REFERENCES inspection.inspections(id),
  staff_id uuid NOT NULL REFERENCES core.staff(id),
  team_role text,
  PRIMARY KEY (inspection_id, staff_id)
);

CREATE TABLE inspection.violations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id uuid REFERENCES inspection.inspections(id),
  violation_code text,
  severity text NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  description text NOT NULL,
  legal_reference text,
  status text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN','UNDER_REVIEW','CONFIRMED','DISMISSED','CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE inspection.corrective_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  violation_id uuid NOT NULL REFERENCES inspection.violations(id),
  action_description text NOT NULL,
  responsible_party text,
  due_date date,
  completed_at timestamptz,
  verified_by uuid REFERENCES core.app_users(id),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','IN_PROGRESS','SUBMITTED','VERIFIED','OVERDUE','REJECTED'))
);

CREATE TABLE recall.cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recall_no text NOT NULL UNIQUE,
  recall_type text NOT NULL CHECK (recall_type IN ('RECALL','WITHDRAWAL','DESTRUCTION')),
  reason text NOT NULL,
  decision_id uuid REFERENCES regulatory.decisions(id),
  initiated_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT','APPROVED','ACTIVE','MONITORING','COMPLETED','CANCELLED'))
);

CREATE TABLE recall.case_lots (
  recall_case_id uuid NOT NULL REFERENCES recall.cases(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  target_quantity numeric(18,3),
  recovered_quantity numeric(18,3) NOT NULL DEFAULT 0,
  destroyed_quantity numeric(18,3) NOT NULL DEFAULT 0,
  PRIMARY KEY (recall_case_id, lot_id),
  CHECK (recovered_quantity >= 0 AND destroyed_quantity >= 0)
);

CREATE TABLE complaints.cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_no text NOT NULL UNIQUE,
  received_at timestamptz NOT NULL DEFAULT now(),
  channel text,
  complainant_name text,
  complainant_contact text,
  subject text NOT NULL,
  description text NOT NULL,
  related_importer_id uuid REFERENCES mdm.importers(id),
  related_product_id uuid REFERENCES mdm.products(id),
  priority text NOT NULL DEFAULT 'NORMAL'
    CHECK (priority IN ('LOW','NORMAL','HIGH','URGENT')),
  status text NOT NULL DEFAULT 'RECEIVED'
    CHECK (status IN ('RECEIVED','TRIAGED','ASSIGNED','INVESTIGATING','RESOLVED','CLOSED','REJECTED'))
);

-- =============================================================================
-- WORKFLOW and AUDIT
-- =============================================================================
CREATE TABLE workflow.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_no text NOT NULL UNIQUE,
  title text NOT NULL,
  description text,
  entity_schema text,
  entity_table text,
  entity_id uuid,
  assigned_to uuid REFERENCES core.app_users(id),
  assigned_by uuid REFERENCES core.app_users(id),
  due_at timestamptz,
  status text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN','IN_PROGRESS','WAITING','COMPLETED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workflow.approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  approval_stage text NOT NULL,
  requested_by uuid REFERENCES core.app_users(id),
  assigned_to uuid REFERENCES core.app_users(id),
  decision text NOT NULL DEFAULT 'PENDING'
    CHECK (decision IN ('PENDING','APPROVED','REJECTED','RETURNED')),
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit.events (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_user_id uuid REFERENCES core.app_users(id),
  action text NOT NULL,
  entity_schema text,
  entity_table text,
  entity_id uuid,
  request_id text,
  ip_address inet,
  before_data jsonb,
  after_data jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX ix_audit_entity ON audit.events(entity_schema, entity_table, entity_id, occurred_at);
CREATE INDEX ix_audit_actor_time ON audit.events(actor_user_id, occurred_at);

-- Generic audit trigger. Production deployments should also export audit events
-- to protected/immutable external storage with restricted DB privileges.
CREATE OR REPLACE FUNCTION audit.capture_row_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    BEGIN v_id := (to_jsonb(OLD)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(action, entity_schema, entity_table, entity_id, before_data)
    VALUES ('DELETE', TG_TABLE_SCHEMA, TG_TABLE_NAME, v_id, to_jsonb(OLD));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    BEGIN v_id := (to_jsonb(NEW)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(action, entity_schema, entity_table, entity_id, before_data, after_data)
    VALUES ('UPDATE', TG_TABLE_SCHEMA, TG_TABLE_NAME, v_id, to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSE
    BEGIN v_id := (to_jsonb(NEW)->>'id')::uuid; EXCEPTION WHEN OTHERS THEN v_id := NULL; END;
    INSERT INTO audit.events(action, entity_schema, entity_table, entity_id, after_data)
    VALUES ('INSERT', TG_TABLE_SCHEMA, TG_TABLE_NAME, v_id, to_jsonb(NEW));
    RETURN NEW;
  END IF;
END $$;

-- Apply timestamp and audit triggers to core/master records.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('core','organizations'),('core','facilities'),('core','staff'),('core','app_users'),
      ('mdm','manufacturers'),('mdm','importers'),('mdm','products'),
      ('mdm','product_registrations'),('mdm','product_presentations'),
      ('ref','active_ingredients')
    ) AS t(sch, tbl)
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I.%I FOR EACH ROW EXECUTE FUNCTION core.set_updated_at()',
                   'trg_'||r.tbl||'_updated_at', r.sch, r.tbl);
    EXECUTE format('CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change()',
                   'trg_'||r.tbl||'_audit', r.sch, r.tbl);
  END LOOP;
END $$;

-- Initial seed values only. Expand using verified official SIAMED/reference lists.
INSERT INTO ref.governorates(governorate_code,name_ar,name_en) VALUES
 ('ADN','عدن','Aden'),('TAZ','تعز','Taiz'),('HDR','حضرموت','Hadramout'),
 ('SAN','صنعاء','Sanaa'),('MRB','مأرب','Marib'),('HDA','الحديدة','Al Hudaydah'),
 ('LHJ','لحج','Lahj'),('ABY','أبين','Abyan'),('SHB','شبوة','Shabwah')
ON CONFLICT DO NOTHING;

INSERT INTO integration.source_systems(source_code,source_name,integration_mode)
VALUES ('SIAMED','SIAMED Registration System','FILE_IMPORT')
ON CONFLICT DO NOTHING;

COMMIT;

-- =============================================================================
-- DEPLOYMENT NOTES / REQUIRED FOLLOW-UP MIGRATIONS
-- =============================================================================
-- A. Add row-level security / grants after defining the official role matrix.
-- B. Implement secured stored procedures/services for inventory posting,
--    reservations, permit dispatch, receipts, holds and release decisions.
-- C. Enforce transaction-level locking (SELECT ... FOR UPDATE) on inventory
--    accounts; do not let application clients update balances directly.
-- D. Add SIAMED-specific staging views/mappers only after inspecting real exports
--    or an authorized API specification. Never assume FoxPro/DBF or encoding.
-- E. Add immutable/off-host audit archive, backup, PITR and restore testing.
-- F. Validate all lookup codes, mandatory fields and retention rules with SBDMA.
-- G. Build and test migrations in a non-production environment before deployment.
