-- =============================================================================
-- SBDMA Phase 2 - Core Transaction Engine critical tests (SQL)
-- Target: sbdma_test on 127.0.0.1:55432 only.
-- Prerequisite: 00_fixtures.sql has been applied and phase2.results is empty.
--
-- Coverage: 29 of the 31 critical tests.
--   INV-009 and INV-010 are concurrency tests executed by the PowerShell
--   harness because they require two simultaneous database sessions.
--   REG-01..REG-04 are executed separately by 03_regression_tests.sql and the
--   kill-client harness.
--
-- Each test runs in its own subtransaction. Expected errors are asserted with
-- phase2.expect_error(); unexpected errors are recorded as FAIL and do not
-- destroy the results of earlier tests.
-- =============================================================================
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF (SELECT count(*) FROM phase2.ids) = 0 THEN
    RAISE EXCEPTION 'RUN 00_fixtures.sql FIRST';
  END IF;
  IF EXISTS (SELECT 1 FROM phase2.results) THEN
    RAISE EXCEPTION 'phase2.results IS NOT EMPTY; RESTORE A CLEAN FIXTURE DATABASE BEFORE RERUN';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Setup: role for the disposition path and stock needed by later tests.
-- -----------------------------------------------------------------------------
DO $$
DECLARE v_hold uuid;
BEGIN
  -- A laboratory disposition releases a warehouse hold, so the approver needs
  -- both laboratory.disposition.apply and inventory.release_hold in this
  -- synthetic scenario.
  PERFORM phase2.grant_role('u_lab_approver','r_global_inv');

  PERFORM phase2.actor('u_receiver');
  PERFORM engine.receive_stock(
    phase2.id('lot_trn'),phase2.id('loc_a'),100,phase2.id('shipment1'),
    'TRN setup receipt','setup-trn-receive-100');
  PERFORM engine.receive_stock(
    phase2.id('lot_lab'),phase2.id('loc_a'),50,phase2.id('shipment2'),
    'LAB setup receipt','setup-lab-receive-50');

  PERFORM phase2.actor('u_holder');
  v_hold := engine.place_hold(
    phase2.id('lot_lab'),phase2.id('loc_a'),20,'HOLD-LAB-SETUP',
    'LAB setup hold','synthetic','fixtures',NULL,'setup-lab-hold-20');
  PERFORM phase2.assert(v_hold IS NOT NULL,'LAB setup hold must be created');

  PERFORM phase2.create_lab_result(
    'result_inconclusive','lot_lab','lab_a','u_lab_analyst','u_lab_reviewer');

  RAISE NOTICE 'SETUP OK: lab disposition role grant, lot_trn=100, lot_lab=50, hold=20';
END $$;

-- =============================================================================
-- INV-001 .. INV-008, INV-011
-- =============================================================================

DO $$
DECLARE v_tx uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_receiver');
    v_tx := engine.receive_stock(
      phase2.id('lot_inv'),phase2.id('loc_a'),100,phase2.id('shipment1'),
      'INV-001 synthetic receipt','inv001-receive-100');
    PERFORM phase2.assert(v_tx IS NOT NULL,'transaction id returned');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=0 AND quantity_reserved=0
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'account must be 100 on hand, 0 held, 0 reserved');
    PERFORM phase2.assert((
      SELECT count(*)=1 FROM logistics.inventory_ledger
      WHERE lot_id=phase2.id('lot_inv')
    ),'exactly one ledger row');
    PERFORM phase2.record_pass('INV-001','Receive 100: on_hand=100, held=0, reserved=0, one ledger row');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-001',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_hold uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_holder');
    v_hold := engine.place_hold(
      phase2.id('lot_inv'),phase2.id('loc_a'),30,'HOLD-INV-002',
      'INV-002 synthetic hold','synthetic','fixtures',NULL,'inv002-hold-30');
    PERFORM phase2.assert(v_hold IS NOT NULL,'hold id returned');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=30 AND quantity_reserved=0
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'account must be on_hand=100, held=30, reserved=0');
    PERFORM phase2.assert((
      SELECT status='ACTIVE' AND released_quantity=0 FROM engine.hold_cases
      WHERE id=v_hold
    ),'hold case must be ACTIVE with 0 released');
    PERFORM phase2.record_pass('INV-002','Hold 30: on_hand=100, held=30, available=70');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-002',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_hold uuid;
BEGIN
  BEGIN
    SELECT id INTO v_hold FROM engine.hold_cases WHERE hold_no='HOLD-INV-002';
    PERFORM phase2.actor('u_holder');
    PERFORM engine.release_hold(v_hold,10,'INV-003 release 10','inv003-release-10');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=20
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'held must drop to 20');
    PERFORM phase2.assert((
      SELECT status='PARTIALLY_RELEASED' AND released_quantity=10
      FROM engine.hold_cases WHERE id=v_hold
    ),'hold must be PARTIALLY_RELEASED with 10 released');
    PERFORM phase2.record_pass('INV-003','Release 10: held=20, hold PARTIALLY_RELEASED');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-003',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_hold uuid;
BEGIN
  BEGIN
    SELECT id INTO v_hold FROM engine.hold_cases WHERE hold_no='HOLD-INV-002';
    PERFORM phase2.actor('u_holder');
    PERFORM engine.release_hold(v_hold,20,'INV-004 release remaining 20','inv004-release-20');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=0
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'held must drop to 0');
    PERFORM phase2.assert((
      SELECT status='RELEASED' AND released_quantity=30
      FROM engine.hold_cases WHERE id=v_hold
    ),'hold must be RELEASED with 30 released');
    PERFORM phase2.record_pass('INV-004','Release remaining 20: held=0, hold RELEASED');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-004',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_hold uuid; v_tx uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_holder');
    v_hold := engine.place_hold(
      phase2.id('lot_inv'),phase2.id('loc_a'),20,'HOLD-INV-005',
      'INV-005 synthetic hold','synthetic','fixtures',NULL,'inv005-hold-20');
    PERFORM phase2.actor('u_transport');
    v_tx := engine.reserve_stock(
      phase2.id('lot_inv'),phase2.id('loc_a'),60,phase2.id('line_inv'),
      'inv005-reserve-60');
    PERFORM phase2.assert(v_tx IS NOT NULL,'reservation transaction returned');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=20 AND quantity_reserved=60
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'account must be on_hand=100, held=20, reserved=60');
    PERFORM phase2.assert((
      SELECT reserved_quantity=60 FROM transport.permit_lines WHERE id=phase2.id('line_inv')
    ),'permit line reserved_quantity must be 60');
    PERFORM phase2.record_pass('INV-005','Hold 20 then reserve 60: allowed, available=20');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-005',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_before bigint;
BEGIN
  BEGIN
    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv'));
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.reserve_stock(%L,%L,%s,%L,%L)',
        phase2.id('lot_inv'),phase2.id('loc_a'),30,phase2.id('line_inv'),'inv006-reserve-30'),
      'ALLOCATED_STOCK_EXCEEDS_ON_HAND');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_held=20 AND quantity_reserved=60
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'account must be unchanged');
    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv')
    ),'no extra ledger row');
    PERFORM phase2.record_pass('INV-006','Reserve 30 with 20 available: rejected, account and ledger unchanged');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-006',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_tx uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_transport');
    v_tx := engine.dispatch_permit_line(phase2.id('line_inv'),25,'inv007-dispatch-25');
    PERFORM phase2.assert(v_tx IS NOT NULL,'dispatch transaction returned');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=75 AND quantity_reserved=35 AND quantity_held=20
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'account must be on_hand=75, reserved=35, held=20');
    PERFORM phase2.assert((
      SELECT dispatched_quantity=25 AND reserved_quantity=60
      FROM transport.permit_lines WHERE id=phase2.id('line_inv')
    ),'line must show 25 dispatched of 60 reserved');
    PERFORM phase2.record_pass('INV-007','Dispatch 25 of 60 reserved: on_hand=75, reserved=35');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-007',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_before_account numeric; v_before_ledger bigint;
BEGIN
  BEGIN
    SELECT quantity_on_hand INTO v_before_account
    FROM logistics.inventory_accounts
    WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a');
    v_before_ledger := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv'));
    PERFORM phase2.actor('u_destroyer');
    PERFORM phase2.expect_error(
      format('SELECT engine.destroy_stock(%L,%L,%L,%s,%L,%L,%L,%L)',
        phase2.id('recall_inv'),phase2.id('lot_inv'),phase2.id('loc_a'),1000,
        phase2.id('decision_inv'),phase2.id('evidence_rec'),
        'INV-008 destruction over available stock','inv008-destroy-1000'),
      'INSUFFICIENT_ON_HAND');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=v_before_account
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'on_hand must be unchanged');
    PERFORM phase2.assert((
      SELECT count(*)=v_before_ledger FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv')
    ),'ledger must be unchanged');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM engine.recall_actions WHERE recall_case_id=phase2.id('recall_inv')
    ),'no recall action may be inserted');
    PERFORM phase2.record_pass('INV-008','Destruction of 1000 with 75 on hand: rejected, no partial writes');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-008',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_original uuid; v_replay uuid; v_before bigint;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_receiver');
    SELECT transaction_id INTO v_original
    FROM logistics.inventory_ledger WHERE idempotency_key='inv001-receive-100';
    PERFORM phase2.assert(v_original IS NOT NULL,'original INV-001 transaction exists');

    v_replay := engine.receive_stock(
      phase2.id('lot_inv'),phase2.id('loc_a'),100,phase2.id('shipment1'),
      'INV-001 synthetic receipt','inv001-receive-100');
    PERFORM phase2.assert(v_replay=v_original,'exact replay must return the original transaction id');

    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv'));
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_inv'),phase2.id('loc_a'),99,phase2.id('shipment1'),
        'INV-001 synthetic receipt','inv001-receive-100'),
      'IDEMPOTENCY_CONFLICT');

    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.reserve_stock(%L,%L,%s,%L,%L)',
        phase2.id('lot_inv'),phase2.id('loc_a'),5,phase2.id('line_inv'),'inv001-receive-100'),
      'IDEMPOTENCY_CONFLICT');

    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_inv')
    ),'no second posting under a reused key');
    PERFORM phase2.assert((
      SELECT quantity_reserved=35 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_inv') AND location_id=phase2.id('loc_a')
    ),'reserved must stay 35');
    PERFORM phase2.record_pass('INV-011','Exact replay returns original tx; changed payload and changed movement raise IDEMPOTENCY_CONFLICT; no second posting');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('INV-011',SQLERRM);
  END;
END $$;

-- =============================================================================
-- TRN-001 .. TRN-006
-- =============================================================================

DO $$
DECLARE v_before bigint;
BEGIN
  BEGIN
    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_trn'));
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.reserve_stock(%L,%L,%s,%L,%L)',
        phase2.id('lot_trn'),phase2.id('loc_a'),60,phase2.id('line_trn2'),'trn001-reserve-60'),
      'PERMIT_LINE_RESERVATION_EXCEEDS_REQUEST');
    PERFORM phase2.assert((
      SELECT quantity_reserved=0 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_trn') AND location_id=phase2.id('loc_a')
    ),'no reservation may remain');
    PERFORM phase2.assert((
      SELECT reserved_quantity=0 FROM transport.permit_lines WHERE id=phase2.id('line_trn2')
    ),'permit line must not be updated');
    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_trn')
    ),'ledger must be unchanged');
    PERFORM phase2.record_pass('TRN-001','Reserve 60 against a permit line requesting 50: rejected, no stock reservation');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-001',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_tx uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_transport');
    v_tx := engine.reserve_stock(
      phase2.id('lot_trn'),phase2.id('loc_a'),50,phase2.id('line_trn1'),'trn002-reserve-50');
    PERFORM phase2.assert(v_tx IS NOT NULL,'reserve 50 succeeded');
    v_tx := engine.dispatch_permit_line(phase2.id('line_trn1'),30,'trn002-dispatch-30');
    PERFORM phase2.assert(v_tx IS NOT NULL,'dispatch 30 succeeded');
    PERFORM phase2.expect_error(
      format('SELECT engine.unreserve_stock(%L,%s,%L,%L)',
        phase2.id('line_trn1'),30,'TRN-002 unreserve dispatched quantity','trn002-unreserve-30'),
      'INVALID_UNRESERVE_QUANTITY');
    PERFORM phase2.assert((
      SELECT quantity_reserved=20 AND quantity_on_hand=70
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_trn') AND location_id=phase2.id('loc_a')
    ),'account must stay on_hand=70, reserved=20');
    PERFORM phase2.assert((
      SELECT reserved_quantity=50 AND dispatched_quantity=30
      FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'line must stay 50 reserved / 30 dispatched');
    PERFORM phase2.record_pass('TRN-002','Unreserve 30 of dispatched quantity: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-002',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_before bigint;
BEGIN
  BEGIN
    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_trn'));
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.dispatch_permit_line(%L,%s,%L)',
        phase2.id('line_trn1'),25,'trn003-dispatch-25'),
      'DISPATCH_EXCEEDS_RESERVED');
    PERFORM phase2.assert((
      SELECT dispatched_quantity=30 FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'dispatched quantity must stay 30');
    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_trn')
    ),'ledger must be unchanged');
    PERFORM phase2.record_pass('TRN-003','Dispatch 25 with 20 available to dispatch: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-003',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_permit_line(%L,%L,%s,%L,%L)',
        phase2.id('line_trn1'),phase2.id('loc_dest'),40,phase2.id('receipt_trn1'),'trn004-receive-40'),
      'RECEIPT_EXCEEDS_DISPATCH');
    PERFORM phase2.assert((
      SELECT received_quantity=0 FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'received quantity must stay 0');
    PERFORM phase2.record_pass('TRN-004','Receive 40 against 30 dispatched: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-004',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_permit_line(%L,%L,%s,%L,%L)',
        phase2.id('line_trn1'),phase2.id('loc_b'),10,phase2.id('receipt_trn1'),'trn005-receive-10'),
      'DESTINATION_MISMATCH');
    PERFORM phase2.assert((
      SELECT received_quantity=0 FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'received quantity must stay 0');
    PERFORM phase2.record_pass('TRN-005','Receive at a location other than the permit destination: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-005',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_tx uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_permit_line(%L,%L,%s,%L,%L)',
        phase2.id('line_trn1'),phase2.id('loc_dest'),10,phase2.id('receipt_trn2'),'trn006-receive-10'),
      'VALID_PERMIT_RECEIPT_REQUIRED');
    PERFORM phase2.assert((
      SELECT received_quantity=0 FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'receipt from another permit must not post');
    v_tx := engine.receive_permit_line(
      phase2.id('line_trn1'),phase2.id('loc_dest'),10,phase2.id('receipt_trn1'),'trn006-valid-receipt-10');
    PERFORM phase2.assert(v_tx IS NOT NULL,'valid receipt posted');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=10 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_trn') AND location_id=phase2.id('loc_dest')
    ),'destination must hold 10');
    PERFORM phase2.assert((
      SELECT received_quantity=10 AND dispatched_quantity=30
      FROM transport.permit_lines WHERE id=phase2.id('line_trn1')
    ),'line must show 10 received of 30 dispatched');
    PERFORM phase2.record_pass('TRN-006','Receipt from another permit rejected; correct receipt of 10 posted');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('TRN-006',SQLERRM);
  END;
END $$;

-- =============================================================================
-- LAB-001 .. LAB-005
-- =============================================================================

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_no_analyst'),'PASS',NULL,'lab001-no-analyst'),
      'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_no_reviewer'),'PASS',NULL,'lab001-no-reviewer'),
      'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM laboratory.test_results
      WHERE id IN (phase2.id('result_no_analyst'),phase2.id('result_no_reviewer'))
        AND approved_at IS NOT NULL
    ),'neither result may be approved');
    PERFORM phase2.record_pass('LAB-001','Approve without analyst or without reviewer: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('LAB-001',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_self');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_self'),'PASS',NULL,'lab002-self-approve'),
      'SEGREGATION_OF_DUTIES_VIOLATION');

    PERFORM phase2.actor('u_lab_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_same_person'),'PASS',NULL,'lab002-same-person'),
      'SEGREGATION_OF_DUTIES_VIOLATION');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM laboratory.test_results
      WHERE id IN (phase2.id('result_self'),phase2.id('result_same_person'))
        AND approved_at IS NOT NULL
    ),'neither result may be approved');
    PERFORM phase2.record_pass('LAB-002','Analyst approving own result and analyst=reviewer: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('LAB-002',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_res uuid; v_tx uuid; v_hold uuid;
BEGIN
  BEGIN
    SELECT id INTO v_hold FROM engine.hold_cases WHERE hold_no='HOLD-LAB-SETUP';
    PERFORM phase2.actor('u_lab_approver');
    v_res := engine.approve_lab_result(
      phase2.id('result_pass'),'PASS','LAB-003 synthetic pass','lab003-approve-pass');
    PERFORM phase2.assert(v_res=phase2.id('result_pass'),'approved result id returned');
    PERFORM phase2.assert((
      SELECT outcome='PASS' AND approved_at IS NOT NULL AND approved_by=phase2.id('u_lab_approver')
             AND is_locked
      FROM laboratory.test_results WHERE id=phase2.id('result_pass')
    ),'result must be PASS, approved and locked');
    PERFORM phase2.assert((
      SELECT status='COMPLETED' FROM laboratory.test_orders
      WHERE id=(SELECT test_order_id FROM laboratory.test_results WHERE id=phase2.id('result_pass'))
    ),'test order must be COMPLETED');

    v_tx := engine.apply_lab_disposition(
      phase2.id('result_pass'),v_hold,10,'LAB-003 release 10 on PASS','lab003-disposition-10');
    PERFORM phase2.assert(v_tx IS NOT NULL,'disposition transaction returned');
    PERFORM phase2.assert((
      SELECT quantity_held=10 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_lab') AND location_id=phase2.id('loc_a')
    ),'held must drop from 20 to 10');
    PERFORM phase2.assert((
      SELECT status='PARTIALLY_RELEASED' AND released_quantity=10
      FROM engine.hold_cases WHERE id=v_hold
    ),'hold must be partially released');
    PERFORM phase2.record_pass('LAB-003','PASS result on matching lot: approval and partial hold release of 10 succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('LAB-003',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_res uuid; v_hold uuid;
BEGIN
  BEGIN
    SELECT id INTO v_hold FROM engine.hold_cases WHERE hold_no='HOLD-LAB-SETUP';
    PERFORM phase2.actor('u_lab_approver');
    v_res := engine.approve_lab_result(
      phase2.id('result_fail'),'FAIL','LAB-004 synthetic fail','lab004-approve-fail');
    PERFORM phase2.assert(v_res IS NOT NULL,'FAIL result approved');
    PERFORM phase2.expect_error(
      format('SELECT engine.apply_lab_disposition(%L,%L,%s,%L,%L)',
        phase2.id('result_fail'),v_hold,10,'LAB-004 attempted release on FAIL','lab004-disposition-fail'),
      'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE');

    v_res := engine.approve_lab_result(
      phase2.id('result_inconclusive'),'INCONCLUSIVE','LAB-004 synthetic inconclusive',
      'lab004-approve-inconclusive');
    PERFORM phase2.assert(v_res IS NOT NULL,'INCONCLUSIVE result approved with reason');
    PERFORM phase2.expect_error(
      format('SELECT engine.apply_lab_disposition(%L,%L,%s,%L,%L)',
        phase2.id('result_inconclusive'),v_hold,10,'LAB-004 attempted release on INCONCLUSIVE','lab004-disposition-inconclusive'),
      'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE');
    PERFORM phase2.assert((
      SELECT quantity_held=10 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_lab') AND location_id=phase2.id('loc_a')
    ),'held must stay 10');
    PERFORM phase2.record_pass('LAB-004','FAIL and INCONCLUSIVE results cannot release a hold');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('LAB-004',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.expect_error(
      format('UPDATE laboratory.test_results SET outcome=%L WHERE id=%L','FAIL',phase2.id('result_pass')),
      'Approved laboratory results');
    PERFORM phase2.expect_error(
      format('DELETE FROM laboratory.test_results WHERE id=%L',phase2.id('result_pass')),
      'Approved laboratory results');
    PERFORM phase2.assert((
      SELECT outcome='PASS' FROM laboratory.test_results WHERE id=phase2.id('result_pass')
    ),'approved value must not change');
    PERFORM phase2.record_pass('LAB-005','Edit and delete of an approved result rejected by immutability trigger');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('LAB-005',SQLERRM);
  END;
END $$;

-- =============================================================================
-- REC-001 .. REC-003
-- =============================================================================

DO $$
DECLARE v_random uuid := gen_random_uuid();
BEGIN
  BEGIN
    PERFORM phase2.actor('u_destroyer');
    PERFORM phase2.expect_error(
      format('SELECT engine.destroy_stock(%L,%L,%L,%s,%L,%L,%L,%L)',
        phase2.id('recall_rec'),phase2.id('lot_rec'),phase2.id('loc_a'),5,
        v_random,phase2.id('evidence_rec'),'REC-001 without approved decision','rec001-no-decision'),
      'APPROVED_DESTRUCTION_AND_EVIDENCE_REQUIRED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM engine.recall_actions WHERE recall_case_id=phase2.id('recall_rec')
    ),'no recall action may be inserted');
    PERFORM phase2.record_pass('REC-001','Destruction without an approved decision: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('REC-001',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_destroyer');
    PERFORM phase2.expect_error(
      format('SELECT engine.destroy_stock(%L,%L,%L,%s,%L,%L,%L,%L)',
        phase2.id('recall_rec'),phase2.id('lot_rec'),phase2.id('loc_a'),5,
        phase2.id('decision_rec'),NULL,'REC-002 without evidence','rec002-no-evidence'),
      'APPROVED_DESTRUCTION_AND_EVIDENCE_REQUIRED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM engine.recall_actions WHERE recall_case_id=phase2.id('recall_rec')
    ),'no recall action may be inserted');
    PERFORM phase2.record_pass('REC-002','Destruction without an evidence document: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('REC-002',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_destroyer');
    PERFORM phase2.expect_error(
      format('SELECT engine.destroy_stock(%L,%L,%L,%s,%L,%L,%L,%L)',
        phase2.id('recall_rec'),phase2.id('lot_rec'),phase2.id('loc_a'),10,
        phase2.id('decision_rec'),phase2.id('evidence_rec'),
        'REC-003 destruction exceeds available stock','rec003-over-quantity'),
      'INSUFFICIENT_ON_HAND');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM engine.recall_actions WHERE recall_case_id=phase2.id('recall_rec')
    ),'no recall action may be inserted');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_rec')
    ),'no stock movement may be posted');
    PERFORM phase2.record_pass('REC-003','Destruction above available stock: rejected, no recall action');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('REC-003',SQLERRM);
  END;
END $$;

-- =============================================================================
-- APR-001 .. APR-003
-- =============================================================================

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_no_perm');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_idem'),phase2.id('loc_a'),5,phase2.id('shipment1'),
        'APR-001 no permission','apr001-no-permission'),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM logistics.inventory_accounts WHERE lot_id=phase2.id('lot_idem')
    ),'no posting may occur');
    PERFORM phase2.record_pass('APR-001','User without inventory.receive: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('APR-001',SQLERRM);
  END;
END $$;

DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_inactive');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_idem'),phase2.id('loc_a'),5,phase2.id('shipment1'),
        'APR-002 inactive user','apr002-inactive'),
      'ACTOR_INACTIVE_OR_NOT_LINKED_TO_ACTIVE_STAFF');

    PERFORM phase2.actor('u_revoked');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_idem'),phase2.id('loc_a'),5,phase2.id('shipment1'),
        'APR-002 revoked role','apr002-revoked'),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM logistics.inventory_accounts WHERE lot_id=phase2.id('lot_idem')
    ),'no posting may occur');
    PERFORM phase2.record_pass('APR-002','Inactive user and revoked role assignment: rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('APR-002',SQLERRM);
  END;
END $$;

DO $$
DECLARE v_decision uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_other_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.decide_approval(%L,%L,%L,%L,%L)',
        phase2.id('approval_assigned'),'APPROVED','APR-003 wrong approver',
        'workflow.approvals.decide','apr003-wrong-approver'),
      'APPROVAL_NOT_ASSIGNED_TO_ACTOR');

    PERFORM phase2.actor('u_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.decide_approval(%L,%L,%L,%L,%L)',
        phase2.id('approval_maker'),'APPROVED','APR-003 maker-checker',
        'workflow.approvals.decide','apr003-maker-checker'),
      'SEGREGATION_OF_DUTIES_VIOLATION');

    v_decision := engine.decide_approval(
      phase2.id('approval_assigned'),'APPROVED','APR-003 assigned approver decision',
      'workflow.approvals.decide','apr003-approve-assigned');
    PERFORM phase2.assert(v_decision IS NOT NULL,'assigned approver decision recorded');
    PERFORM phase2.assert((
      SELECT decision='APPROVED' FROM workflow.approvals WHERE id=phase2.id('approval_assigned')
    ),'workflow approval must be APPROVED');
    PERFORM phase2.assert((
      SELECT count(*)=1 FROM engine.approval_decisions WHERE approval_id=phase2.id('approval_assigned')
    ),'one approval decision row');
    PERFORM phase2.assert((
      SELECT count(*)=1 FROM security.authorization_action_history
      WHERE permission_code='workflow.approvals.decide'
        AND entity_id=phase2.id('permit_inv')
    ),'completed decision must be recorded in action history');
    PERFORM phase2.record_pass('APR-003','Non-assigned approver and maker self-approval rejected; assigned approver decision recorded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('APR-003',SQLERRM);
  END;
END $$;

-- =============================================================================
-- AUD-001
-- =============================================================================
DO $$
DECLARE v_tx uuid; v_recall_action uuid;
BEGIN
  BEGIN
    -- Positive setup: a valid destruction creates the append-only recall action
    -- that the immutability checks below need. Schema constraint
    -- ck_recall_destroyed_not_over_recovered requires recovery before destruction.
    UPDATE recall.case_lots SET recovered_quantity=20
    WHERE recall_case_id=phase2.id('recall_rec') AND lot_id=phase2.id('lot_rec');
    PERFORM phase2.actor('u_receiver');
    PERFORM engine.receive_stock(
      phase2.id('lot_rec'),phase2.id('loc_a'),20,phase2.id('shipment1'),
      'AUD-001 setup receipt','aud001-receive-20');
    PERFORM phase2.actor('u_destroyer');
    v_tx := engine.destroy_stock(
      phase2.id('recall_rec'),phase2.id('lot_rec'),phase2.id('loc_a'),10,
      phase2.id('decision_rec'),phase2.id('evidence_rec'),
      'AUD-001 valid destruction','aud001-destroy-10');
    PERFORM phase2.assert(v_tx IS NOT NULL,'valid destruction posted');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=10 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_rec') AND location_id=phase2.id('loc_a')
    ),'destruction must leave 10 on hand');
    PERFORM phase2.assert((
      SELECT count(*)=1 FROM engine.recall_actions
      WHERE recall_case_id=phase2.id('recall_rec') AND action_type='DESTROY'
    ),'one recall action row');
    SELECT id INTO v_recall_action FROM engine.recall_actions
    WHERE recall_case_id=phase2.id('recall_rec') LIMIT 1;

    PERFORM phase2.expect_error(
      format('UPDATE logistics.inventory_ledger SET reason=%L WHERE lot_id=%L',
        'tamper',phase2.id('lot_rec')),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.expect_error(
      format('DELETE FROM logistics.inventory_ledger WHERE lot_id=%L',phase2.id('lot_rec')),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.expect_error(
      format('UPDATE engine.approval_decisions SET decision_reason=%L WHERE approval_id=%L',
        'tamper',phase2.id('approval_assigned')),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.expect_error(
      format('DELETE FROM engine.approval_decisions WHERE approval_id=%L',phase2.id('approval_assigned')),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.expect_error(
      format('UPDATE engine.recall_actions SET notes=%L WHERE id=%L','tamper',v_recall_action),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.expect_error(
      format('DELETE FROM engine.recall_actions WHERE id=%L',v_recall_action),
      'APPEND_ONLY_RECORD');
    PERFORM phase2.assert((
      SELECT count(*)=1 FROM engine.recall_actions WHERE id=v_recall_action
    ),'recall action must still exist');
    PERFORM phase2.record_pass('AUD-001','Update/delete of ledger, approval decision and recall action rejected; valid destruction posted 10');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUD-001',SQLERRM);
  END;
END $$;

-- =============================================================================
-- SEC-002 (scoped authorization interpretation)
-- =============================================================================
DO $$
DECLARE v_tx uuid; v_res uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_scope_holder');
    v_tx := engine.receive_stock(
      phase2.id('lot_scope'),phase2.id('loc_a'),10,phase2.id('shipment1'),
      'SEC-002 in-scope receipt','sec002-in-scope-10');
    PERFORM phase2.assert(v_tx IS NOT NULL,'facility-scoped receipt at own facility allowed');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=10 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_scope') AND location_id=phase2.id('loc_a')
    ),'in-scope account must hold 10');

    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_scope'),phase2.id('loc_b'),10,phase2.id('shipment1'),
        'SEC-002 out-of-scope receipt','sec002-out-of-scope-10'),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.assert((
      SELECT count(*)=0 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_scope') AND location_id=phase2.id('loc_b')
    ),'out-of-scope account must not exist');

    PERFORM phase2.actor('u_lab_a');
    v_res := engine.approve_lab_result(
      phase2.id('result_scope_ok'),'PASS',NULL,'sec002-lab-in-scope-approve');
    PERFORM phase2.assert(v_res IS NOT NULL,'facility-scoped laboratory approval inside lab_a allowed');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_lab_b'),'PASS',NULL,'sec002-lab-out-of-scope-approve'),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.assert((
      SELECT approved_at IS NULL FROM laboratory.test_results WHERE id=phase2.id('result_lab_b')
    ),'lab_b result must stay unapproved');
    PERFORM phase2.record_pass('SEC-002','Facility-scoped role allowed inside its facility and denied outside (resolver interpretation supersedes v1.0 facility-only-denied expectation)');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('SEC-002',SQLERRM);
  END;
END $$;

-- =============================================================================
-- SEC-001 (deployment grant model)
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='phase2_app') THEN
    EXECUTE 'CREATE ROLE phase2_app NOLOGIN';
  END IF;
END $$;
GRANT USAGE ON SCHEMA engine TO phase2_app;
GRANT USAGE ON SCHEMA phase2 TO phase2_app;
GRANT EXECUTE ON FUNCTION engine.receive_stock(uuid,uuid,numeric,uuid,text,text) TO phase2_app;
GRANT EXECUTE ON FUNCTION phase2.expect_error(text,text) TO phase2_app;

DO $$
DECLARE
  v_actor uuid := phase2.id('u_receiver');
  v_lot uuid := phase2.id('lot_idem');
  v_loc uuid := phase2.id('loc_a');
  v_ship uuid := phase2.id('shipment1');
  v_tx uuid;
BEGIN
  BEGIN
    EXECUTE 'SET LOCAL ROLE phase2_app';

    -- Direct DML must be denied: no table privileges were granted.
    PERFORM phase2.expect_error(
      $q$INSERT INTO logistics.inventory_ledger(
           transaction_id,lot_id,location_id,movement_type,quantity_delta,
           on_hand_delta,held_delta,reserved_delta)
         VALUES (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'RECEIPT',1,1,0,0)$q$,
      'permission denied');
    PERFORM phase2.expect_error(
      'UPDATE logistics.inventory_accounts SET quantity_on_hand=0 WHERE false',
      'permission denied');
    PERFORM phase2.expect_error(
      'DELETE FROM logistics.inventory_ledger WHERE false',
      'permission denied');
    PERFORM phase2.expect_error(
      $q$SELECT engine.post_inventory(
           gen_random_uuid(),gen_random_uuid(),'RECEIPT',1,0,0,'x',
           NULL,NULL,NULL,'sec001-direct-post')$q$,
      'permission denied');
    PERFORM phase2.expect_error(
      $q$SELECT security.record_authorized_action(
           'inventory.receive','logistics','shipments',gen_random_uuid())$q$,
      'permission denied');

    -- The approved command path must work with EXECUTE only.
    PERFORM set_config('app.user_id', v_actor::text, true);
    v_tx := engine.receive_stock(
      v_lot,v_loc,5,v_ship,'SEC-001 approved function path','sec001-func-5');
    EXECUTE 'RESET ROLE';

    PERFORM phase2.assert(v_tx IS NOT NULL,'approved function path returned a transaction');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=5 FROM logistics.inventory_accounts
      WHERE lot_id=v_lot AND location_id=v_loc
    ),'approved function path must post 5 units');
    PERFORM phase2.record_pass('SEC-001','Direct DML and internal post_inventory denied for the app role; approved receive function path posted 5 units');
  EXCEPTION WHEN OTHERS THEN
    EXECUTE 'RESET ROLE';
    PERFORM phase2.record_fail('SEC-001',SQLERRM);
  END;
END $$;

-- =============================================================================
-- Summary
-- =============================================================================
\echo ''
\echo '=== ENGINE CRITICAL TEST RESULTS (SQL portion) ==='
SELECT test_id,status,details FROM phase2.results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status='PASS') AS passed,
       count(*) FILTER (WHERE status='FAIL') AS failed,
       count(*) AS total
FROM phase2.results;
