-- =============================================================================
-- SBDMA Core Business Logic & Transaction Engine v1.1
-- Corrective migration for v1.0 | PostgreSQL 15+
-- Required order:
--   1) SBDMA Database Schema v2.1
--   2) SBDMA Core Transaction Engine v1.0
--   3) SBDMA Security Database Extension v1.0
--   4) SBDMA Authorization Engine v1.0
--   5) SBDMA Authorization Resource Resolver Transaction Integration v1.0
--   6) This file
--
-- Purpose:
--   1) Complete idempotency: persist the original result, replay it on retry,
--      and reject reuse of a key for a different request or movement.
--   2) Enforce segregation of duties (SoD) in the three approved commands and
--      record completed actions through the authorization action history.
--
-- Integration rule:
--   The resolver (step 5) replaced the inventory/transport/laboratory wrappers
--   with SECURITY DEFINER functions that derive organization/unit/facility scope
--   from database rows. This file preserves that behavior and adds idempotency
--   plus the approved SoD checks. It must be applied AFTER the resolver; it is
--   the final database layer before grants.
--
-- Preservation:
--   SBDMA_Core_Transaction_Engine_v1.0.sql is NOT modified. The three commands
--   that lacked an idempotency key receive a new signature; their old
--   signatures are dropped explicitly because the module is not deployed yet.
-- =============================================================================
BEGIN;

-- Refuse to run out of order: the resolver helpers must already exist.
DO $$
BEGIN
  IF to_regprocedure('security.require_location_permission(text,uuid,text,text,uuid)') IS NULL
     OR to_regprocedure('security.require_facility_permission(text,uuid,text,text,uuid)') IS NULL
     OR to_regprocedure('security.record_location_action(text,uuid,text,text,uuid,jsonb)') IS NULL
     OR to_regprocedure('security.record_facility_action(text,uuid,text,text,uuid,jsonb)') IS NULL
     OR to_regprocedure('security.record_authorized_action(text,text,text,uuid,uuid,uuid,uuid,jsonb)') IS NULL
  THEN
    RAISE EXCEPTION 'AUTHORIZATION_RESOURCE_RESOLVER_REQUIRED';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1) Idempotency helpers
-- -----------------------------------------------------------------------------

-- jsonb::text is canonical (object keys are sorted), so the hash is stable.
CREATE OR REPLACE FUNCTION engine.idempotency_request_hash(p_payload jsonb)
RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT md5(COALESCE(p_payload, '{}'::jsonb)::text);
$$;

-- Reserve an idempotency key for the current transaction.
-- Returns NULL on first execution (caller must perform the command) and the
-- original entity id on a safe replay. A changed payload or a missing stored
-- result raises an explicit error instead of silently reusing a key.
CREATE OR REPLACE FUNCTION engine.begin_idempotent(
  p_operation_code text,
  p_idempotency_key text,
  p_request jsonb
)
RETURNS uuid
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  v_actor uuid;
  v_hash text;
  v_existing_hash text;
  v_result jsonb;
BEGIN
  IF p_operation_code IS NULL OR length(trim(p_operation_code)) = 0 THEN
    RAISE EXCEPTION 'OPERATION_CODE_REQUIRED';
  END IF;
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'VALID_IDEMPOTENCY_KEY_REQUIRED';
  END IF;
  IF p_request IS NOT NULL AND jsonb_typeof(p_request) <> 'object' THEN
    RAISE EXCEPTION 'IDEMPOTENCY_REQUEST_MUST_BE_OBJECT';
  END IF;

  v_actor := engine.current_actor();
  v_hash := engine.idempotency_request_hash(
    COALESCE(p_request, '{}'::jsonb)
      || jsonb_build_object('operation_code', p_operation_code)
  );

  INSERT INTO engine.idempotency_keys(
    operation_code, idempotency_key, request_hash, created_by
  ) VALUES (
    p_operation_code, p_idempotency_key, v_hash, v_actor
  )
  ON CONFLICT (operation_code, idempotency_key) DO NOTHING;

  IF FOUND THEN
    RETURN NULL;  -- first execution
  END IF;

  SELECT request_hash, result
    INTO v_existing_hash, v_result
  FROM engine.idempotency_keys
  WHERE operation_code = p_operation_code
    AND idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IDEMPOTENCY_STATE_UNAVAILABLE';
  END IF;

  IF v_existing_hash <> v_hash THEN
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  IF v_result IS NULL OR v_result->>'entity_id' IS NULL THEN
    RAISE EXCEPTION 'IDEMPOTENCY_RESULT_UNAVAILABLE';
  END IF;

  RETURN (v_result->>'entity_id')::uuid;
EXCEPTION
  WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'IDEMPOTENCY_RESULT_INVALID';
END;
$$;

-- Persist the result of a successfully executed command. The row was reserved
-- by begin_idempotent() in the same transaction, so this must affect one row.
CREATE OR REPLACE FUNCTION engine.complete_idempotent(
  p_operation_code text,
  p_idempotency_key text,
  p_entity_id uuid
)
RETURNS void
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  IF p_entity_id IS NULL THEN
    RAISE EXCEPTION 'IDEMPOTENCY_RESULT_REQUIRED';
  END IF;

  UPDATE engine.idempotency_keys
     SET result = jsonb_build_object(
       'entity_id', p_entity_id,
       'completed_at', clock_timestamp()
     )
   WHERE operation_code = p_operation_code
     AND idempotency_key = p_idempotency_key
     AND result IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IDEMPOTENCY_COMPLETION_FAILED';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2) Internal posting primitive
--    Exact replay returns the original transaction id. A different movement
--    under the same key is a conflict, never a silent no-op.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.post_inventory(
  p_lot_id uuid, p_location_id uuid, p_movement_type text,
  p_on_hand_delta numeric, p_held_delta numeric, p_reserved_delta numeric,
  p_reason text, p_reference_schema text, p_reference_table text,
  p_reference_id uuid, p_idempotency_key text
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_actor uuid;
  v_account logistics.inventory_accounts%ROWTYPE;
  v_existing logistics.inventory_ledger%ROWTYPE;
  v_tx uuid := gen_random_uuid();
BEGIN
  v_actor := engine.current_actor();
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'VALID_IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  SELECT * INTO v_existing
  FROM logistics.inventory_ledger
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.lot_id = p_lot_id
       AND v_existing.location_id = p_location_id
       AND v_existing.movement_type = p_movement_type
       AND v_existing.on_hand_delta = p_on_hand_delta
       AND v_existing.held_delta = p_held_delta
       AND v_existing.reserved_delta = p_reserved_delta
       AND v_existing.reference_schema IS NOT DISTINCT FROM p_reference_schema
       AND v_existing.reference_table IS NOT DISTINCT FROM p_reference_table
       AND v_existing.reference_id IS NOT DISTINCT FROM p_reference_id
       AND v_existing.reason IS NOT DISTINCT FROM p_reason
    THEN
      RETURN v_existing.transaction_id;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  INSERT INTO logistics.inventory_accounts(lot_id,location_id)
    VALUES(p_lot_id,p_location_id) ON CONFLICT(lot_id,location_id) DO NOTHING;
  SELECT * INTO v_account FROM logistics.inventory_accounts
    WHERE lot_id=p_lot_id AND location_id=p_location_id FOR UPDATE;
  IF v_account.quantity_on_hand+p_on_hand_delta < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_ON_HAND'; END IF;
  IF v_account.quantity_held+p_held_delta < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_HELD'; END IF;
  IF v_account.quantity_reserved+p_reserved_delta < 0 THEN RAISE EXCEPTION 'INSUFFICIENT_RESERVED'; END IF;
  IF v_account.quantity_held+p_held_delta+v_account.quantity_reserved+p_reserved_delta >
     v_account.quantity_on_hand+p_on_hand_delta THEN RAISE EXCEPTION 'ALLOCATED_STOCK_EXCEEDS_ON_HAND'; END IF;
  UPDATE logistics.inventory_accounts SET
    quantity_on_hand=quantity_on_hand+p_on_hand_delta,
    quantity_held=quantity_held+p_held_delta,
    quantity_reserved=quantity_reserved+p_reserved_delta,
    updated_at=clock_timestamp()
    WHERE id=v_account.id;
  INSERT INTO logistics.inventory_ledger(
    transaction_id,lot_id,location_id,movement_type,quantity_delta,
    on_hand_delta,held_delta,reserved_delta,reference_schema,reference_table,
    reference_id,recorded_by,reason,idempotency_key)
  VALUES(v_tx,p_lot_id,p_location_id,p_movement_type,
    CASE WHEN p_on_hand_delta<>0 THEN p_on_hand_delta WHEN p_held_delta<>0 THEN p_held_delta ELSE p_reserved_delta END,
    p_on_hand_delta,p_held_delta,p_reserved_delta,p_reference_schema,p_reference_table,
    p_reference_id,v_actor,p_reason,p_idempotency_key);
  RETURN v_tx;
END $$;

-- -----------------------------------------------------------------------------
-- 3) Inventory commands (resolver scope + idempotency + action history)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION engine.receive_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_reference_id uuid,
 p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_actor uuid; v_replay uuid; v_tx uuid;
BEGIN
 v_actor:=security.require_location_permission(
   'inventory.receive',p_location_id,'logistics','shipments',p_reference_id);
 v_replay:=engine.begin_idempotent(
   'inventory.receive_stock',p_idempotency_key,
   jsonb_build_object('lot_id',p_lot_id,'location_id',p_location_id,
     'quantity',p_quantity,'reference_id',p_reference_id,'reason',p_reason));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'RECEIPT',p_quantity,0,0,p_reason,'logistics','shipments',p_reference_id,p_idempotency_key);
 PERFORM security.record_location_action('inventory.receive',p_location_id,
   'logistics','shipments',p_reference_id,jsonb_build_object('transaction_id',v_tx));
 PERFORM engine.complete_idempotent('inventory.receive_stock',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.place_hold(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_hold_no text,p_reason text,
 p_source_schema text,p_source_table text,p_source_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_actor uuid; v_hold uuid; v_replay uuid;
BEGIN
 v_actor:=security.require_location_permission('inventory.hold',p_location_id);
 v_replay:=engine.begin_idempotent(
   'inventory.place_hold',p_idempotency_key,
   jsonb_build_object('lot_id',p_lot_id,'location_id',p_location_id,
     'quantity',p_quantity,'hold_no',p_hold_no,'reason',p_reason,
     'source_schema',p_source_schema,'source_table',p_source_table,'source_id',p_source_id));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_hold:=gen_random_uuid();
 INSERT INTO engine.hold_cases(id,hold_no,lot_id,location_id,quantity,hold_reason,source_schema,source_table,source_id,created_by)
 VALUES(v_hold,p_hold_no,p_lot_id,p_location_id,p_quantity,p_reason,p_source_schema,p_source_table,p_source_id,v_actor);
 PERFORM engine.post_inventory(p_lot_id,p_location_id,'HOLD',0,p_quantity,0,p_reason,p_source_schema,p_source_table,p_source_id,p_idempotency_key);
 PERFORM security.record_location_action('inventory.hold',p_location_id,
   'engine','hold_cases',v_hold,jsonb_build_object('quantity',p_quantity));
 PERFORM engine.complete_idempotent('inventory.place_hold',p_idempotency_key,v_hold);
 RETURN v_hold;
END $$;

CREATE OR REPLACE FUNCTION engine.release_hold(
 p_hold_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE h engine.hold_cases%ROWTYPE; v_tx uuid; v_replay uuid;
BEGIN
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_ACTIVE'; END IF;
 PERFORM security.require_location_permission('inventory.release_hold',h.location_id,
   'engine','hold_cases',h.id);
 v_replay:=engine.begin_idempotent(
   'inventory.release_hold',p_idempotency_key,
   jsonb_build_object('hold_id',p_hold_id,'quantity',p_quantity,'reason',p_reason));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF h.status IN ('RELEASED','CANCELLED') THEN RAISE EXCEPTION 'HOLD_NOT_ACTIVE'; END IF;
 IF p_quantity<=0 OR h.released_quantity+p_quantity>h.quantity THEN RAISE EXCEPTION 'INVALID_RELEASE_QUANTITY'; END IF;
 v_tx:=engine.post_inventory(h.lot_id,h.location_id,'RELEASE_HOLD',0,-p_quantity,0,p_reason,'engine','hold_cases',h.id,p_idempotency_key);
 UPDATE engine.hold_cases SET released_quantity=released_quantity+p_quantity,
  status=CASE WHEN released_quantity+p_quantity=quantity THEN 'RELEASED' ELSE 'PARTIALLY_RELEASED' END WHERE id=h.id;
 PERFORM security.record_location_action('inventory.release_hold',h.location_id,
   'engine','hold_cases',h.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 PERFORM engine.complete_idempotent('inventory.release_hold',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.reserve_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_permit_line_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_tx uuid; v_replay uuid; v_line transport.permit_lines%ROWTYPE; v_permit transport.permits%ROWTYPE;
BEGIN
 SELECT * INTO v_line FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND OR v_line.lot_id<>p_lot_id THEN RAISE EXCEPTION 'PERMIT_LINE_LOT_MISMATCH'; END IF;
 SELECT * INTO v_permit FROM transport.permits WHERE id=v_line.permit_id FOR UPDATE;
 IF v_permit.source_location_id<>p_location_id THEN RAISE EXCEPTION 'PERMIT_NOT_RESERVABLE_AT_SOURCE'; END IF;
 PERFORM security.require_location_permission('transport.approve',v_permit.source_location_id,
   'transport','permit_lines',v_line.id);
 v_replay:=engine.begin_idempotent(
   'transport.reserve_stock',p_idempotency_key,
   jsonb_build_object('lot_id',p_lot_id,'location_id',p_location_id,
     'quantity',p_quantity,'permit_line_id',p_permit_line_id));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF v_permit.status NOT IN ('APPROVED','RESERVED') THEN RAISE EXCEPTION 'PERMIT_NOT_RESERVABLE_AT_SOURCE'; END IF;
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'RESERVE',0,0,p_quantity,'Transport permit reservation','transport','permit_lines',p_permit_line_id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity+p_quantity
 WHERE id=p_permit_line_id AND lot_id=p_lot_id AND reserved_quantity+p_quantity<=requested_quantity;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_RESERVATION_EXCEEDS_REQUEST'; END IF;
 PERFORM security.record_location_action('transport.approve',v_permit.source_location_id,
   'transport','permit_lines',v_line.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 PERFORM engine.complete_idempotent('transport.reserve_stock',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.unreserve_stock(
 p_permit_line_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid; v_replay uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 PERFORM security.require_location_permission('transport.cancel_reservation',p.source_location_id,
   'transport','permit_lines',l.id);
 v_replay:=engine.begin_idempotent(
   'transport.unreserve_stock',p_idempotency_key,
   jsonb_build_object('permit_line_id',p_permit_line_id,
     'quantity',p_quantity,'reason',p_reason));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p_quantity<=0 OR p_quantity>l.reserved_quantity-l.dispatched_quantity THEN RAISE EXCEPTION 'INVALID_UNRESERVE_QUANTITY'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p.source_location_id,'UNRESERVE',0,0,-p_quantity,p_reason,'transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity-p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.cancel_reservation',p.source_location_id,
   'transport','permit_lines',l.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 PERFORM engine.complete_idempotent('transport.unreserve_stock',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

-- -----------------------------------------------------------------------------
-- 4) Approval and laboratory commands with SoD recording
-- -----------------------------------------------------------------------------

-- Approval records are append-only decisions; workflow row is a current-state
-- projection. The requester may never decide the same approval (maker-checker).
-- Approval scope remains global until the approval entity scope model is signed
-- off; this is the same limitation as the v1.0 approval command.
DROP FUNCTION IF EXISTS engine.decide_approval(uuid,text,text,text);
CREATE OR REPLACE FUNCTION engine.decide_approval(
 p_approval_id uuid,p_decision text,p_note text,p_permission_code text,
 p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a workflow.approvals%ROWTYPE; v_actor uuid; v_id uuid; v_replay uuid;
BEGIN
 v_actor:=engine.require_permission(p_permission_code);
 v_replay:=engine.begin_idempotent(
   'workflow.decide_approval',p_idempotency_key,
   jsonb_build_object('approval_id',p_approval_id,'decision',p_decision,
     'note',p_note,'permission_code',p_permission_code));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 SELECT * INTO a FROM workflow.approvals WHERE id=p_approval_id FOR UPDATE;
 IF NOT FOUND OR a.decision<>'PENDING' THEN RAISE EXCEPTION 'APPROVAL_NOT_PENDING'; END IF;
 IF a.assigned_to IS NOT NULL AND a.assigned_to<>v_actor THEN RAISE EXCEPTION 'APPROVAL_NOT_ASSIGNED_TO_ACTOR'; END IF;
 IF a.requested_by IS NOT NULL AND a.requested_by=v_actor THEN RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF p_decision NOT IN ('APPROVED','REJECTED','RETURNED') OR length(trim(COALESCE(p_note,'')))=0 THEN
   RAISE EXCEPTION 'DECISION_AND_REASON_REQUIRED'; END IF;
 UPDATE workflow.approvals SET decision=p_decision,decision_note=p_note,decided_at=clock_timestamp() WHERE id=a.id;
 INSERT INTO engine.approval_decisions(approval_id,entity_schema,entity_table,entity_id,stage_code,decision,decision_reason,actor_user_id,request_id)
 VALUES(a.id,a.entity_schema,a.entity_table,a.entity_id,a.approval_stage,p_decision,p_note,v_actor,NULLIF(current_setting('app.request_id',true),'')) RETURNING id INTO v_id;
 PERFORM security.record_authorized_action(
   p_permission_code,a.entity_schema,a.entity_table,a.entity_id,
   NULL,NULL,NULL,
   jsonb_build_object('approval_id',a.id,'stage_code',a.approval_stage,'decision',p_decision));
 PERFORM engine.complete_idempotent('workflow.decide_approval',p_idempotency_key,v_id);
 RETURN v_id;
END $$;

-- Approve a laboratory result only after independent analyst entry and review.
-- The analyst and the reviewer must also be different people.
DROP FUNCTION IF EXISTS engine.approve_lab_result(uuid,text,text);
CREATE OR REPLACE FUNCTION engine.approve_lab_result(
 p_result_id uuid,p_decision text,p_note text,p_idempotency_key text)
RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r laboratory.test_results%ROWTYPE; o laboratory.test_orders%ROWTYPE;
        v_actor uuid; v_replay uuid;
BEGIN
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'RESULT_NOT_APPROVABLE'; END IF;
 SELECT * INTO o FROM laboratory.test_orders WHERE id=r.test_order_id FOR UPDATE;
 IF NOT FOUND OR o.laboratory_facility_id IS NULL THEN RAISE EXCEPTION 'RESULT_LABORATORY_FACILITY_REQUIRED'; END IF;
 v_actor:=security.require_facility_permission('laboratory.result.approve',o.laboratory_facility_id,
   'laboratory','test_results',r.id);
 v_replay:=engine.begin_idempotent(
   'laboratory.approve_result',p_idempotency_key,
   jsonb_build_object('result_id',p_result_id,'decision',p_decision,'note',p_note));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF r.approved_at IS NOT NULL THEN RAISE EXCEPTION 'RESULT_NOT_APPROVABLE'; END IF;
 IF r.analyst_id IS NULL OR r.reviewed_by IS NULL THEN RAISE EXCEPTION 'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED'; END IF;
 IF r.analyst_id=r.reviewed_by THEN RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF r.analyst_id=v_actor OR r.reviewed_by=v_actor THEN RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF p_decision NOT IN ('PASS','FAIL','INCONCLUSIVE','NOT_APPLICABLE') THEN RAISE EXCEPTION 'INVALID_LAB_OUTCOME'; END IF;
 IF p_decision='INCONCLUSIVE' AND length(trim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
 UPDATE laboratory.test_results SET outcome=p_decision,approved_by=v_actor,approved_at=clock_timestamp(),is_locked=true WHERE id=r.id;
 UPDATE laboratory.test_orders SET status='COMPLETED',completed_at=clock_timestamp() WHERE id=o.id;
 UPDATE sampling.sample_cases SET status='RESULTED' WHERE id=o.sample_case_id;
 PERFORM security.record_facility_action('laboratory.result.approve',o.laboratory_facility_id,
   'laboratory','test_results',r.id,
   jsonb_build_object('test_order_id',o.id,'outcome',p_decision,
     'analyst_id',r.analyst_id,'reviewed_by',r.reviewed_by));
 PERFORM engine.complete_idempotent('laboratory.approve_result',p_idempotency_key,r.id);
 RETURN r.id;
END $$;

-- Explicit release decision: PASS may release only the matching active hold.
-- Scope is the laboratory facility, not a client-supplied location.
CREATE OR REPLACE FUNCTION engine.apply_lab_disposition(
 p_result_id uuid,p_hold_id uuid,p_release_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE r laboratory.test_results%ROWTYPE; o laboratory.test_orders%ROWTYPE;
        h engine.hold_cases%ROWTYPE; v_replay uuid; v_tx uuid;
BEGIN
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id AND approved_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'APPROVED_LAB_RESULT_REQUIRED'; END IF;
 SELECT * INTO o FROM laboratory.test_orders WHERE id=r.test_order_id;
 IF NOT FOUND OR o.laboratory_facility_id IS NULL THEN RAISE EXCEPTION 'RESULT_LABORATORY_FACILITY_REQUIRED'; END IF;
 PERFORM security.require_facility_permission('laboratory.disposition.apply',o.laboratory_facility_id,
   'laboratory','test_results',r.id);
 v_replay:=engine.begin_idempotent(
   'laboratory.apply_disposition',p_idempotency_key,
   jsonb_build_object('result_id',p_result_id,'hold_id',p_hold_id,
     'release_quantity',p_release_quantity,'reason',p_reason));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_FOUND'; END IF;
 IF h.lot_id<>(SELECT sc.lot_id FROM sampling.sample_cases sc WHERE sc.id=o.sample_case_id) THEN
   RAISE EXCEPTION 'LAB_RESULT_HOLD_LOT_MISMATCH'; END IF;
 IF r.outcome='PASS' THEN
   v_tx:=engine.release_hold(p_hold_id,p_release_quantity,p_reason,p_idempotency_key);
   PERFORM security.record_facility_action('laboratory.disposition.apply',o.laboratory_facility_id,
     'laboratory','test_results',r.id,jsonb_build_object('hold_id',h.id,'transaction_id',v_tx));
 ELSIF r.outcome IN ('FAIL','INCONCLUSIVE') THEN RAISE EXCEPTION 'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE';
 ELSE RAISE EXCEPTION 'RESULT_NOT_A_DISPOSITION'; END IF;
 PERFORM engine.complete_idempotent('laboratory.apply_disposition',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

-- -----------------------------------------------------------------------------
-- 5) Transport commands
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION engine.dispatch_permit_line(
 p_permit_line_id uuid,p_quantity numeric,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid; v_replay uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 PERFORM security.require_location_permission('transport.dispatch',p.source_location_id,
   'transport','permit_lines',l.id);
 v_replay:=engine.begin_idempotent(
   'transport.dispatch_permit_line',p_idempotency_key,
   jsonb_build_object('permit_line_id',p_permit_line_id,'quantity',p_quantity));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED','PARTIALLY_RECEIVED') THEN RAISE EXCEPTION 'PERMIT_NOT_DISPATCHABLE'; END IF;
 IF p_quantity<=0 OR l.dispatched_quantity+p_quantity>l.reserved_quantity THEN RAISE EXCEPTION 'DISPATCH_EXCEEDS_RESERVED'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p.source_location_id,'TRANSFER_OUT',-p_quantity,0,-p_quantity,'Permit dispatch','transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET dispatched_quantity=dispatched_quantity+p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.dispatch',p.source_location_id,
   'transport','permit_lines',l.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 PERFORM engine.complete_idempotent('transport.dispatch_permit_line',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

-- Receipt is partial-capable; discrepancies are recorded and never auto-adjusted.
CREATE OR REPLACE FUNCTION engine.receive_permit_line(
 p_permit_line_id uuid,p_destination_location_id uuid,p_quantity numeric,p_receipt_id uuid,
 p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid; v_replay uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 IF p.destination_location_id<>p_destination_location_id THEN RAISE EXCEPTION 'DESTINATION_MISMATCH'; END IF;
 PERFORM security.require_location_permission('transport.receive',p.destination_location_id,
   'transport','permit_lines',l.id);
 v_replay:=engine.begin_idempotent(
   'transport.receive_permit_line',p_idempotency_key,
   jsonb_build_object('permit_line_id',p_permit_line_id,
     'destination_location_id',p_destination_location_id,
     'quantity',p_quantity,'receipt_id',p_receipt_id));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p_quantity<=0 OR l.received_quantity+p_quantity>l.dispatched_quantity THEN RAISE EXCEPTION 'RECEIPT_EXCEEDS_DISPATCH'; END IF;
 IF NOT EXISTS (SELECT 1 FROM transport.receipts WHERE id=p_receipt_id AND permit_id=p.id) THEN RAISE EXCEPTION 'VALID_PERMIT_RECEIPT_REQUIRED'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p.destination_location_id,'TRANSFER_IN',p_quantity,0,0,'Permit receipt','transport','receipts',p_receipt_id,p_idempotency_key);
 UPDATE transport.permit_lines SET received_quantity=received_quantity+p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.receive',p.destination_location_id,
   'transport','receipts',p_receipt_id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 PERFORM engine.complete_idempotent('transport.receive_permit_line',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

DROP FUNCTION IF EXISTS engine.open_transfer_manifest(uuid,text);
CREATE OR REPLACE FUNCTION engine.open_transfer_manifest(
 p_permit_id uuid,p_manifest_no text,p_idempotency_key text)
RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE p transport.permits%ROWTYPE; v_id uuid; v_replay uuid;
BEGIN
 SELECT * INTO p FROM transport.permits WHERE id=p_permit_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_NOT_FOUND'; END IF;
 PERFORM security.require_location_permission('transport.dispatch',p.source_location_id,
   'transport','permits',p.id);
 v_replay:=engine.begin_idempotent(
   'transport.open_manifest',p_idempotency_key,
   jsonb_build_object('permit_id',p_permit_id,'manifest_no',p_manifest_no));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED') THEN RAISE EXCEPTION 'PERMIT_NOT_READY'; END IF;
 INSERT INTO engine.transfer_manifests(permit_id,manifest_no) VALUES(p.id,p_manifest_no) RETURNING id INTO v_id;
 PERFORM security.record_location_action('transport.dispatch',p.source_location_id,
   'engine','transfer_manifests',v_id,jsonb_build_object('permit_id',p.id));
 PERFORM engine.complete_idempotent('transport.open_manifest',p_idempotency_key,v_id);
 RETURN v_id;
END $$;

-- -----------------------------------------------------------------------------
-- 6) Destruction with independent approval and SoD recording
-- -----------------------------------------------------------------------------

-- Destruction is a controlled stock-out; approval evidence is mandatory and
-- the approver of the destruction decision may not execute it.
CREATE OR REPLACE FUNCTION engine.destroy_stock(
 p_recall_case_id uuid,p_lot_id uuid,p_location_id uuid,p_quantity numeric,
 p_approval_id uuid,p_evidence_document_id uuid,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE a engine.approval_decisions%ROWTYPE; v_tx uuid; v_actor uuid; v_replay uuid;
BEGIN
 v_actor:=security.require_location_permission('recall.destroy.execute',p_location_id,
   'recall','cases',p_recall_case_id);
 v_replay:=engine.begin_idempotent(
   'recall.destroy_stock',p_idempotency_key,
   jsonb_build_object('recall_case_id',p_recall_case_id,'lot_id',p_lot_id,
     'location_id',p_location_id,'quantity',p_quantity,
     'approval_id',p_approval_id,'evidence_document_id',p_evidence_document_id,
     'reason',p_reason));
 IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
 SELECT * INTO a FROM engine.approval_decisions WHERE id=p_approval_id AND decision='APPROVED'
   AND entity_schema='recall' AND entity_table='cases' AND entity_id=p_recall_case_id;
 IF NOT FOUND OR p_evidence_document_id IS NULL THEN RAISE EXCEPTION 'APPROVED_DESTRUCTION_AND_EVIDENCE_REQUIRED'; END IF;
 IF a.actor_user_id=v_actor THEN RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 PERFORM security.record_location_action('recall.destroy.execute',p_location_id,
   'recall','cases',p_recall_case_id,
   jsonb_build_object('approval_id',a.id,'lot_id',p_lot_id,
     'location_id',p_location_id,'quantity',p_quantity,
     'evidence_document_id',p_evidence_document_id));
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'DESTRUCTION',-p_quantity,0,0,p_reason,'recall','cases',p_recall_case_id,p_idempotency_key);
 INSERT INTO engine.recall_actions(recall_case_id,lot_id,location_id,action_type,quantity,evidence_document_id,performed_by,approved_by,approved_at,notes)
 VALUES(p_recall_case_id,p_lot_id,p_location_id,'DESTROY',p_quantity,p_evidence_document_id,v_actor,a.actor_user_id,a.decided_at,p_reason);
 UPDATE recall.case_lots SET destroyed_quantity=destroyed_quantity+p_quantity
 WHERE recall_case_id=p_recall_case_id AND lot_id=p_lot_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'RECALL_LOT_NOT_REGISTERED'; END IF;
 PERFORM engine.complete_idempotent('recall.destroy_stock',p_idempotency_key,v_tx);
 RETURN v_tx;
END $$;

-- -----------------------------------------------------------------------------
-- 7) Hardening
-- -----------------------------------------------------------------------------
-- New functions receive PUBLIC EXECUTE by default in PostgreSQL. Fail closed.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA engine FROM PUBLIC;

COMMENT ON FUNCTION engine.begin_idempotent(text,text,jsonb) IS
'Reserves an idempotency key or returns the original entity id on a safe replay. Internal helper; do not grant to application roles.';
COMMENT ON FUNCTION engine.complete_idempotent(text,text,uuid) IS
'Stores the original result of an idempotent engine command. Internal helper; do not grant to application roles.';
COMMENT ON FUNCTION engine.post_inventory(uuid,uuid,text,numeric,numeric,numeric,text,text,text,uuid,text) IS
'Internal primitive. Exact replay returns the original transaction id; a different movement under the same key raises IDEMPOTENCY_CONFLICT. Do not grant EXECUTE to application roles.';

-- The resolver hardening note still applies: create a dedicated NOLOGIN owner
-- for SECURITY DEFINER functions, transfer ownership, and grant only the
-- approved engine functions to the runtime role after the role matrix is signed.
COMMIT;
