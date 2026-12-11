-- =============================================================================
-- SBDMA Phase 8 - Matrix / SoD / Self-Approval Verification
-- File: SBDMA_Phase8_SoD_Verification_v1.0.sql
-- Run with: psql -X -v ON_ERROR_STOP=1 -f <this file>
-- Any failed assertion raises an exception and stops the run.
-- =============================================================================

\set ON_ERROR_STOP on

-- 1) Matrix v1.0 is approved and all eight SoD rules are active, final-coded,
--    and reference existing permission codes.
DO $$
DECLARE
  v_status text;
  v_active integer;
  v_draft integer;
  v_bad_permission integer;
BEGIN
  SELECT status INTO v_status FROM security.matrix_versions WHERE version = 'v1.0';
  IF v_status IS DISTINCT FROM 'APPROVED' THEN
    RAISE EXCEPTION 'FAIL: matrix v1.0 status is %, expected APPROVED', v_status;
  END IF;

  SELECT count(*) INTO v_active
    FROM security.sod_rules
   WHERE is_active AND rule_code LIKE 'SOD-%';
  IF v_active <> 8 THEN
    RAISE EXCEPTION 'FAIL: active SOD-* rules = %, expected 8', v_active;
  END IF;

  SELECT count(*) INTO v_draft
    FROM security.sod_rules
   WHERE rule_code LIKE 'DRAFT-SOD-%';
  IF v_draft <> 0 THEN
    RAISE EXCEPTION 'FAIL: % DRAFT-SOD-* rules still exist', v_draft;
  END IF;

  SELECT count(*) INTO v_bad_permission
    FROM security.sod_rules r
   WHERE NOT EXISTS (SELECT 1 FROM core.permissions p WHERE p.permission_code = r.first_permission_code)
      OR NOT EXISTS (SELECT 1 FROM core.permissions p WHERE p.permission_code = r.second_permission_code);
  IF v_bad_permission <> 0 THEN
    RAISE EXCEPTION 'FAIL: % SoD rules reference missing permission codes', v_bad_permission;
  END IF;

  RAISE NOTICE 'PASS: matrix APPROVED, 8 active SOD-* rules, all permission codes exist';
END $$;

-- 2) Self-approval is blocked by engine.decide_approval. The test uses the
--    existing PENDING approval whose requester and assignee are the same actor
--    (u_approver). The decision must not be recorded.
DO $$
DECLARE
  v_actor uuid := '30fa1424-60bd-469c-86cf-1acc4967f281';
  v_approval uuid;
  v_idempotency text := 'phase8-sod-self-' || gen_random_uuid()::text;
BEGIN
  PERFORM set_config('app.user_id', v_actor::text, true);

  SELECT id INTO v_approval
    FROM workflow.approvals
   WHERE requested_by = v_actor
     AND assigned_to = v_actor
     AND decision = 'PENDING'
   ORDER BY created_at
   LIMIT 1;

  IF v_approval IS NULL THEN
    RAISE EXCEPTION 'FAIL: no self-assigned PENDING approval found for test actor';
  END IF;

  BEGIN
    PERFORM engine.decide_approval(
      v_approval,
      'APPROVED',
      'Phase 8 self-approval verification',
      'workflow.approvals.decide',
      v_idempotency
    );
    RAISE EXCEPTION 'FAIL: self-approval was allowed for approval %', v_approval;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'SEGREGATION_OF_DUTIES_VIOLATION' THEN
      RAISE NOTICE 'PASS: self-approval blocked (SEGREGATION_OF_DUTIES_VIOLATION)';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected error during self-approval test: %', SQLERRM;
    END IF;
  END;
END $$;

-- 3) Database-level SoD enforcement: with an active blocking rule, an actor
--    who already performed the first action on an entity cannot perform the
--    paired action on the same entity. A different entity must still pass.
--    The temporary rule/history are rolled back at the end.
BEGIN;

INSERT INTO security.sod_rules(
  rule_code, rule_name_ar, rule_name_en,
  first_permission_code, second_permission_code,
  applies_to_same_entity, is_blocking, is_active, effective_from
) VALUES (
  'TEST-SOD-PHASE8', 'اختبار فصل المهام', 'Phase 8 SoD verification rule',
  'test.sod.first', 'test.sod.second',
  true, true, true, CURRENT_DATE
);

INSERT INTO security.authorization_action_history(
  actor_user_id, permission_code, entity_schema, entity_table, entity_id
) VALUES (
  '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7', 'test.sod.first',
  'test', 'phase8_sod_entity', '00000000-0000-4000-8000-000000000008'
);

SELECT set_config('app.user_id', '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7', true);

DO $$
BEGIN
  BEGIN
    PERFORM security.require_permission(
      'test.sod.second', NULL, NULL, NULL,
      'test', 'phase8_sod_entity', '00000000-0000-4000-8000-000000000008'
    );
    RAISE EXCEPTION 'FAIL: paired action on the same entity was allowed';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM = 'SOD_POLICY_BLOCKED: test.sod.second' THEN
      RAISE NOTICE 'PASS: same-entity paired action blocked (SOD_POLICY_BLOCKED)';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected error in same-entity SoD test: %', SQLERRM;
    END IF;
  END;

  PERFORM security.require_permission(
    'test.sod.second', NULL, NULL, NULL,
    'test', 'phase8_sod_entity', '00000000-0000-4000-8000-000000000009'
  );
  RAISE NOTICE 'PASS: different-entity paired action allowed';
END $$;

ROLLBACK;

DO $$ BEGIN RAISE NOTICE 'ALL PHASE 8 SOD CHECKS PASSED'; END $$;
