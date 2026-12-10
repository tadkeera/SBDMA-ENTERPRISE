-- =============================================================================
-- SBDMA Authorization Engine v1.0
-- Requires: SBDMA Database Schema v2.1 + Security Database Extension v1.0
-- PostgreSQL 15+
-- =============================================================================
-- Scope semantics:
--   * all scope columns NULL: organization-wide/system-wide assignment
--   * organization_id: all records belonging to that organization
--   * organizational_unit_id: that unit and its descendant units; facilities
--     assigned to those units are included
--   * facility_id: that exact facility only (no implicit branch inheritance)
-- Resource scope values MUST be resolved by trusted backend code from the
-- target database record, never copied from client-supplied scope fields.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS security.authorization_action_history (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_user_id uuid NOT NULL REFERENCES core.app_users(id),
  permission_code text NOT NULL REFERENCES core.permissions(permission_code),
  entity_schema text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT ck_authz_action_details_object CHECK (jsonb_typeof(details) = 'object')
);

CREATE INDEX IF NOT EXISTS ix_authz_action_actor_entity
  ON security.authorization_action_history
    (actor_user_id, entity_schema, entity_table, entity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_authz_action_actor_permission
  ON security.authorization_action_history
    (actor_user_id, permission_code, occurred_at DESC);

CREATE OR REPLACE FUNCTION security.current_actor()
RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE v text;
BEGIN
  v := NULLIF(current_setting('app.user_id', true), '');
  IF v IS NULL THEN RAISE EXCEPTION 'AUTHENTICATED_ACTOR_REQUIRED'; END IF;
  RETURN v::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RAISE EXCEPTION 'INVALID_ACTOR_CONTEXT';
END;
$$;

CREATE OR REPLACE FUNCTION security.require_permission(
  p_permission_code text,
  p_organization_id uuid DEFAULT NULL,
  p_organizational_unit_id uuid DEFAULT NULL,
  p_facility_id uuid DEFAULT NULL,
  p_entity_schema text DEFAULT NULL,
  p_entity_table text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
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
        -- Global/system-wide role assignment.
        (ur.organization_id IS NULL AND ur.organizational_unit_id IS NULL
         AND ur.facility_id IS NULL)
        OR
        -- Organization assignment includes resources in that organization.
        (p_organization_id IS NOT NULL AND ur.organization_id = p_organization_id)
        OR
        -- Unit assignment includes the unit and all descendant units.
        (p_organizational_unit_id IS NOT NULL AND ur.organizational_unit_id IN (
          WITH RECURSIVE unit_tree(id) AS (
            SELECT p_organizational_unit_id
            UNION ALL
            SELECT child.id
            FROM core.organizational_units child
            JOIN unit_tree parent ON child.parent_unit_id = parent.id
            WHERE child.is_active
          ) SELECT id FROM unit_tree
        ))
        OR
        -- Facility assignment is exact-match only.
        (p_facility_id IS NOT NULL AND ur.facility_id = p_facility_id)
      )
  ) INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'PERMISSION_OR_SCOPE_DENIED: %', p_permission_code;
  END IF;

  -- A SoD rule is checked against completed business actions, not merely
  -- previous authorization attempts. Commands must record success in the
  -- same transaction using security.record_authorized_action().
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
$$;

CREATE OR REPLACE FUNCTION security.record_authorized_action(
  p_permission_code text,
  p_entity_schema text,
  p_entity_table text,
  p_entity_id uuid,
  p_organization_id uuid DEFAULT NULL,
  p_organizational_unit_id uuid DEFAULT NULL,
  p_facility_id uuid DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS bigint
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  v_actor uuid;
  v_id bigint;
  v_request_id text;
BEGIN
  IF p_entity_schema IS NULL OR p_entity_table IS NULL OR p_entity_id IS NULL THEN
    RAISE EXCEPTION 'AUTHZ_ENTITY_REFERENCE_REQUIRED';
  END IF;
  IF jsonb_typeof(COALESCE(p_details, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'AUTHZ_ACTION_DETAILS_MUST_BE_OBJECT';
  END IF;

  v_actor := security.require_permission(
    p_permission_code, p_organization_id, p_organizational_unit_id,
    p_facility_id, p_entity_schema, p_entity_table, p_entity_id
  );
  v_request_id := NULLIF(current_setting('app.request_id', true), '');

  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table,
    entity_id, request_id, details
  ) VALUES (
    v_actor, p_permission_code, p_entity_schema, p_entity_table,
    p_entity_id, v_request_id, COALESCE(p_details, '{}'::jsonb)
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Preserve the existing one-argument transaction-engine API, but make its
-- semantics explicitly global-scope only. Scoped commands must call the
-- scoped overload below with scope loaded from the target record.
CREATE OR REPLACE FUNCTION engine.require_permission(p_permission_code text)
RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN security.require_permission(p_permission_code);
END;
$$;

CREATE OR REPLACE FUNCTION engine.require_permission(
  p_permission_code text,
  p_organization_id uuid,
  p_organizational_unit_id uuid,
  p_facility_id uuid,
  p_entity_schema text,
  p_entity_table text,
  p_entity_id uuid
)
RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN security.require_permission(
    p_permission_code, p_organization_id, p_organizational_unit_id,
    p_facility_id, p_entity_schema, p_entity_table, p_entity_id
  );
END;
$$;

COMMIT;

-- Deployment hardening (execute as DBA after confirming runtime DB role name):
-- REVOKE UPDATE, DELETE, TRUNCATE ON security.authorization_action_history FROM sbdma_app;
-- GRANT SELECT, INSERT ON security.authorization_action_history TO sbdma_app;
-- GRANT USAGE, SELECT ON SEQUENCE security.authorization_action_history_id_seq TO sbdma_app;
-- Do not grant the runtime role ownership of security schemas or policy tables.
