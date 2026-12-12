-- =============================================================================
-- SBDMA Phase 11 - Delegation Verification
-- File: SBDMA_Phase11_Delegation_Verification_v1.0.sql
-- Run with: psql -X -v ON_ERROR_STOP=1 -f <this file>
-- Runs inside a transaction and rolls back all test rows.
-- Actors (existing synthetic test users):
--   delegator = u_approver (30fa1424-60bd-469c-86cf-1acc4967f281)
--               holds workflow.approvals.decide directly
--   delegate  = u_sod      (2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7)
--               does NOT hold workflow.approvals.decide
--   approver  = phase4_active (44444444-4444-4444-4444-444444444441)
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_delegator uuid := '30fa1424-60bd-469c-86cf-1acc4967f281';
  v_delegate  uuid := '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7';
  v_approver  uuid := '44444444-4444-4444-4444-444444444441';
  v_id uuid;
  v_perm text := 'workflow.approvals.decide';
BEGIN
  -- Precondition: delegate lacks the permission directly; delegator has it.
  PERFORM set_config('app.user_id', v_delegate::text, true);
  BEGIN
    PERFORM security.require_permission(v_perm);
    RAISE EXCEPTION 'FAIL: precondition broken (delegate already has permission)';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED%' THEN
      RAISE NOTICE 'PASS: precondition - delegate denied without delegation';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected precondition error: %', SQLERRM;
    END IF;
  END;

  INSERT INTO security.delegations(
    delegator_user_id, delegate_user_id, permission_codes,
    starts_at, ends_at, status, reason
  ) VALUES (
    v_delegator, v_delegate, ARRAY[v_perm],
    clock_timestamp() - interval '1 day',
    clock_timestamp() + interval '1 day',
    'PENDING_APPROVAL', 'Phase 11 delegation verification'
  )
  RETURNING id INTO v_id;

  -- 1) PENDING_APPROVAL must not authorize.
  BEGIN
    PERFORM security.require_permission(v_perm);
    RAISE EXCEPTION 'FAIL: pending delegation authorized the delegate';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED%' THEN
      RAISE NOTICE 'PASS: pending delegation does not authorize';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected error (pending): %', SQLERRM;
    END IF;
  END;

  -- 2) ACTIVE + in-window must authorize.
  UPDATE security.delegations
     SET status = 'ACTIVE', approved_by = v_approver, approved_at = clock_timestamp()
   WHERE id = v_id;
  PERFORM security.require_permission(v_perm);
  RAISE NOTICE 'PASS: active in-window delegation authorizes';

  -- 3) Expired window must not authorize.
  UPDATE security.delegations SET ends_at = clock_timestamp() - interval '1 minute' WHERE id = v_id;
  BEGIN
    PERFORM security.require_permission(v_perm);
    RAISE EXCEPTION 'FAIL: expired delegation authorized the delegate';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED%' THEN
      RAISE NOTICE 'PASS: expired delegation does not authorize';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected error (expired): %', SQLERRM;
    END IF;
  END;

  -- 4) Revoked must not authorize.
  UPDATE security.delegations
     SET ends_at = clock_timestamp() + interval '1 day', status = 'REVOKED'
   WHERE id = v_id;
  BEGIN
    PERFORM security.require_permission(v_perm);
    RAISE EXCEPTION 'FAIL: revoked delegation authorized the delegate';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED%' THEN
      RAISE NOTICE 'PASS: revoked delegation does not authorize';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected error (revoked): %', SQLERRM;
    END IF;
  END;

  RAISE NOTICE 'ALL PHASE 11 DELEGATION CHECKS PASSED';
END $$;

ROLLBACK;
