-- =============================================================================
-- SBDMA Authorization Resource Resolver & Transaction Integration v1.0
-- Requires, in order:
--   1) SBDMA_Database_Schema_v2.1.sql
--   2) SBDMA_Core_Transaction_Engine_v1.0.sql
--   3) SBDMA_Security_Database_Extension_v1.0.sql
--   4) SBDMA_Authorization_Engine_v1.0.sql
-- PostgreSQL 15+
-- This migration derives resource scope from database rows. Client-supplied
-- organization/unit/facility values are never used for authorization.
-- =============================================================================
BEGIN;

-- Resolve a facility to its canonical organizational scope.
CREATE OR REPLACE FUNCTION security.require_facility_permission(
  p_permission_code text,
  p_facility_id uuid,
  p_entity_schema text DEFAULT NULL,
  p_entity_table text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE v_org uuid; v_unit uuid; v_actor uuid;
BEGIN
  IF p_facility_id IS NULL THEN RAISE EXCEPTION 'RESOURCE_FACILITY_REQUIRED'; END IF;
  SELECT f.organization_id, f.organizational_unit_id
    INTO v_org, v_unit
  FROM core.facilities f
  WHERE f.id = p_facility_id AND f.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESOURCE_FACILITY_NOT_FOUND_OR_INACTIVE'; END IF;
  IF v_unit IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM core.organizational_units u
    WHERE u.id = v_unit AND u.is_active
      AND (u.organization_id = v_org OR v_org IS NULL)
  ) THEN RAISE EXCEPTION 'RESOURCE_ORGANIZATIONAL_UNIT_INVALID'; END IF;
  v_actor := security.require_permission(
    p_permission_code, v_org, v_unit, p_facility_id,
    p_entity_schema, p_entity_table, p_entity_id
  );
  RETURN v_actor;
END;
$$;

-- Logistics locations are not facilities. Resolve the relationship in the DB.
CREATE OR REPLACE FUNCTION security.require_location_permission(
  p_permission_code text,
  p_location_id uuid,
  p_entity_schema text DEFAULT NULL,
  p_entity_table text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE v_facility uuid;
BEGIN
  SELECT l.facility_id INTO v_facility
  FROM logistics.locations l
  WHERE l.id = p_location_id AND l.is_active;
  IF NOT FOUND OR v_facility IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_LOCATION_NOT_MAPPED_TO_ACTIVE_FACILITY';
  END IF;
  RETURN security.require_facility_permission(
    p_permission_code, v_facility, p_entity_schema, p_entity_table, p_entity_id
  );
END;
$$;

-- Record a successful action with the same DB-derived scope used for checking.
CREATE OR REPLACE FUNCTION security.record_facility_action(
  p_permission_code text, p_facility_id uuid,
  p_entity_schema text, p_entity_table text, p_entity_id uuid,
  p_details jsonb DEFAULT '{}'::jsonb
) RETURNS bigint
LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_org uuid; v_unit uuid;
BEGIN
  SELECT organization_id, organizational_unit_id
    INTO v_org, v_unit FROM core.facilities
  WHERE id = p_facility_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESOURCE_FACILITY_NOT_FOUND_OR_INACTIVE'; END IF;
  RETURN security.record_authorized_action(
    p_permission_code, p_entity_schema, p_entity_table, p_entity_id,
    v_org, v_unit, p_facility_id, p_details
  );
END;
$$;

CREATE OR REPLACE FUNCTION security.record_location_action(
  p_permission_code text, p_location_id uuid,
  p_entity_schema text, p_entity_table text, p_entity_id uuid,
  p_details jsonb DEFAULT '{}'::jsonb
) RETURNS bigint
LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_facility uuid;
BEGIN
  SELECT facility_id INTO v_facility FROM logistics.locations
  WHERE id = p_location_id AND is_active;
  IF NOT FOUND OR v_facility IS NULL THEN
    RAISE EXCEPTION 'RESOURCE_LOCATION_NOT_MAPPED_TO_ACTIVE_FACILITY';
  END IF;
  RETURN security.record_facility_action(
    p_permission_code, v_facility, p_entity_schema, p_entity_table, p_entity_id, p_details
  );
END;
$$;

-- Inspection resolver. Inspection v2.1 has a facility_id but no inspection
-- command function yet; every future state-changing command must call this
-- helper inside its own transaction before mutating the inspection.
CREATE OR REPLACE FUNCTION engine.authorize_inspection_action(
  p_inspection_id uuid, p_permission_code text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
VOLATILE AS $$
DECLARE v_facility uuid; v_actor uuid;
BEGIN
  SELECT facility_id INTO v_facility
  FROM inspection.inspections
  WHERE id = p_inspection_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INSPECTION_NOT_FOUND'; END IF;
  v_actor := security.require_facility_permission(
    p_permission_code, v_facility, 'inspection', 'inspections', p_inspection_id
  );
  RETURN v_actor;
END;
$$;

-- -----------------------------------------------------------------------------
-- Inventory & Holds: replace global-only checks with DB-derived location scope.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.receive_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_reference_id uuid,
 p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE v_actor uuid; v_tx uuid;
BEGIN
 v_actor := security.require_location_permission(
   'inventory.receive', p_location_id, 'logistics', 'shipments', p_reference_id
 );
 IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_tx := engine.post_inventory(p_lot_id,p_location_id,'RECEIPT',p_quantity,0,0,
   p_reason,'logistics','shipments',p_reference_id,p_idempotency_key);
 PERFORM security.record_location_action('inventory.receive',p_location_id,
   'logistics','shipments',p_reference_id,jsonb_build_object('transaction_id',v_tx));
 RETURN v_tx;
END;
$$;

CREATE OR REPLACE FUNCTION engine.place_hold(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_hold_no text,p_reason text,
 p_source_schema text,p_source_table text,p_source_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE v_actor uuid; v_hold uuid; v_tx uuid;
BEGIN
 v_actor := security.require_location_permission('inventory.hold',p_location_id);
 IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_hold := gen_random_uuid();
 INSERT INTO engine.hold_cases(id,hold_no,lot_id,location_id,quantity,hold_reason,
   source_schema,source_table,source_id,created_by)
 VALUES(v_hold,p_hold_no,p_lot_id,p_location_id,p_quantity,p_reason,
   p_source_schema,p_source_table,p_source_id,v_actor);
 v_tx := engine.post_inventory(p_lot_id,p_location_id,'HOLD',0,p_quantity,0,
   p_reason,p_source_schema,p_source_table,p_source_id,p_idempotency_key);
 PERFORM security.record_location_action('inventory.hold',p_location_id,
   'engine','hold_cases',v_hold,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_hold;
END;
$$;

CREATE OR REPLACE FUNCTION engine.release_hold(
 p_hold_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE h engine.hold_cases%ROWTYPE; v_actor uuid; v_tx uuid;
BEGIN
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF NOT FOUND OR h.status IN ('RELEASED','CANCELLED') THEN RAISE EXCEPTION 'HOLD_NOT_ACTIVE'; END IF;
 v_actor := security.require_location_permission('inventory.release_hold',h.location_id,
   'engine','hold_cases',h.id);
 IF p_quantity <= 0 OR h.released_quantity+p_quantity > h.quantity THEN
   RAISE EXCEPTION 'INVALID_RELEASE_QUANTITY';
 END IF;
 v_tx := engine.post_inventory(h.lot_id,h.location_id,'RELEASE_HOLD',0,-p_quantity,0,
   p_reason,'engine','hold_cases',h.id,p_idempotency_key);
 UPDATE engine.hold_cases SET released_quantity=released_quantity+p_quantity,
   status=CASE WHEN released_quantity+p_quantity=quantity THEN 'RELEASED' ELSE 'PARTIALLY_RELEASED' END
 WHERE id=h.id;
 PERFORM security.record_location_action('inventory.release_hold',h.location_id,
   'engine','hold_cases',h.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_tx;
END;
$$;

-- -----------------------------------------------------------------------------
-- Transport: derive source scope for reserve/unreserve/dispatch and destination
-- scope for receipt. The client location must match the permit's persisted data.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.reserve_stock(
 p_lot_id uuid,p_location_id uuid,p_quantity numeric,p_permit_line_id uuid,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE v_tx uuid; v_actor uuid; v_line transport.permit_lines%ROWTYPE; v_permit transport.permits%ROWTYPE;
BEGIN
 SELECT * INTO v_line FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND OR v_line.lot_id<>p_lot_id THEN RAISE EXCEPTION 'PERMIT_LINE_LOT_MISMATCH'; END IF;
 SELECT * INTO v_permit FROM transport.permits WHERE id=v_line.permit_id FOR UPDATE;
 IF v_permit.status NOT IN ('APPROVED','RESERVED') OR v_permit.source_location_id<>p_location_id THEN
   RAISE EXCEPTION 'PERMIT_NOT_RESERVABLE_AT_SOURCE'; END IF;
 v_actor := security.require_location_permission('transport.approve',v_permit.source_location_id,
   'transport','permit_lines',v_line.id);
 IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
 v_tx := engine.post_inventory(p_lot_id,p_location_id,'RESERVE',0,0,p_quantity,
   'Transport permit reservation','transport','permit_lines',p_permit_line_id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity+p_quantity
 WHERE id=p_permit_line_id AND lot_id=p_lot_id AND reserved_quantity+p_quantity<=requested_quantity;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_RESERVATION_EXCEEDS_REQUEST'; END IF;
 PERFORM security.record_location_action('transport.approve',v_permit.source_location_id,
   'transport','permit_lines',v_line.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_tx;
END;
$$;

CREATE OR REPLACE FUNCTION engine.unreserve_stock(
 p_permit_line_id uuid,p_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 PERFORM security.require_location_permission('transport.cancel_reservation',p.source_location_id,
   'transport','permit_lines',l.id);
 IF p_quantity<=0 OR p_quantity>l.reserved_quantity-l.dispatched_quantity THEN
   RAISE EXCEPTION 'INVALID_UNRESERVE_QUANTITY'; END IF;
 v_tx := engine.post_inventory(l.lot_id,p.source_location_id,'UNRESERVE',0,0,-p_quantity,
   p_reason,'transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET reserved_quantity=reserved_quantity-p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.cancel_reservation',p.source_location_id,
   'transport','permit_lines',l.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_tx;
END;
$$;

CREATE OR REPLACE FUNCTION engine.dispatch_permit_line(
 p_permit_line_id uuid,p_quantity numeric,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 PERFORM security.require_location_permission('transport.dispatch',p.source_location_id,
   'transport','permit_lines',l.id);
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED','PARTIALLY_RECEIVED') THEN
   RAISE EXCEPTION 'PERMIT_NOT_DISPATCHABLE'; END IF;
 IF p_quantity<=0 OR l.dispatched_quantity+p_quantity>l.reserved_quantity THEN
   RAISE EXCEPTION 'DISPATCH_EXCEEDS_RESERVED'; END IF;
 v_tx := engine.post_inventory(l.lot_id,p.source_location_id,'TRANSFER_OUT',-p_quantity,0,-p_quantity,
   'Permit dispatch','transport','permit_lines',l.id,p_idempotency_key);
 UPDATE transport.permit_lines SET dispatched_quantity=dispatched_quantity+p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.dispatch',p.source_location_id,
   'transport','permit_lines',l.id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_tx;
END;
$$;

CREATE OR REPLACE FUNCTION engine.receive_permit_line(
 p_permit_line_id uuid,p_destination_location_id uuid,p_quantity numeric,p_receipt_id uuid,
 p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE l transport.permit_lines%ROWTYPE; p transport.permits%ROWTYPE; v_tx uuid;
BEGIN
 SELECT * INTO l FROM transport.permit_lines WHERE id=p_permit_line_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_LINE_NOT_FOUND'; END IF;
 SELECT * INTO p FROM transport.permits WHERE id=l.permit_id FOR UPDATE;
 IF p.destination_location_id<>p_destination_location_id THEN RAISE EXCEPTION 'DESTINATION_MISMATCH'; END IF;
 PERFORM security.require_location_permission('transport.receive',p.destination_location_id,
   'transport','permit_lines',l.id);
 IF p_quantity<=0 OR l.received_quantity+p_quantity>l.dispatched_quantity THEN
   RAISE EXCEPTION 'RECEIPT_EXCEEDS_DISPATCH'; END IF;
 IF NOT EXISTS (SELECT 1 FROM transport.receipts WHERE id=p_receipt_id AND permit_id=p.id) THEN
   RAISE EXCEPTION 'VALID_PERMIT_RECEIPT_REQUIRED'; END IF;
 v_tx := engine.post_inventory(l.lot_id,p.destination_location_id,'TRANSFER_IN',p_quantity,0,0,
   'Permit receipt','transport','receipts',p_receipt_id,p_idempotency_key);
 UPDATE transport.permit_lines SET received_quantity=received_quantity+p_quantity WHERE id=l.id;
 PERFORM security.record_location_action('transport.receive',p.destination_location_id,
   'transport','receipts',p_receipt_id,jsonb_build_object('transaction_id',v_tx,'quantity',p_quantity));
 RETURN v_tx;
END;
$$;

CREATE OR REPLACE FUNCTION engine.open_transfer_manifest(p_permit_id uuid,p_manifest_no text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE p transport.permits%ROWTYPE; v_id uuid;
BEGIN
 SELECT * INTO p FROM transport.permits WHERE id=p_permit_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PERMIT_NOT_FOUND'; END IF;
 PERFORM security.require_location_permission('transport.dispatch',p.source_location_id,
   'transport','permits',p.id);
 IF p.status NOT IN ('APPROVED','RESERVED','DISPATCHED') THEN RAISE EXCEPTION 'PERMIT_NOT_READY'; END IF;
 INSERT INTO engine.transfer_manifests(permit_id,manifest_no) VALUES(p.id,p_manifest_no) RETURNING id INTO v_id;
 PERFORM security.record_location_action('transport.dispatch',p.source_location_id,
   'engine','transfer_manifests',v_id,jsonb_build_object('permit_id',p.id));
 RETURN v_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- Laboratory: derive scope from test_order.laboratory_facility_id, never from
-- request payload. Analyst/reviewer/approver separation is enforced in SQL.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.approve_lab_result(p_result_id uuid,p_decision text,p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE r laboratory.test_results%ROWTYPE; o laboratory.test_orders%ROWTYPE; v_actor uuid;
BEGIN
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id FOR UPDATE;
 IF NOT FOUND OR r.approved_at IS NOT NULL THEN RAISE EXCEPTION 'RESULT_NOT_APPROVABLE'; END IF;
 SELECT * INTO o FROM laboratory.test_orders WHERE id=r.test_order_id FOR UPDATE;
 IF NOT FOUND OR o.laboratory_facility_id IS NULL THEN RAISE EXCEPTION 'RESULT_LABORATORY_FACILITY_REQUIRED'; END IF;
 v_actor := security.require_facility_permission('laboratory.result.approve',o.laboratory_facility_id,
   'laboratory','test_results',r.id);
 IF r.analyst_id IS NULL OR r.reviewed_by IS NULL THEN
   RAISE EXCEPTION 'ANALYSIS_AND_INDEPENDENT_REVIEW_REQUIRED'; END IF;
 IF r.analyst_id=v_actor OR r.reviewed_by=v_actor THEN
   RAISE EXCEPTION 'SEGREGATION_OF_DUTIES_VIOLATION'; END IF;
 IF p_decision NOT IN ('PASS','FAIL','INCONCLUSIVE','NOT_APPLICABLE') THEN RAISE EXCEPTION 'INVALID_LAB_OUTCOME'; END IF;
 IF p_decision='INCONCLUSIVE' AND length(trim(COALESCE(p_note,'')))=0 THEN RAISE EXCEPTION 'REASON_REQUIRED'; END IF;
 UPDATE laboratory.test_results SET outcome=p_decision,approved_by=v_actor,
   approved_at=clock_timestamp(),is_locked=true WHERE id=r.id;
 UPDATE laboratory.test_orders SET status='COMPLETED',completed_at=clock_timestamp() WHERE id=o.id;
 UPDATE sampling.sample_cases SET status='RESULTED' WHERE id=o.sample_case_id;
 PERFORM security.record_facility_action('laboratory.result.approve',o.laboratory_facility_id,
   'laboratory','test_results',r.id,jsonb_build_object('decision',p_decision));
 RETURN r.id;
END;
$$;

CREATE OR REPLACE FUNCTION engine.apply_lab_disposition(
 p_result_id uuid,p_hold_id uuid,p_release_quantity numeric,p_reason text,p_idempotency_key text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE r laboratory.test_results%ROWTYPE; o laboratory.test_orders%ROWTYPE;
        h engine.hold_cases%ROWTYPE; v_actor uuid; v_tx uuid;
BEGIN
 SELECT * INTO r FROM laboratory.test_results WHERE id=p_result_id AND approved_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'APPROVED_LAB_RESULT_REQUIRED'; END IF;
 SELECT * INTO o FROM laboratory.test_orders WHERE id=r.test_order_id;
 IF NOT FOUND OR o.laboratory_facility_id IS NULL THEN RAISE EXCEPTION 'RESULT_LABORATORY_FACILITY_REQUIRED'; END IF;
 v_actor := security.require_facility_permission('laboratory.disposition.apply',o.laboratory_facility_id,
   'laboratory','test_results',r.id);
 SELECT * INTO h FROM engine.hold_cases WHERE id=p_hold_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_FOUND'; END IF;
 IF h.lot_id<>(SELECT sc.lot_id FROM sampling.sample_cases sc WHERE sc.id=o.sample_case_id) THEN
   RAISE EXCEPTION 'LAB_RESULT_HOLD_LOT_MISMATCH'; END IF;
 IF r.outcome='PASS' THEN
   v_tx := engine.release_hold(p_hold_id,p_release_quantity,p_reason,p_idempotency_key);
   PERFORM security.record_facility_action('laboratory.disposition.apply',o.laboratory_facility_id,
     'laboratory','test_results',r.id,jsonb_build_object('hold_id',h.id,'transaction_id',v_tx));
   RETURN v_tx;
 ELSIF r.outcome IN ('FAIL','INCONCLUSIVE') THEN RAISE EXCEPTION 'LAB_OUTCOME_DOES_NOT_AUTHORIZE_RELEASE';
 ELSE RAISE EXCEPTION 'RESULT_NOT_A_DISPOSITION'; END IF;
END;
$$;

-- No inspection mutation function exists in the v2.1/Core Engine source. This
-- migration supplies the mandatory scoped authorization primitive only.
-- A later inspection command must call it in the same transaction as UPDATE.

-- New functions are not executable by PUBLIC. DBA must grant only approved
-- functions to the runtime role after confirming role name and deployment plan.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA security FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA engine FROM PUBLIC;

COMMIT;

-- DBA hardening (replace role names after confirming deployment roles):
-- Create a dedicated NOLOGIN owner (not a superuser) for SECURITY DEFINER functions;
-- transfer these functions to it and grant that owner only required table/sequence rights.
-- Ensure untrusted roles cannot CREATE in any schema in the function search_path.
-- REVOKE ALL ON FUNCTION engine.post_inventory(uuid,uuid,text,numeric,numeric,numeric,text,text,text,uuid,text) FROM sbdma_app;
-- REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON logistics.inventory_accounts, logistics.inventory_ledger, engine.hold_cases, transport.permit_lines, laboratory.test_results, laboratory.test_orders, sampling.sample_cases, inspection.inspections FROM sbdma_app;
-- GRANT USAGE ON SCHEMA engine TO sbdma_app;
-- GRANT INSERT ON audit.security_events TO sbdma_app;
-- GRANT USAGE, SELECT ON SEQUENCE audit.security_events_id_seq TO sbdma_app;
-- REVOKE UPDATE, DELETE, TRUNCATE ON audit.security_events FROM sbdma_app;
-- DBA grants template (replace role after confirming deployment role):
-- GRANT EXECUTE ON FUNCTION engine.receive_stock(uuid,uuid,numeric,uuid,text,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.place_hold(uuid,uuid,numeric,text,text,text,text,uuid,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.release_hold(uuid,numeric,text,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.reserve_stock(uuid,uuid,numeric,uuid,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.unreserve_stock(uuid,numeric,text,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.dispatch_permit_line(uuid,numeric,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.receive_permit_line(uuid,uuid,numeric,uuid,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.open_transfer_manifest(uuid,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.approve_lab_result(uuid,text,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.apply_lab_disposition(uuid,uuid,numeric,text,text) TO sbdma_app;
-- GRANT EXECUTE ON FUNCTION engine.authorize_inspection_action(uuid,text) TO sbdma_app;
-- Do NOT grant the application role EXECUTE on engine.post_inventory.
