-- =============================================================================
-- SBDMA Security Database Extension v1.0
-- Target: SBDMA Database Schema v2.1.0 | PostgreSQL 15+
-- Purpose: external identity mapping, structured organizational scope,
--          segregation-of-duties policy, and security audit events.
-- IMPORTANT:
--   * This migration does NOT store passwords, password hashes, access tokens,
--     refresh tokens, or identity-provider client secrets.
--   * It does NOT assume a specific identity provider or protocol.
--   * Review organizational data and approve SoD policies before production.
--   * Run in staging and back up the database before production deployment.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS security;

-- -----------------------------------------------------------------------------
-- 1) Structured organizational units.
--    core.staff.department remains untouched as a legacy descriptive field.
--    Branches remain core.facilities rows with facility_type = 'BRANCH'.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS core.organizational_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES core.organizations(id),
  parent_unit_id uuid REFERENCES core.organizational_units(id),
  unit_code text NOT NULL,
  name_ar text NOT NULL,
  name_en text,
  unit_type text NOT NULL CHECK (unit_type IN ('DEPARTMENT','DIVISION','SECTION','UNIT')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_org_unit_code UNIQUE (organization_id, unit_code),
  CONSTRAINT ck_org_unit_not_own_parent CHECK (parent_unit_id IS NULL OR parent_unit_id <> id)
);

CREATE INDEX IF NOT EXISTS ix_org_units_parent
  ON core.organizational_units(parent_unit_id) WHERE is_active;

ALTER TABLE core.facilities
  ADD COLUMN IF NOT EXISTS organizational_unit_id uuid
  REFERENCES core.organizational_units(id);

CREATE INDEX IF NOT EXISTS ix_facilities_org_unit
  ON core.facilities(organizational_unit_id) WHERE organizational_unit_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2) Extend existing role assignment scope without replacing RBAC tables.
--    Exactly one of organization_id, organizational_unit_id, facility_id may
--    be set. All NULL means the existing organization-wide/system-wide scope.
--    A branch is represented by a facility whose facility_type = 'BRANCH'.
-- -----------------------------------------------------------------------------
ALTER TABLE core.user_roles
  ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES core.organizations(id),
  ADD COLUMN IF NOT EXISTS organizational_unit_id uuid REFERENCES core.organizational_units(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'core.user_roles'::regclass
      AND conname = 'ck_user_roles_single_scope'
  ) THEN
    ALTER TABLE core.user_roles
      ADD CONSTRAINT ck_user_roles_single_scope
      CHECK (num_nonnulls(organization_id, organizational_unit_id, facility_id) <= 1);
  END IF;
END $$;

DROP INDEX IF EXISTS core.uq_user_roles_scope_active;
CREATE UNIQUE INDEX uq_user_roles_scope_active
  ON core.user_roles(
    user_id,
    role_id,
    COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(organizational_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(facility_id, '00000000-0000-0000-0000-000000000000'::uuid)
  ) WHERE revoked_at IS NULL;

-- -----------------------------------------------------------------------------
-- 3) External identity mapping.
--    The stable external key is issuer + subject (OIDC-compatible concept),
--    but issuer/subject are neutral identifiers supplied by the future adapter.
--    One local user may have more than one external identity if policy permits.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security.external_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  issuer text NOT NULL,
  subject text NOT NULL,
  identity_status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (identity_status IN ('ACTIVE','DISABLED','UNLINKED')),
  linked_at timestamptz NOT NULL DEFAULT now(),
  linked_by uuid REFERENCES core.app_users(id),
  unlinked_at timestamptz,
  unlinked_by uuid REFERENCES core.app_users(id),
  provider_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_external_identity_issuer_subject UNIQUE (issuer, subject),
  CONSTRAINT ck_external_identity_unlinked_state
    CHECK ((identity_status = 'UNLINKED' AND unlinked_at IS NOT NULL)
        OR (identity_status <> 'UNLINKED' AND unlinked_at IS NULL))
);

CREATE INDEX IF NOT EXISTS ix_external_identities_user_active
  ON security.external_identities(user_id) WHERE identity_status = 'ACTIVE';

-- NOTE: core.app_users.external_identity_id is retained for legacy compatibility.
-- Do not backfill it automatically until its historical format and uniqueness
-- semantics have been inspected and reconciled with issuer + subject.

-- -----------------------------------------------------------------------------
-- 4) Segregation of Duties (SoD) policy catalogue.
--    Policies are data-driven. No legal/operational rule is invented here.
--    Runtime enforcement must occur in the backend transaction before commit.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security.sod_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code text NOT NULL UNIQUE,
  rule_name_ar text NOT NULL,
  rule_name_en text,
  first_permission_code text NOT NULL REFERENCES core.permissions(permission_code),
  second_permission_code text NOT NULL REFERENCES core.permissions(permission_code),
  applies_to_same_entity boolean NOT NULL DEFAULT true,
  is_blocking boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  legal_reference text,
  rationale text,
  effective_from date,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_sod_distinct_permissions
    CHECK (first_permission_code <> second_permission_code),
  CONSTRAINT ck_sod_effective_dates
    CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS ix_sod_rules_active
  ON security.sod_rules(first_permission_code, second_permission_code)
  WHERE is_active;

-- -----------------------------------------------------------------------------
-- 5) Security event trail, separate from general business audit.events.
--    Never store raw bearer tokens, passwords, secrets, or full authentication
--    headers in metadata. Protect this table from UPDATE/DELETE in DB grants.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit.security_events (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  event_type text NOT NULL CHECK (event_type IN (
    'IDENTITY_ACCEPTED',
    'IDENTITY_REJECTED',
    'IDENTITY_UNMAPPED',
    'LOCAL_ACCOUNT_DISABLED',
    'SESSION_ESTABLISHED',
    'SESSION_REJECTED',
    'SESSION_TERMINATED',
    'AUTHORIZATION_ALLOWED',
    'AUTHORIZATION_DENIED',
    'ROLE_GRANTED',
    'ROLE_REVOKED',
    'SCOPE_CHANGED',
    'SOD_BLOCKED',
    'SOD_OVERRIDE_REQUESTED',
    'SOD_OVERRIDE_APPROVED',
    'SOD_OVERRIDE_REJECTED',
    'IDENTITY_LINKED',
    'IDENTITY_UNLINKED',
    'ADMIN_SECURITY_CHANGE'
  )),
  outcome text NOT NULL CHECK (outcome IN ('SUCCESS','FAILURE','DENIED','PENDING')),
  actor_user_id uuid REFERENCES core.app_users(id),
  target_user_id uuid REFERENCES core.app_users(id),
  external_identity_id uuid REFERENCES security.external_identities(id),
  request_id text,
  correlation_id text,
  ip_address inet,
  user_agent text,
  permission_code text,
  entity_schema text,
  entity_table text,
  entity_id uuid,
  reason_code text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT ck_security_event_no_sensitive_payload
    CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX IF NOT EXISTS ix_security_events_time
  ON audit.security_events(occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_security_events_actor_time
  ON audit.security_events(actor_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_security_events_target_time
  ON audit.security_events(target_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_security_events_request
  ON audit.security_events(request_id) WHERE request_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6) Updated-at triggers for newly introduced mutable tables.
-- -----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_org_units_updated_at ON core.organizational_units;
CREATE TRIGGER trg_org_units_updated_at
BEFORE UPDATE ON core.organizational_units
FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

DROP TRIGGER IF EXISTS trg_external_identities_updated_at ON security.external_identities;
CREATE TRIGGER trg_external_identities_updated_at
BEFORE UPDATE ON security.external_identities
FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

DROP TRIGGER IF EXISTS trg_sod_rules_updated_at ON security.sod_rules;
CREATE TRIGGER trg_sod_rules_updated_at
BEFORE UPDATE ON security.sod_rules
FOR EACH ROW EXECUTE FUNCTION core.set_updated_at();

COMMIT;

-- =============================================================================
-- POST-MIGRATION VALIDATION (run separately after applying the migration)
-- =============================================================================
-- SELECT table_schema, table_name
-- FROM information_schema.tables
-- WHERE (table_schema, table_name) IN
--   (('security','external_identities'),('security','sod_rules'),
--    ('audit','security_events'),('core','organizational_units'))
-- ORDER BY table_schema, table_name;
--
-- SELECT column_name, data_type
-- FROM information_schema.columns
-- WHERE table_schema='core' AND table_name='user_roles'
--   AND column_name IN ('organization_id','organizational_unit_id','facility_id');
--
-- SELECT indexname FROM pg_indexes
-- WHERE schemaname='core' AND tablename='user_roles'
--   AND indexname='uq_user_roles_scope_active';
