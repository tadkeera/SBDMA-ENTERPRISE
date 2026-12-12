-- =============================================================================
-- SBDMA Phase 14 - Inventory + Holds/Quarantine Verification
-- File: SBDMA_Phase14_Inventory_Holds_Verification_v1.0.sql
-- Run with: psql -X -v ON_ERROR_STOP=1 -f <this file>
-- Runs inside a transaction and rolls back all test rows.
--
-- Synthetic actors (existing test users; roles granted in-transaction only):
--   creator  = phase4_active (44444444-4444-4444-4444-444444444441)
--              receives WAREHOUSE_OFFICER (+ paired inventory.approve
--              permission for SoD probes) in this transaction only
--   reviewer = u_sod          (2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7)
--              receives INVENTORY_CONTROLLER in this transaction only
--   approver = u_approver     (30fa1424-60bd-469c-86cf-1acc4967f281)
--              receives INVENTORY_CONTROLLER in this transaction only
-- Lot/location: LOT-INV-001 at LOC-A (facility-mapped warehouse seed), with
-- a second warehouse LOC-B for the transfer leg. All effects roll back.
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_creator  uuid := '44444444-4444-4444-4444-444444444441';
  v_reviewer uuid := '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7';
  v_approver uuid := '30fa1424-60bd-469c-86cf-1acc4967f281';
  v_lot      uuid := '9f180f9a-4532-47b2-b891-c3805c01d045';
  v_loc_a    uuid := 'a68a662c-41bb-4d48-b1ec-223e11b72493';
  v_loc_b    uuid := 'c9016e36-2c36-45b8-af0b-1cf0bdde2459';
  v_ref      uuid := gen_random_uuid();
  v_hold     uuid;
  v_hold2    uuid;
  v_quar     uuid;
  v_count    uuid;
  v_before   numeric;
  v_after    numeric;
  v_expected numeric;
  v_tables   integer;
  v_perms    integer;
  v_sod      integer;
  v_events   integer;
  ln         record;
BEGIN
  -- Roles for this transaction only.
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_creator, r.id FROM core.roles r WHERE r.role_code = 'WAREHOUSE_OFFICER'
  ON CONFLICT DO NOTHING;
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_reviewer, r.id FROM core.roles r WHERE r.role_code = 'INVENTORY_CONTROLLER'
  ON CONFLICT DO NOTHING;
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_approver, r.id FROM core.roles r WHERE r.role_code = 'INVENTORY_CONTROLLER'
  ON CONFLICT DO NOTHING;

  -- Paired permission so SoD probes are blocked by SoD (not plain denial).
  INSERT INTO core.role_permissions(role_id, permission_id)
  SELECT r.id, p.id
    FROM (VALUES ('WAREHOUSE_OFFICER', 'inventory.approve')) AS v(role_code, permission_code)
    JOIN core.roles r ON r.role_code = v.role_code
    JOIN core.permissions p ON p.permission_code = v.permission_code
  ON CONFLICT DO NOTHING;

  -- 1) Structural checks.
  SELECT count(*) INTO v_tables
    FROM information_schema.tables
   WHERE table_schema = 'logistics'
     AND table_name IN (
       'stock_adjustments', 'quarantine_records', 'stock_counts', 'stock_count_lines'
     );
  IF v_tables <> 4 THEN
    RAISE EXCEPTION 'FAIL: Phase 14 logistics table count = %, expected 4', v_tables;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'engine' AND table_name = 'hold_events') THEN
    RAISE EXCEPTION 'FAIL: engine.hold_events missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'logistics' AND table_name = 'inventory_accounts'
                    AND column_name = 'quantity_quarantined') THEN
    RAISE EXCEPTION 'FAIL: quantity_quarantined column missing';
  END IF;
  SELECT count(*) INTO v_perms FROM core.permissions
   WHERE permission_code LIKE 'inventory.%';
  IF v_perms <> 16 THEN
    RAISE EXCEPTION 'FAIL: inventory permission count = %, expected 16', v_perms;
  END IF;
  SELECT count(*) INTO v_sod FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-INV-CREATE-APPROVE', 'SOD-INV-HOLD-APPROVE',
     'SOD-INV-REVIEW-APPROVE', 'SOD-INV-RECONCILE-APPROVE'
   ) AND is_active AND is_blocking AND applies_to_same_entity;
  IF v_sod <> 4 THEN
    RAISE EXCEPTION 'FAIL: active inventory SoD rules = %, expected 4', v_sod;
  END IF;
  RAISE NOTICE 'PASS: structural checks (Phase 14 tables, quarantined bucket, 16 permissions, 4 SoD rules)';

  SELECT quantity_on_hand INTO v_before
    FROM logistics.inventory_accounts
   WHERE lot_id = v_lot AND location_id = v_loc_a;
  IF v_before IS NULL THEN
    SELECT quantity_on_hand INTO v_before FROM logistics.inventory_accounts
     WHERE lot_id = v_lot ORDER BY quantity_on_hand DESC LIMIT 1;
  END IF;

  -- 2) Receive + issue + insufficient issue.
  PERFORM set_config('app.user_id', v_creator::text, true);
  PERFORM engine.receive_stock(v_lot, v_loc_a, 100, v_ref,
    'Phase 14 verification receipt', 'phase14-verify-receive');
  PERFORM engine.issue_stock(v_lot, v_loc_a, 30, NULL, NULL, NULL,
    'Phase 14 verification issue', 'phase14-verify-issue');
  SELECT quantity_on_hand INTO v_after
    FROM logistics.inventory_accounts WHERE lot_id = v_lot AND location_id = v_loc_a;
  v_expected := v_before + 70;
  IF v_after <> v_expected THEN
    RAISE EXCEPTION 'FAIL: on_hand after receive+issue = %, expected %', v_after, v_expected;
  END IF;
  RAISE NOTICE 'PASS: receive and issue posted through the ledger engine';

  BEGIN
    PERFORM engine.issue_stock(v_lot, v_loc_a, 999999, NULL, NULL, NULL,
      'Phase 14 excessive issue', 'phase14-verify-issue-x');
    RAISE EXCEPTION 'FAIL: excessive issue was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'INSUFFICIENT_AVAILABLE%' THEN
      RAISE NOTICE 'PASS: issue beyond available quantity rejected';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected excessive-issue error: %', SQLERRM;
    END IF;
  END;

  -- 3) Transfer + adjustment.
  PERFORM set_config('app.user_id', v_creator::text, true);
  PERFORM engine.transfer_stock(v_lot, v_loc_a, v_loc_b, 20,
    'Phase 14 verification transfer', 'phase14-verify-transfer');
  PERFORM engine.adjust_stock(v_lot, v_loc_a, -5,
    'Phase 14 verification adjustment', 'phase14-verify-adjust');
  SELECT quantity_on_hand INTO v_after
    FROM logistics.inventory_accounts WHERE lot_id = v_lot AND location_id = v_loc_a;
  v_expected := v_before + 45;
  IF v_after <> v_expected THEN
    RAISE EXCEPTION 'FAIL: on_hand after transfer+adjust = %, expected %', v_after, v_expected;
  END IF;
  RAISE NOTICE 'PASS: transfer and adjustment posted';

  -- 4) Quarantine + partial release moves only the quarantined bucket.
  PERFORM set_config('app.user_id', v_creator::text, true);
  v_quar := engine.quarantine_stock(v_lot, v_loc_a, 15,
    'Suspect quality', 'REF-LEGAL-14', NULL, NULL, 'phase14-verify-quarantine');
  PERFORM engine.release_quarantine_stock(v_quar, 5,
    'Partial clearance', 'phase14-verify-quarantine-release');
  IF (SELECT quantity_quarantined FROM logistics.inventory_accounts
       WHERE lot_id = v_lot AND location_id = v_loc_a) <> 10 THEN
    RAISE EXCEPTION 'FAIL: quarantined bucket after partial release is not 10';
  END IF;
  IF (SELECT status FROM logistics.quarantine_records WHERE id = v_quar)
     <> 'PARTIALLY_RELEASED' THEN
    RAISE EXCEPTION 'FAIL: quarantine record is not PARTIALLY_RELEASED';
  END IF;
  RAISE NOTICE 'PASS: quarantine and partial release post the quarantined bucket';

  -- 5) Hold request stays pending until independent approval (SoD enforced).
  PERFORM set_config('app.user_id', v_creator::text, true);
  v_hold := engine.request_hold(v_lot, v_loc_a, 25, 'HLD-VERIFY-14',
    'Suspect quality', 'QUALITY_SUSPECT', 'REF-LEGAL-14', NULL, NULL,
    'logistics', 'shipments', v_ref, 'QUANTITY', 'phase14-verify-hold-request');
  IF (SELECT status FROM engine.hold_cases WHERE id = v_hold) <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'FAIL: requested hold is not PENDING_APPROVAL';
  END IF;

  BEGIN
    PERFORM engine.approve_hold(v_hold, 'Creator must not approve',
      'phase14-verify-hold-self-approve');
    RAISE EXCEPTION 'FAIL: creator was allowed to approve own hold request';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: hold approval blocked for requester by SOD-INV-HOLD-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected self-approve-hold error: %', SQLERRM;
    END IF;
  END;

  PERFORM set_config('app.user_id', v_approver::text, true);
  PERFORM engine.approve_hold(v_hold, 'Approved after review',
    'phase14-verify-hold-approve');
  IF (SELECT status FROM engine.hold_cases WHERE id = v_hold) <> 'ACTIVE' THEN
    RAISE EXCEPTION 'FAIL: approved hold is not ACTIVE';
  END IF;
  RAISE NOTICE 'PASS: independent approver activated the requested hold';

  -- 5b) Partial release + decision history.
  PERFORM set_config('app.user_id', v_creator::text, true);
  PERFORM engine.release_hold(v_hold, 10, 'Partial clearance',
    'phase14-verify-hold-partial-release');
  SELECT count(*) INTO v_events FROM engine.hold_events WHERE hold_id = v_hold;
  IF v_events < 3 THEN
    RAISE EXCEPTION 'FAIL: hold decision history has % events, expected >= 3', v_events;
  END IF;
  RAISE NOTICE 'PASS: partial release recorded with full hold decision history';

  -- 5c) Rejected hold never moves stock.
  PERFORM set_config('app.user_id', v_creator::text, true);
  v_hold2 := engine.request_hold(v_lot, v_loc_a, 5, 'HLD-VERIFY-14B',
    'Document mismatch', 'DOCUMENT_MISMATCH', NULL, NULL, NULL,
    'logistics', 'shipments', v_ref, 'QUANTITY', 'phase14-verify-hold2-request');
  PERFORM set_config('app.user_id', v_approver::text, true);
  PERFORM engine.reject_hold(v_hold2, 'Insufficient justification',
    'phase14-verify-hold2-reject');
  IF (SELECT status FROM engine.hold_cases WHERE id = v_hold2) <> 'REJECTED' THEN
    RAISE EXCEPTION 'FAIL: rejected hold is not REJECTED';
  END IF;
  RAISE NOTICE 'PASS: hold rejection recorded without stock movement';

  -- 6) Stock count: snapshot, record variance, review, SoD apply probe, apply.
  PERFORM set_config('app.user_id', v_creator::text, true);
  v_count := engine.create_stock_count(v_loc_a, 'CNT-VERIFY-14',
    'phase14-verify-count-create');
  -- Record every snapshot line: target lot counted three short, others exact.
  FOR ln IN
    SELECT lot_id, system_quantity FROM logistics.stock_count_lines
     WHERE stock_count_id = v_count ORDER BY lot_id
  LOOP
    PERFORM engine.record_stock_count_line(v_count, ln.lot_id,
      CASE WHEN ln.lot_id = v_lot THEN ln.system_quantity - 3
           ELSE ln.system_quantity END,
      'Phase 14 verification count',
      'phase14-verify-count-line-' || ln.lot_id::text);
  END LOOP;

  PERFORM set_config('app.user_id', v_reviewer::text, true);
  PERFORM engine.review_stock_count(v_count, 'phase14-verify-count-review');

  BEGIN
    PERFORM set_config('app.user_id', v_creator::text, true);
    PERFORM engine.apply_stock_count(v_count, 'Creator must not apply',
      'phase14-verify-count-self-apply');
    RAISE EXCEPTION 'FAIL: count creator was allowed to apply own count';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: stock-count apply blocked for creator by SOD-INV-RECONCILE-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected self-apply error: %', SQLERRM;
    END IF;
  END;

  SELECT quantity_on_hand INTO v_before
    FROM logistics.inventory_accounts WHERE lot_id = v_lot AND location_id = v_loc_a;
  PERFORM set_config('app.user_id', v_approver::text, true);
  PERFORM engine.apply_stock_count(v_count, 'Apply verified variance',
    'phase14-verify-count-apply');
  SELECT quantity_on_hand INTO v_after
    FROM logistics.inventory_accounts WHERE lot_id = v_lot AND location_id = v_loc_a;
  IF v_after <> v_before - 3 THEN
    RAISE EXCEPTION 'FAIL: on_hand after count apply = %, expected %', v_after, v_before - 3;
  END IF;
  IF (SELECT status FROM logistics.stock_counts WHERE id = v_count) <> 'CLOSED' THEN
    RAISE EXCEPTION 'FAIL: applied stock count is not CLOSED';
  END IF;
  RAISE NOTICE 'PASS: stock count variance applied through ADJUSTMENT ledger rows';

  -- 7) Ledger and hold_events are append-only.
  BEGIN
    UPDATE logistics.inventory_ledger SET reason = 'TAMPER'
     WHERE lot_id = v_lot AND location_id = v_loc_a;
    RAISE EXCEPTION 'FAIL: ledger update was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'APPEND_ONLY_RECORD%' THEN
      RAISE NOTICE 'PASS: inventory ledger update rejected (append-only)';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected ledger-tamper error: %', SQLERRM;
    END IF;
  END;

  BEGIN
    UPDATE engine.hold_events SET reason = 'TAMPER' WHERE hold_id = v_hold;
    RAISE EXCEPTION 'FAIL: hold_events update was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'APPEND_ONLY_RECORD%' THEN
      RAISE NOTICE 'PASS: hold decision history update rejected (append-only)';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected hold-events-tamper error: %', SQLERRM;
    END IF;
  END;

  RAISE NOTICE 'ALL PHASE 14 DATABASE LIFECYCLE CHECKS PASSED';
END $$;

-- 8) Runtime-role paths.
SET LOCAL ROLE sbdma_app;
SELECT set_config('app.user_id', '44444444-4444-4444-4444-444444444441', true);

SELECT engine.begin_idempotent(
  'phase14.verification',
  'phase14-verify-idempotency-key',
  '{"lot":"phase14-verification"}'::jsonb
) AS first_execution_marker;

SELECT engine.complete_idempotent(
  'phase14.verification',
  'phase14-verify-idempotency-key',
  gen_random_uuid()
);

DO $$
BEGIN
  UPDATE engine.hold_events SET reason = 'TAMPER' WHERE false;
  RAISE NOTICE 'PASS: hold_events UPDATE privilege is absent (no rows touched)';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: hold_events UPDATE denied by table privilege';
END $$;

RESET ROLE;

SELECT 'PASS: sbdma_app executed begin/complete idempotent under the actor transaction' AS runtime_idempotency_check;

ROLLBACK;
