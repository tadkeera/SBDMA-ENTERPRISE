-- =============================================================================
-- SBDMA Phase 8 - Roles & Permissions Matrix v1.0 Approval + SoD Activation
-- File: SBDMA_Phase8_Matrix_SoD_Activation_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database
-- Apply AFTER:
--   SBDMA_Local_Authentication_Schema_v1.0.sql
--   SBDMA_Authorization_Engine_v1.0.sql
--   SBDMA_Core_Transaction_Engine_v1.1.sql (or newer)
--
-- Owner decision (2026-12-10):
--   * Approve Roles & Permissions Matrix v1.0 as the operational baseline.
--   * Activate Separation of Duties (SoD).
--   * Prevent an employee from approving a transaction they created when the
--     policy requires separation.
--   * Final legal/institutional approval of the matrix remains subject to the
--     competent external review.
--
-- This migration is idempotent and safe to re-run. It does not delete data.
-- =============================================================================

BEGIN;

-- 1) Approve matrix v1.0 as the operational baseline. The original DRAFT note
--    is replaced with an explicit approval note; the row id is preserved so all
--    existing references stay valid.
UPDATE security.matrix_versions
   SET status = 'APPROVED',
       source_note = 'SBDMA Roles & Permissions Matrix v1.0 - APPROVED AS OPERATIONAL BASELINE by owner decision dated 2026-12-10; final legal/institutional review remains external.'
 WHERE version = 'v1.0';

-- 2) Activate the eight owner-approved SoD rules and remove the DRAFT prefix.
--    The permission pairs themselves are unchanged; only lifecycle status and
--    the rule code are updated.
UPDATE security.sod_rules
   SET rule_code = replace(rule_code, 'DRAFT-SOD-', 'SOD-'),
       is_active = true,
       effective_from = COALESCE(effective_from, DATE '2026-12-10'),
       effective_to = NULL,
       updated_at = clock_timestamp()
 WHERE rule_code LIKE 'DRAFT-SOD-%'
    OR rule_code LIKE 'SOD-%';

-- 3) Fail closed if the environment is not in the approved/active state, or if
--    the approval engine does not contain the self-approval guard. This makes
--    the migration a verification gate, not a blind state change.
DO $$
DECLARE
  v_status text;
  v_active_rules integer;
  v_guard_present boolean;
BEGIN
  SELECT status INTO v_status
    FROM security.matrix_versions
   WHERE version = 'v1.0';
  IF v_status IS DISTINCT FROM 'APPROVED' THEN
    RAISE EXCEPTION 'MATRIX_V1_0_NOT_APPROVED (status=%)', v_status;
  END IF;

  SELECT count(*) INTO v_active_rules
    FROM security.sod_rules
   WHERE is_active
     AND rule_code LIKE 'SOD-%'
     AND (effective_from IS NULL OR effective_from <= CURRENT_DATE)
     AND (effective_to IS NULL OR effective_to >= CURRENT_DATE);
  IF v_active_rules <> 8 THEN
    RAISE EXCEPTION 'SOD_ACTIVE_RULE_COUNT_MISMATCH (expected=8 actual=%)', v_active_rules;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'engine'
       AND p.proname = 'decide_approval'
       AND p.prosrc LIKE '%SEGREGATION_OF_DUTIES_VIOLATION%'
  ) INTO v_guard_present;
  IF NOT v_guard_present THEN
    RAISE EXCEPTION 'SELF_APPROVAL_GUARD_MISSING_IN_ENGINE_DECIDE_APPROVAL';
  END IF;

  RAISE NOTICE 'PHASE8_MATRIX_APPROVED: matrix v1.0 APPROVED; % active SoD rules; self-approval guard present', v_active_rules;
END $$;

COMMIT;
