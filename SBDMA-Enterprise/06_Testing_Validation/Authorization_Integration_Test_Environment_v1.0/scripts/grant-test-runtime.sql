-- Apply as postgres after all migrations. This is a deliberately narrow
-- TEST-only allow-list. Review before adapting it to a real deployment.
BEGIN;
GRANT USAGE ON SCHEMA engine TO sbdma_app;
GRANT USAGE ON SCHEMA audit TO sbdma_app;

-- Approved command entry points only.
GRANT EXECUTE ON FUNCTION engine.receive_stock(uuid,uuid,numeric,uuid,text,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.place_hold(uuid,uuid,numeric,text,text,text,text,uuid,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.release_hold(uuid,numeric,text,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.reserve_stock(uuid,uuid,numeric,uuid,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.unreserve_stock(uuid,numeric,text,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.dispatch_permit_line(uuid,numeric,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.receive_permit_line(uuid,uuid,numeric,uuid,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.open_transfer_manifest(uuid,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.approve_lab_result(uuid,text,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.apply_lab_disposition(uuid,uuid,numeric,text,text) TO sbdma_app;
GRANT EXECUTE ON FUNCTION engine.authorize_inspection_action(uuid,text) TO sbdma_app;

-- Application may append security-denial events; it may not rewrite history.
GRANT INSERT ON audit.security_events TO sbdma_app;
GRANT USAGE ON SEQUENCE audit.security_events_id_seq TO sbdma_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit.security_events FROM sbdma_app;

-- Explicitly deny the low-level ledger primitive to the runtime role.
REVOKE ALL ON FUNCTION engine.post_inventory(uuid,uuid,text,numeric,numeric,numeric,text,text,text,uuid,text) FROM PUBLIC, sbdma_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON logistics.inventory_accounts, logistics.inventory_ledger FROM sbdma_app;
COMMIT;
