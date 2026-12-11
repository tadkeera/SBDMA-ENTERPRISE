-- SBDMA Phase 8 — Audit append-only enforcement and external export views
-- Target: PostgreSQL 17, test database sbdma_test (127.0.0.1:55432)
-- Safe to re-run: triggers are dropped/recreated, views use OR REPLACE.
--
-- G-14 / SEC-05: audit records may be inserted and read but never updated,
-- deleted, or truncated — enforced in the database, not only in application code.

BEGIN;

CREATE OR REPLACE FUNCTION audit.deny_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'AUDIT_APPEND_ONLY: % is forbidden on %.%',
    TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

COMMENT ON FUNCTION audit.deny_mutation() IS
  'Phase 8 G-14: rejects UPDATE/DELETE/TRUNCATE against append-only audit tables.';

-- audit.events
DROP TRIGGER IF EXISTS trg_audit_events_append_only ON audit.events;
CREATE TRIGGER trg_audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit.events
  FOR EACH ROW EXECUTE FUNCTION audit.deny_mutation();

DROP TRIGGER IF EXISTS trg_audit_events_no_truncate ON audit.events;
CREATE TRIGGER trg_audit_events_no_truncate
  BEFORE TRUNCATE ON audit.events
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

-- audit.security_events
DROP TRIGGER IF EXISTS trg_audit_security_events_append_only ON audit.security_events;
CREATE TRIGGER trg_audit_security_events_append_only
  BEFORE UPDATE OR DELETE ON audit.security_events
  FOR EACH ROW EXECUTE FUNCTION audit.deny_mutation();

DROP TRIGGER IF EXISTS trg_audit_security_events_no_truncate ON audit.security_events;
CREATE TRIGGER trg_audit_security_events_no_truncate
  BEFORE TRUNCATE ON audit.security_events
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

-- Runtime role may append and read exports, never mutate.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdma_app') THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON audit.events FROM sbdma_app';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON audit.security_events FROM sbdma_app';
    EXECUTE 'GRANT INSERT, SELECT ON audit.events TO sbdma_app';
    EXECUTE 'GRANT INSERT, SELECT ON audit.security_events TO sbdma_app';
  END IF;
END;
$$;

-- External export surfaces (read-only, stable column order for CSV/JSON tooling).
CREATE OR REPLACE VIEW audit.export_events_v1
WITH (security_barrier = true) AS
SELECT
  id,
  occurred_at,
  actor_user_id,
  action,
  entity_schema,
  entity_table,
  entity_id,
  request_id,
  ip_address,
  before_data,
  after_data,
  metadata
FROM audit.events;

CREATE OR REPLACE VIEW audit.export_security_events_v1
WITH (security_barrier = true) AS
SELECT
  id,
  occurred_at,
  event_type,
  outcome,
  actor_user_id,
  target_user_id,
  external_identity_id,
  request_id,
  correlation_id,
  ip_address,
  user_agent,
  permission_code,
  entity_schema,
  entity_table,
  entity_id,
  reason_code,
  details
FROM audit.security_events;

COMMENT ON VIEW audit.export_events_v1 IS
  'Phase 8 G-14: read-only export surface for audit.events.';
COMMENT ON VIEW audit.export_security_events_v1 IS
  'Phase 8 G-14: read-only export surface for audit.security_events.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdma_app') THEN
    EXECUTE 'GRANT SELECT ON audit.export_events_v1 TO sbdma_app';
    EXECUTE 'GRANT SELECT ON audit.export_security_events_v1 TO sbdma_app';
  END IF;
END;
$$;

COMMIT;
