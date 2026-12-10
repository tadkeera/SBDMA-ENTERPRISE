-- =============================================================================
-- SBDMA Phase 2 - Regression / fault-injection tests REG-01..REG-03
-- Target: sbdma_test on 127.0.0.1:55432 only.
-- Prerequisite: 00_fixtures.sql and 01_engine_tests.sql.
--
-- REG-01: fail after the inventory account update but before ledger insertion.
-- REG-02: fail after the stock posting but before the permit-line update.
-- REG-03: fail after the stock-out but before the recall-action insertion.
-- REG-04 (kill a client before COMMIT) is executed by the PowerShell harness.
-- =============================================================================
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM phase2.results WHERE test_id='INV-001') THEN
    RAISE EXCEPTION 'RUN 01_engine_tests.sql FIRST';
  END IF;
  IF EXISTS (SELECT 1 FROM phase2.results WHERE test_id LIKE 'REG-0%') THEN
    RAISE EXCEPTION 'REGRESSION RESULTS ALREADY PRESENT';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- Fault-injection trigger functions (fire only for the designated test rows).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION phase2.inject_ledger_failure()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lot_id = phase2.id('lot_reg') THEN
    RAISE EXCEPTION 'INJECTED_LEDGER_FAILURE';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION phase2.inject_permit_line_failure()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id = phase2.id('line_reg') THEN
    RAISE EXCEPTION 'INJECTED_PERMIT_LINE_FAILURE';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION phase2.inject_recall_action_failure()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.recall_case_id = phase2.id('recall_reg') THEN
    RAISE EXCEPTION 'INJECTED_RECALL_ACTION_FAILURE';
  END IF;
  RETURN NEW;
END $$;

-- -----------------------------------------------------------------------------
-- Regression fixtures: permit line for lot_reg, recall case for lot_reg and an
-- approved destruction decision. Synthetic only.
-- -----------------------------------------------------------------------------
DO $$
DECLARE v_permit uuid; v_line uuid; v_recall uuid; v_approval uuid; v_decision uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM phase2.ids WHERE k='permit_reg') THEN
    INSERT INTO transport.permits(permit_no,importer_id,source_location_id,destination_location_id,status)
    VALUES ('PERMIT-REG-001',phase2.id('importer1'),phase2.id('loc_a'),phase2.id('loc_dest'),'APPROVED')
    RETURNING id INTO v_permit;
    INSERT INTO phase2.ids(k,v) VALUES ('permit_reg',v_permit);

    INSERT INTO transport.permit_lines(permit_id,lot_id,requested_quantity)
    VALUES (v_permit,phase2.id('lot_reg'),100)
    RETURNING id INTO v_line;
    INSERT INTO phase2.ids(k,v) VALUES ('line_reg',v_line);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM phase2.ids WHERE k='recall_reg') THEN
    INSERT INTO recall.cases(recall_no,recall_type,reason,status)
    VALUES ('RECALL-REG-001','DESTRUCTION','Regression fault-injection recall','APPROVED')
    RETURNING id INTO v_recall;
    INSERT INTO phase2.ids(k,v) VALUES ('recall_reg',v_recall);
    INSERT INTO recall.case_lots(recall_case_id,lot_id,target_quantity,recovered_quantity)
    VALUES (v_recall,phase2.id('lot_reg'),100,100);

    INSERT INTO workflow.approvals(
      entity_schema,entity_table,entity_id,approval_stage,requested_by,assigned_to,decision
    ) VALUES (
      'recall','cases',v_recall,'FINAL',phase2.id('u_requester'),phase2.id('u_destroy_approver'),'PENDING'
    ) RETURNING id INTO v_approval;

    PERFORM phase2.actor('u_destroy_approver');
    v_decision := engine.decide_approval(
      v_approval,'APPROVED','REG-03 synthetic approval',
      'workflow.approvals.decide','reg03-approval-decision');
    INSERT INTO phase2.ids(k,v) VALUES ('decision_reg',v_decision);
  END IF;
END $$;

-- Stock for the posting / stock-out regression tests (after REG-01 has proven
-- that the failed receipt left no account behind).
DO $$
BEGIN
  PERFORM phase2.actor('u_receiver');
  PERFORM engine.receive_stock(
    phase2.id('lot_reg'),phase2.id('loc_a'),100,phase2.id('shipment1'),
    'REG setup receipt','reg-setup-receive-100');
END $$;

-- -----------------------------------------------------------------------------
-- REG-01
-- -----------------------------------------------------------------------------
DO $$
DECLARE v_before bigint;
BEGIN
  BEGIN
    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg'));
    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_ledger ON logistics.inventory_ledger';
    EXECUTE 'CREATE TRIGGER trg_phase2_inject_ledger BEFORE INSERT ON logistics.inventory_ledger
             FOR EACH ROW EXECUTE FUNCTION phase2.inject_ledger_failure()';

    PERFORM phase2.actor('u_receiver');
    PERFORM phase2.expect_error(
      format('SELECT engine.receive_stock(%L,%L,%s,%L,%L,%L)',
        phase2.id('lot_reg'),phase2.id('loc_a'),10,phase2.id('shipment1'),
        'REG-01 injected ledger failure','reg01-receive-10'),
      'INJECTED_LEDGER_FAILURE');

    PERFORM phase2.assert(
      NOT EXISTS (
        SELECT 1 FROM logistics.inventory_accounts
        WHERE lot_id=phase2.id('lot_reg') AND location_id=phase2.id('loc_a')
        AND quantity_on_hand=110
      ),
      'the failed receipt must not leave a second account state');
    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_reg') AND location_id=phase2.id('loc_a')
    ),'account must stay at the pre-test 100');
    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg')
    ),'no ledger row may be inserted');

    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_ledger ON logistics.inventory_ledger';
    PERFORM phase2.record_pass('REG-01','Failure after account update before ledger insert: account change and ledger insertion both rolled back');
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_ledger ON logistics.inventory_ledger';
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    PERFORM phase2.record_fail('REG-01',SQLERRM);
  END;
END $$;

-- -----------------------------------------------------------------------------
-- REG-02
-- -----------------------------------------------------------------------------
DO $$
DECLARE v_before bigint;
BEGIN
  BEGIN
    v_before := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg'));
    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_line ON transport.permit_lines';
    EXECUTE 'CREATE TRIGGER trg_phase2_inject_line BEFORE UPDATE ON transport.permit_lines
             FOR EACH ROW EXECUTE FUNCTION phase2.inject_permit_line_failure()';

    PERFORM phase2.actor('u_transport');
    PERFORM phase2.expect_error(
      format('SELECT engine.reserve_stock(%L,%L,%s,%L,%L)',
        phase2.id('lot_reg'),phase2.id('loc_a'),50,phase2.id('line_reg'),'reg02-reserve-50'),
      'INJECTED_PERMIT_LINE_FAILURE');

    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 AND quantity_reserved=0
      FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_reg') AND location_id=phase2.id('loc_a')
    ),'stock reservation must roll back');
    PERFORM phase2.assert((
      SELECT reserved_quantity=0 FROM transport.permit_lines WHERE id=phase2.id('line_reg')
    ),'permit line must stay at 0 reserved');
    PERFORM phase2.assert((
      SELECT count(*)=v_before FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg')
    ),'ledger must be unchanged');

    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_line ON transport.permit_lines';
    PERFORM phase2.record_pass('REG-02','Failure after stock posting before permit-line update: posting and line update both rolled back');
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_line ON transport.permit_lines';
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    PERFORM phase2.record_fail('REG-02',SQLERRM);
  END;
END $$;

-- -----------------------------------------------------------------------------
-- REG-03
-- -----------------------------------------------------------------------------
DO $$
DECLARE v_before_ledger bigint; v_before_actions bigint; v_before_history bigint;
BEGIN
  BEGIN
    v_before_ledger := (SELECT count(*) FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg'));
    v_before_actions := (SELECT count(*) FROM engine.recall_actions WHERE recall_case_id=phase2.id('recall_reg'));
    v_before_history := (SELECT count(*) FROM security.authorization_action_history
                         WHERE permission_code='recall.destroy.execute'
                           AND entity_id=phase2.id('recall_reg'));

    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_recall ON engine.recall_actions';
    EXECUTE 'CREATE TRIGGER trg_phase2_inject_recall BEFORE INSERT ON engine.recall_actions
             FOR EACH ROW EXECUTE FUNCTION phase2.inject_recall_action_failure()';

    PERFORM phase2.actor('u_destroyer');
    PERFORM phase2.expect_error(
      format('SELECT engine.destroy_stock(%L,%L,%L,%s,%L,%L,%L,%L)',
        phase2.id('recall_reg'),phase2.id('lot_reg'),phase2.id('loc_a'),10,
        phase2.id('decision_reg'),phase2.id('evidence_rec'),
        'REG-03 injected recall action failure','reg03-destroy-10'),
      'INJECTED_RECALL_ACTION_FAILURE');

    PERFORM phase2.assert((
      SELECT quantity_on_hand=100 FROM logistics.inventory_accounts
      WHERE lot_id=phase2.id('lot_reg') AND location_id=phase2.id('loc_a')
    ),'stock-out must roll back');
    PERFORM phase2.assert((
      SELECT count(*)=v_before_ledger FROM logistics.inventory_ledger WHERE lot_id=phase2.id('lot_reg')
    ),'ledger must be unchanged');
    PERFORM phase2.assert((
      SELECT count(*)=v_before_actions FROM engine.recall_actions
      WHERE recall_case_id=phase2.id('recall_reg')
    ),'no recall action may remain');
    PERFORM phase2.assert((
      SELECT count(*)=v_before_history FROM security.authorization_action_history
      WHERE permission_code='recall.destroy.execute'
        AND entity_id=phase2.id('recall_reg')
    ),'authorization action history must roll back with the failed command');

    EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_recall ON engine.recall_actions';
    PERFORM phase2.record_pass('REG-03','Failure after stock-out before recall action insert: stock-out, action history and recall action all rolled back');
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      EXECUTE 'DROP TRIGGER IF EXISTS trg_phase2_inject_recall ON engine.recall_actions';
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
    PERFORM phase2.record_fail('REG-03',SQLERRM);
  END;
END $$;

\echo ''
\echo '=== REGRESSION TEST RESULTS (SQL portion) ==='
SELECT test_id,status,details FROM phase2.results
WHERE test_id LIKE 'REG-0%' ORDER BY test_id;
