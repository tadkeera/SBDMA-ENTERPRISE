-- =============================================================================
-- SBDMA - Supreme Board of Drugs and Medical Appliances (Aden)
-- Database Schema v2.1.0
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
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  role_id uuid NOT NULL REFERENCES core.roles(id),
  -- NULL means organization-wide assignment; non-NULL scopes the role to one facility.
  facility_id uuid REFERENCES core.facilities(id),
  granted_by uuid REFERENCES core.app_users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);
-- NULL-safe uniqueness: one active global assignment OR one active assignment per facility.
CREATE UNIQUE INDEX uq_user_roles_scope_active
  ON core.user_roles(user_id, role_id, COALESCE(facility_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE revoked_at IS NULL;
CREATE INDEX ix_user_roles_user_active ON core.user_roles(user_id) WHERE revoked_at IS NULL;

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
  source_last_modified_at timestamptz,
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
-- H. v2.1 does NOT yet implement atomic inventory posting/reservation procedures,
--    final RLS/GRANT policy, a live SIAMED connector, or jurisdiction-approved rules.
-- I. Trusted application server must SET LOCAL app.user_id/app.request_id per transaction.
-- J. Approved lab result corrections require a superseding result/version workflow.
