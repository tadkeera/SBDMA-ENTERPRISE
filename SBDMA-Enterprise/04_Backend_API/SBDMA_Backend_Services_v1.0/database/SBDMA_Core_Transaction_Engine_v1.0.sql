-- =============================================================================
-- SBDMA Core Business Logic & Transaction Engine v1.0
-- Additive module for SBDMA Database Schema v2.1.0 | PostgreSQL 15+
-- Apply only after v2.1 schema; test on a restored staging database first.
-- All quantities use the lot's inventory unit; conversion is not implicit.
-- =============================================================================
BEGIN;
CREATE SCHEMA IF NOT EXISTS engine;

-- Idempotency prevents duplicate postings when clients retry requests.
CREATE TABLE IF NOT EXISTS engine.idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_code text NOT NULL,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  result jsonb,
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(operation_code, idempotency_key)
);

-- Explicit stock-state deltas make ledger semantics unambiguous.
ALTER TABLE logistics.inventory_ledger
  ADD COLUMN IF NOT EXISTS on_hand_delta numeric(18,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS held_delta numeric(18,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reserved_delta numeric(18,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS idempotency_key text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_ledger_idempotency
  ON logistics.inventory_ledger(idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS engine.hold_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_no text NOT NULL UNIQUE,
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  quantity numeric(18,3) NOT NULL CHECK(quantity > 0),
  released_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(released_quantity >= 0),
  hold_reason text NOT NULL,
  source_schema text, source_table text, source_id uuid,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','PARTIALLY_RELEASED','RELEASED','CANCELLED')),
  created_by uuid REFERENCES core.app_users(id), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(released_quantity <= quantity)
);

CREATE TABLE IF NOT EXISTS engine.approval_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id uuid REFERENCES workflow.approvals(id),
  entity_schema text NOT NULL, entity_table text NOT NULL, entity_id uuid NOT NULL,
  stage_code text NOT NULL, decision text NOT NULL CHECK(decision IN ('APPROVED','REJECTED','RETURNED')),
  decision_reason text NOT NULL, actor_user_id uuid NOT NULL REFERENCES core.app_users(id),
  decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  request_id text, evidence jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS engine.recall_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recall_case_id uuid NOT NULL REFERENCES recall.cases(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  action_type text NOT NULL CHECK(action_type IN ('RECOVER','DESTROY')),
  quantity numeric(18,3) NOT NULL CHECK(quantity > 0),
  evidence_document_id uuid REFERENCES documents.documents(id),
  performed_by uuid NOT NULL REFERENCES core.app_users(id),
  performed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  approved_by uuid REFERENCES core.app_users(id), approved_at timestamptz,
  notes text
);

CREATE TABLE IF NOT EXISTS engine.transfer_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  permit_id uuid NOT NULL REFERENCES transport.permits(id),
  manifest_no text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','DISPATCHED','PARTIALLY_RECEIVED','RECEIVED','CLOSED','CANCELLED')),
  dispatched_at timestamptz, dispatched_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS engine.transfer_manifest_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES engine.transfer_manifests(id),
  permit_line_id uuid NOT NULL REFERENCES transport.permit_lines(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  dispatched_quantity numeric(18,3) NOT NULL CHECK(dispatched_quantity > 0),
  received_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK(received_quantity >= 0),
  CHECK(received_quantity <= dispatched_quantity), UNIQUE(manifest_id, permit_line_id)
);

-- Permission check. Server must set app.user_id from its authenticated session.
CREATE OR REPLACE FUNCTION engine.current_actor() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE v text;
BEGIN
  v := NULLIF(current_setting('app.user_id', true), '');
  IF v IS NULL THEN RAISE EXCEPTION 'AUTHENTICATED_ACTOR_REQUIRED'; END IF;
  RETURN v::uuid;
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'INVALID_ACTOR_CONTEXT';
END $$;

CREATE OR REPLACE FUNCTION engine.require_permission(p_permission_code text)
RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor := engine.current_actor();
  IF NOT EXISTS (
    SELECT 1 FROM core.user_roles ur
    JOIN core.role_permissions rp ON rp.role_id=ur.role_id
    JOIN core.permissions p ON p.id=rp.permission_id
    WHERE ur.user_id=v_actor AND ur.revoked_at IS NULL
      AND ur.facility_id IS NULL -- fail closed until facility-scoped command context is implemented
      AND p.permission_code=p_permission_code
  ) THEN RAISE EXCEPTION 'PERMISSION_DENIED: %', p_permission_code; END IF;
  IF NOT EXISTS (SELECT 1 FROM core.app_users WHERE id=v_actor AND is_active) THEN
    RAISE EXCEPTION 'ACTOR_INACTIVE';
  END IF;
  RETURN v_actor;
END $$;

-- Internal posting primitive. Caller controls business-level state transition.
CREATE OR REPLACE FUNCTION engine.post_inventory(
  p_lot_id uuid, p_location_id uuid, p_movement_type text,
  p_on_hand_delta numeric, p_held_delta numeric, p_reserved_delta numeric,
  p_reason text, p_reference_schema text, p_reference_table text,
  p_reference_id uuid, p_idempotency_key text
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_actor uuid; v_account logistics.inventory_accounts%ROWTYPE;
        v_tx uuid := gen_random_uuid(); v_existing uuid;
BEGIN
  v_actor := engine.current_actor();
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'VALID_IDEMPOTENCY_KEY_REQUIRED';
  END IF;
  SELECT id INTO v_existing FROM logistics.inventory_ledger WHERE idempotency_key=p_idempotency_key;
  IF v_existing IS NOT NULL THEN RAISE EXCEPTION 'IDEMPOTENT_REPLAY: operation already posted; fetch the original transaction result'; END IF;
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

CREATE OR REPLACE FUNCTION engine.receive_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_reference_id uuid,
 p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
 PERFORM engine.require_permission('inventory.receive');
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 RETURN engine.post_inventory(p_lot_id,p_location_id,'RECEIPT',p_quantity,0,0,p_reason,'logistics','shipments',p_reference_id,p_idempotency_key);
END $$;

CREATE OR REPLACE FUNCTION engine.place_hold(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_hold_no text,p_reason text,
 p_source_schema text,p_source_table text,p_source_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_actor uuid; v_hold uuid; v_tx uuid;
BEGIN
 v_actor:=engine.require_permission('inventory.hold');
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_hold:=gen_random_uuid();
 INSERT INTO engine.hold_cases(id,hold_no,lot_id,location_id,quantity,hold_reason,source_schema,source_table,source_id,created_by)
 VALUES(v_hold,p_hold_no,p_lot_id,p_location_id,p_quantity,p_reason,p_source_schema,p_source_table,p_source_id,v_actor);
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'HOLD',0,p_quantity,0,p_reason,p_source_schema,p_source_table,p_source_id,p_idempotency_key);
 RETURN v_hold;
END $$;

CREATE OR REPLACE FUNCTION engine.release_hold(
 p_hold_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE h engine.hold_cases%ROWTYPE; v_actor uuid; v_tx uuid;
BEGIN
 v_actor:=engine.require_permission('inventory.release_hold');
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF NOT FOUND OR h.status IN ('RELEASED','CANCELLED') THEN RAISE EXCEPTION 'HOLD_NOT_ACTIVE'; END IF;
 IF p_quantity<=0 OR h.released_quantity+p_quantity>h.quantity THEN RAISE EXCEPTION 'INVALID_RELEASE_QUANTITY'; END IF;
 v_tx:=engine.post_inventory(h.lot_id,h.location_id,'RELEASE_HOLD',0,-p_quantity,0,p_reason,'engine','hold_cases',h.id,p_idempotency_key);
 UPDATE engine.hold_cases SET released_quantity=released_quantity+p_quantity,
  status=CASE WHEN released_quantity+p_quantity=quantity THEN 'RELEASED' ELSE 'PARTIALLY_RELEASED' END WHERE id=h.id;
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.reserve_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_permit_line_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_tx uuid; v_actor uuid; v_line transport.permit_lines%ROWTYPE; v_permit transport.permits%ROWTYPE;
BEGIN
 v_actor:=engine.require_permission('transport.approve');
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 SELECT * INTO v_line FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND OR v_line.lot_id<>p_lot_id THEN RAISE EXCEPTION 'PERMIT_LINE_LOT_MISMATCH'; END IF;
 SELECT * INTO v_permit FROM transport.permits WHERE id=v_line.permit_id FOR UPDATE;
 IF v_permit.status NOT IN ('APPROVED','RESERVED') OR v_permit.source_location_id<>p_location_id THEN RAISE EXCEPTION 'PERMIT_NOT_RESERVABLE_AT_SOURCE'; END IF;
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'RESERVE',0,0,p_quantity,'Transport permit reservation','transport','permit_lines',p_permit_line_id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity+p_quantity
 WHERE id=p_permit_line_id AND lot_id=p_lot_id AND reserved_quantity+p_quantity<=requested_quantity;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_RESERVATION_EXCEEDS_REQUEST'; END IF;
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.unreserve_stock(
 p_permit_line_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 PERFORM engine.require_permission('transport.cancel_reservation');
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 IF p_quantity<=0 OR p_quantity>l.reserved_quantity-l.dispatched_quantity THEN RAISE EXCEPTION 'INVALID_UNRESERVE_QUANTITY'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p.source_location_id,'UNRESERVE',0,0,-p_quantity,p_reason,'transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity-p_quantity WHERE id=l.id;
 RETURN v_tx;
END $$;

-- Approval records are append-only decisions; workflow row is a current-state projection.
CREATE OR REPLACE FUNCTION engine.decide_approval(
 p_approval_id uuid,p_decision text,p_note text,p_permission_code text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE a workflow.approvals%ROWTYPE; v_actor uuid; v_id uuid;
BEGIN
 v_actor:=engine.require_permission(p_permission_code);
 SELECT * INTO a FROM workflow.approvals WHERE id=p_approval_id FOR UPDATE;
 IF NOT FOUND OR a.decision<>'PENDING' THEN RAISE EXCEPTION 'APPROVAL_NOT_PENDING'; END IF;
 IF a.assigned_to IS NOT NULL AND a.assigned_to<>v_actor THEN RAISE EXCEPTION 'APPROVAL_NOT_ASSIGNED_TO_ACTOR'; END IF;
 IF p_decision NOT IN ('APPROVED','REJECTED','RETURNED') OR length(trim(COALESCE(p_note,'')))=0 THEN
   RAISE EXCEPTION 'DECISION_AND_REASON_REQUIRED'; END IF;
 UPDATE workflow.approvals SET decision=p_decision,decision_note=p_note,decided_at=clock_timestamp() WHERE id=a.id;
 INSERT INTO engine.approval_decisions(approval_id,entity_schema,entity_table,entity_id,stage_code,decision,decision_reason,actor_user_id,request_id)
 VALUES(a.id,a.entity_schema,a.entity_table,a.entity_id,a.approval_stage,p_decision,p_note,v_actor,NULLIF(current_setting('app.request_id',true),'')) RETURNING id INTO v_id;
 RETURN v_id;
END $$;

-- Approve a laboratory result only after analyst entry and independent review.
CREATE OR REPLACE FUNCTION engine.approve_lab_result(p_result_id uuid,p_decision text,p_note text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r laboratory.test_results%ROWTYPE; v_actor uuid;
BEGIN
 v_actor:=engine.require_permission('laboratory.result.approve');
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id FOR UPDATE;
 IF NOT FOUND OR r.approved_at IS NOT NULL THEN RAISE EXCEPTION 'RESULT_NOT_APPROVABLE'; END IF;
 IF r.analyst_id IS NULL OR r.reviewed_by IS NULL THEN RAISE EXCEPTION 'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED'; END IF;
 IF r.analyst_id=v_actor OR r.reviewed_by=v_actor THEN RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF p_decision NOT IN ('PASS','FAIL','INCONCLUSIVE','NOT_APPLICABLE') THEN RAISE EXCEPTION 'INVALID_LAB_OUTCOME'; END IF;
 IF p_decision='INCONCLUSIVE' AND length(trim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
 UPDATE laboratory.test_results SET outcome=p_decision,approved_by=v_actor,approved_at=clock_timestamp(),is_locked=true WHERE id=r.id;
 UPDATE laboratory.test_orders SET status='COMPLETED',completed_at=clock_timestamp() WHERE id=r.test_order_id;
 UPDATE sampling.sample_cases SET status='RESULTED' WHERE id=(SELECT sample_case_id FROM laboratory.test_orders WHERE id=r.test_order_id);
 RETURN r.id;
END $$;

-- Explicit release decision: PASS may release only the matching active hold.
CREATE OR REPLACE FUNCTION engine.apply_lab_disposition(
 p_result_id uuid,p_hold_id uuid,p_release_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE r laboratory.test_results%ROWTYPE; h engine.hold_cases%ROWTYPE;
BEGIN
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id AND approved_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'APPROVED_LAB_RESULT_REQUIRED'; END IF;
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF h.lot_id<>(SELECT sc.lot_id FROM laboratory.test_orders o JOIN sampling.sample_cases sc ON sc.id=o.sample_case_id WHERE o.id=r.test_order_id) THEN
   RAISE EXCEPTION 'LAB_RESULT_HOLD_LOT_MISMATCH'; END IF;
 IF r.outcome='PASS' THEN RETURN engine.release_hold(p_hold_id,p_release_quantity,p_reason,p_idempotency_key);
 ELSIF r.outcome IN ('FAIL','INCONCLUSIVE') THEN RAISE EXCEPTION 'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE';
 ELSE RAISE EXCEPTION 'RESULT_NOT_A_DISPOSITION'; END IF;
END $$;

-- Dispatch consumes reserved stock, preserving on-hand while reducing reserved.
CREATE OR REPLACE FUNCTION engine.dispatch_permit_line(
 p_permit_line_id uuid,p_quantity numeric,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 PERFORM engine.require_permission('transport.dispatch');
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED','PARTIALLY_RECEIVED') THEN RAISE EXCEPTION 'PERMIT_NOT_DISPATCHABLE'; END IF;
 IF p_quantity<=0 OR l.dispatched_quantity+p_quantity>l.reserved_quantity THEN RAISE EXCEPTION 'DISPATCH_EXCEEDS_RESERVED'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p.source_location_id,'TRANSFER_OUT',-p_quantity,0,-p_quantity,'Permit dispatch','transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET dispatched_quantity=dispatched_quantity+p_quantity WHERE id=l.id;
 RETURN v_tx;
END $$;

-- Receipt is partial-capable; discrepancies are recorded and never auto-adjusted.
CREATE OR REPLACE FUNCTION engine.receive_permit_line(
 p_permit_line_id uuid,p_destination_location_id uuid,p_quantity numeric,p_receipt_id uuid,
 p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 PERFORM engine.require_permission('transport.receive');
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 IF p_quantity<=0 OR l.received_quantity+p_quantity>l.dispatched_quantity THEN RAISE EXCEPTION 'RECEIPT_EXCEEDS_DISPATCH'; END IF;
 IF NOT EXISTS (SELECT 1 FROM transport.receipts WHERE id=p_receipt_id AND permit_id=p.id) THEN RAISE EXCEPTION 'VALID_PERMIT_RECEIPT_REQUIRED'; END IF;
 IF p.destination_location_id<>p_destination_location_id THEN RAISE EXCEPTION 'DESTINATION_MISMATCH'; END IF;
 v_tx:=engine.post_inventory(l.lot_id,p_destination_location_id,'TRANSFER_IN',p_quantity,0,0,'Permit receipt','transport','receipts',p_receipt_id,p_idempotency_key);
 UPDATE transport.permit_lines SET received_quantity=received_quantity+p_quantity WHERE id=l.id;
 RETURN v_tx;
END $$;

CREATE OR REPLACE FUNCTION engine.open_transfer_manifest(p_permit_id uuid,p_manifest_no text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE p transport.permits%ROWTYPE; v_id uuid;
BEGIN
 PERFORM engine.require_permission('transport.dispatch');
 SELECT * INTO p FROM transport.permits WHERE id=p_permit_id FOR UPDATE;
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED') THEN RAISE EXCEPTION 'PERMIT_NOT_READY'; END IF;
 INSERT INTO engine.transfer_manifests(permit_id,manifest_no) VALUES(p.id,p_manifest_no) RETURNING id INTO v_id;
 RETURN v_id;
END $$;

-- Destruction is a controlled stock-out; approval evidence is mandatory.
CREATE OR REPLACE FUNCTION engine.destroy_stock(
 p_recall_case_id uuid,p_lot_id uuid,p_location_id uuid,p_quantity numeric,
 p_approval_id uuid,p_evidence_document_id uuid,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE a engine.approval_decisions%ROWTYPE; v_tx uuid; v_actor uuid;
BEGIN
 v_actor:=engine.require_permission('recall.destroy.execute');
 SELECT * INTO a FROM engine.approval_decisions WHERE id=p_approval_id AND decision='APPROVED'
   AND entity_schema='recall' AND entity_table='cases' AND entity_id=p_recall_case_id;
 IF NOT FOUND OR p_evidence_document_id IS NULL THEN RAISE EXCEPTION 'APPROVED_DESTRUCTION_AND_EVIDENCE_REQUIRED'; END IF;
 IF p_quantity<=0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_tx:=engine.post_inventory(p_lot_id,p_location_id,'DESTRUCTION',-p_quantity,0,0,p_reason,'recall','cases',p_recall_case_id,p_idempotency_key);
 INSERT INTO engine.recall_actions(recall_case_id,lot_id,location_id,action_type,quantity,evidence_document_id,performed_by,approved_by,approved_at,notes)
 VALUES(p_recall_case_id,p_lot_id,p_location_id,'DESTROY',p_quantity,p_evidence_document_id,v_actor,a.actor_user_id,a.decided_at,p_reason);
 UPDATE recall.case_lots SET destroyed_quantity=destroyed_quantity+p_quantity
 WHERE recall_case_id=p_recall_case_id AND lot_id=p_lot_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'RECALL_LOT_NOT_REGISTERED'; END IF;
 RETURN v_tx;
END $$;

-- Append-only protection at the database object level (DB superusers remain trusted).
CREATE OR REPLACE FUNCTION engine.reject_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_RECORD: % cannot be changed or deleted', TG_TABLE_NAME;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_ledger_append_only ON logistics.inventory_ledger;
CREATE TRIGGER trg_inventory_ledger_append_only
  BEFORE UPDATE OR DELETE ON logistics.inventory_ledger
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();
DROP TRIGGER IF EXISTS trg_approval_decisions_append_only ON engine.approval_decisions;
CREATE TRIGGER trg_approval_decisions_append_only
  BEFORE UPDATE OR DELETE ON engine.approval_decisions
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();
DROP TRIGGER IF EXISTS trg_recall_actions_append_only ON engine.recall_actions;
CREATE TRIGGER trg_recall_actions_append_only
  BEFORE UPDATE OR DELETE ON engine.recall_actions
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();

-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default.
-- Fail closed: DBA grants only the approved wrapper functions to the API role.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA engine FROM PUBLIC;

-- Reject direct writes by application roles in production; grant EXECUTE only
-- on approved engine functions after role/permission matrix is signed off.
COMMENT ON TABLE logistics.inventory_ledger IS
'Append-only stock ledger. quantity_delta is legacy magnitude/sign; on_hand_delta, held_delta and reserved_delta are authoritative state deltas.';
COMMENT ON FUNCTION engine.post_inventory IS
'Internal primitive. Do not grant EXECUTE to application roles; expose only validated public engine functions.';

COMMIT;
