BEGIN;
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
        -- Corrected: the assigned unit must be the resource unit or an ancestor.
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
DO $$
BEGIN
  PERFORM set_config('app.user_id', phase2.id('u_unit_a')::text, true);
  BEGIN
    PERFORM engine.authorize_inspection_action(phase2.id('inspection_a'),'inspection.close');
    RAISE NOTICE 'FIX_PROBE_DESCENDANT: ALLOWED';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FIX_PROBE_DESCENDANT: DENIED -> %', SQLERRM;
  END;
  BEGIN
    PERFORM engine.authorize_inspection_action(phase2.id('inspection_b'),'inspection.close');
    RAISE NOTICE 'FIX_PROBE_SIBLING: ALLOWED';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'FIX_PROBE_SIBLING: DENIED -> %', SQLERRM;
  END;
END $$;
ROLLBACK;