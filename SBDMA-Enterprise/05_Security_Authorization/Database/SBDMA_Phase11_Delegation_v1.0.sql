-- =============================================================================
-- SBDMA Phase 11 - Delegation (temporary acting authority) + RI-DDG seed
-- File: SBDMA_Phase11_Delegation_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database (sbdma_test)
-- Apply AFTER:
--   SBDMA_Local_Authentication_Schema_v1.0.sql
--   SBDMA_Authorization_Engine_v1.0.sql (+ AUTHZ06 corrective)
--   SBDMA_Phase8_Matrix_SoD_Activation_v1.0.sql
--
-- Owner direction (2026-12-12): approve and execute the requirements of the
-- attached specifications for Phase 11, including the delegation module that
-- was documented as missing in the Phase 10 compliance matrix.
--
-- Rules implemented:
--   * A delegation is created by the delegator for an explicit subset of
--     permissions the delegator currently holds (enforced in the API layer).
--   * A delegation only takes effect after approval by a different user with
--     security.users.manage (never self-approval).
--   * Only ACTIVE delegations inside their time window authorize; expired or
--     revoked delegations never authorize (checked in require_permission).
--   * The delegator must still hold the permission at evaluation time.
--   * Delegation does not bypass SoD (engine self-approval guard unchanged)
--     and does not transfer permissions the delegator does not possess.
-- Idempotent: safe to re-run. No destructive changes.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS security.delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delegator_user_id uuid NOT NULL REFERENCES core.app_users(id),
  delegate_user_id uuid NOT NULL REFERENCES core.app_users(id),
  permission_codes text[] NOT NULL,
  organization_id uuid NULL REFERENCES core.organizations(id),
  facility_id uuid NULL REFERENCES core.facilities(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'PENDING_APPROVAL',
  document_ref text NULL,
  reason text NULL,
  approved_by uuid NULL REFERENCES core.app_users(id),
  approved_at timestamptz NULL,
  revoked_by uuid NULL REFERENCES core.app_users(id),
  revoked_at timestamptz NULL,
  revoke_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT delegations_delegate_ne_delegator CHECK (delegate_user_id <> delegator_user_id),
  CONSTRAINT delegations_window_positive CHECK (ends_at > starts_at),
  CONSTRAINT delegations_permissions_nonempty CHECK (cardinality(permission_codes) > 0),
  CONSTRAINT delegations_status_valid CHECK (status IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REVOKED'))
);

CREATE INDEX IF NOT EXISTS delegations_delegate_status_idx
  ON security.delegations (delegate_user_id, status);
CREATE INDEX IF NOT EXISTS delegations_delegator_status_idx
  ON security.delegations (delegator_user_id, status);

COMMENT ON TABLE security.delegations IS
  'Phase 11: time-bound, explicitly approved delegation of a permission subset. Evaluated in security.require_permission.';

-- ---------------------------------------------------------------------------
-- require_permission: add delegation fallback (default-deny preserved).
-- Body identical to the deployed function except the delegation block that
-- runs only when the direct role check fails.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION security.require_permission(p_permission_code text, p_organization_id uuid DEFAULT NULL::uuid, p_organizational_unit_id uuid DEFAULT NULL::uuid, p_facility_id uuid DEFAULT NULL::uuid, p_entity_schema text DEFAULT NULL::text, p_entity_table text DEFAULT NULL::text, p_entity_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
AS $function$
DECLARE
  v_actor uuid;
  v_allowed boolean := false;
  v_sod_block boolean := false;
BEGIN
  v_actor := security.current_actor();

  IF num_nonnulls(p_entity_schema, p_entity_table, p_entity_id) NOT IN (0,3) THEN
    RAISE EXCEPTION 'AUTHZ_ENTITY_REFERENCE_INCOMPLETE';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM core.app_users u
    JOIN core.staff s ON s.id = u.staff_id AND s.is_active
    WHERE u.id = v_actor AND u.is_active AND u.staff_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'ACTOR_INACTIVE_OR_NOT_LINKED_TO_ACTIVE_STAFF';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM core.user_roles ur
    JOIN core.role_permissions rp ON rp.role_id = ur.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = v_actor
      AND ur.revoked_at IS NULL
      AND p.permission_code = p_permission_code
      AND (
        (ur.organization_id IS NULL AND ur.organizational_unit_id IS NULL
         AND ur.facility_id IS NULL)
        OR
        (p_organization_id IS NOT NULL AND ur.organization_id = p_organization_id)
        OR
        (p_organizational_unit_id IS NOT NULL AND ur.organizational_unit_id IN (
          WITH RECURSIVE unit_ancestors(id) AS (
            SELECT p_organizational_unit_id
            UNION ALL
            SELECT u.parent_unit_id
            FROM core.organizational_units u
            JOIN unit_ancestors a ON u.id = a.id
            WHERE u.parent_unit_id IS NOT NULL
          ) SELECT id FROM unit_ancestors WHERE id IS NOT NULL
        ))
        OR
        (p_facility_id IS NOT NULL AND ur.facility_id = p_facility_id)
      )
  ) INTO v_allowed;

  -- Phase 11 delegation fallback: only when the direct grant fails.
  -- Requires an APPROVED (ACTIVE) delegation, inside its time window,
  -- scoped to the requested organization/facility when restricted, for
  -- this exact permission, with the delegator still holding the permission.
  IF NOT v_allowed THEN
    SELECT EXISTS (
      SELECT 1
      FROM security.delegations d
      WHERE d.delegate_user_id = v_actor
        AND d.status = 'ACTIVE'
        AND d.starts_at <= clock_timestamp()
        AND d.ends_at >= clock_timestamp()
        AND p_permission_code = ANY (d.permission_codes)
        AND (d.organization_id IS NULL OR d.organization_id = p_organization_id)
        AND (d.facility_id IS NULL OR d.facility_id = p_facility_id)
        AND EXISTS (
          SELECT 1
          FROM core.user_roles ur
          JOIN core.role_permissions rp ON rp.role_id = ur.role_id
          JOIN core.permissions p ON p.id = rp.permission_id
          WHERE ur.user_id = d.delegator_user_id
            AND ur.revoked_at IS NULL
            AND p.permission_code = p_permission_code
        )
    ) INTO v_allowed;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'PERMISSION_OR_SCOPE_DENIED: %', p_permission_code;
  END IF;

  IF p_entity_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM security.sod_rules r
      JOIN security.authorization_action_history h
        ON h.actor_user_id = v_actor
       AND (
         (h.permission_code = r.first_permission_code
          AND p_permission_code = r.second_permission_code)
         OR
         (h.permission_code = r.second_permission_code
          AND p_permission_code = r.first_permission_code)
       )
       AND (
         (r.applies_to_same_entity
          AND h.entity_schema = p_entity_schema
          AND h.entity_table = p_entity_table
          AND h.entity_id = p_entity_id)
         OR NOT r.applies_to_same_entity
       )
      WHERE r.is_active
        AND r.is_blocking
        AND (r.effective_from IS NULL OR r.effective_from <= CURRENT_DATE)
        AND (r.effective_to IS NULL OR r.effective_to >= CURRENT_DATE)
    ) INTO v_sod_block;

    IF v_sod_block THEN
      RAISE EXCEPTION 'SOD_POLICY_BLOCKED: %', p_permission_code;
    END IF;
  END IF;

  RETURN v_actor;
END;
$function$;

-- ---------------------------------------------------------------------------
-- RI-DDG seed: independent Deputy Director General role (oversight/view only).
-- No user is assigned by this migration; no approval authority is granted.
-- Creation of the actual position/account remains an institutional decision.
-- ---------------------------------------------------------------------------
INSERT INTO core.roles (role_code, role_name_ar, role_name_en, is_system_role)
VALUES (
  'RI-DDG',
  'نائب مدير عام الرقابة والتفتيش',
  'Deputy Director General - Regulatory Inspection',
  false
)
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM core.roles r
JOIN core.permissions p ON p.permission_code IN (
  'dashboard.view',
  'reports.view',
  'audit.view',
  'workflow.tasks.view',
  'workflow.approvals.view',
  'complaints.view',
  'inspection.view',
  'inventory.view',
  'security.permissions.view'
)
WHERE r.role_code = 'RI-DDG'
ON CONFLICT DO NOTHING;

-- Catalog codes used by the delegation audit trail
-- (authorization_action_history.permission_code has an FK to this catalog).
INSERT INTO core.permissions (permission_code, description) VALUES
  ('security.delegations.create', 'Phase 11: create a time-bound delegation'),
  ('security.delegations.approve', 'Phase 11: approve a delegation'),
  ('security.delegations.reject', 'Phase 11: reject a delegation'),
  ('security.delegations.revoke', 'Phase 11: revoke a delegation')
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_role_count integer;
  v_perm_count integer;
BEGIN
  SELECT count(*) INTO v_role_count FROM core.roles WHERE role_code = 'RI-DDG';
  IF v_role_count <> 1 THEN
    RAISE EXCEPTION 'RI-DDG role seed failed (count=%)', v_role_count;
  END IF;
  SELECT count(*) INTO v_perm_count
  FROM core.role_permissions rp
  JOIN core.roles r ON r.id = rp.role_id
  WHERE r.role_code = 'RI-DDG';
  IF v_perm_count = 0 THEN
    RAISE EXCEPTION 'RI-DDG permission seed failed (no permissions assigned)';
  END IF;
  RAISE NOTICE 'PHASE11_DELEGATION_READY: delegations table active; RI-DDG seeded with % view permissions', v_perm_count;
END $$;

COMMIT;
