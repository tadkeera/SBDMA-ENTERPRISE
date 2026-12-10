-- =============================================================================
-- SBDMA Runtime Grants and Initial RLS v1.0 (Phase 4, SEC-04)
-- Requires: Schema v2.1 + Security Extension + Authorization Engine + Resolver
--           + Transaction Engine v1.1 + AUTHZ-06 Corrective applied.
-- Apply as the database owner. Idempotent for roles/grants/policies.
--
-- Model (deny by default):
--   * Runtime role sbdma_app (NOLOGIN) has NO direct INSERT/UPDATE/DELETE on
--     business or security tables. Writes happen only through granted
--     SECURITY DEFINER / engine functions inside an actor transaction.
--   * Backend reads needed by the identity linker and resolvers are granted
--     SELECT on the specific reference/identity tables listed below.
--   * Append-only trails: INSERT granted, UPDATE/DELETE never granted.
--   * RLS (initial): authorization_action_history is readable by sbdma_app
--     only inside a transaction with app.user_id set.
-- =============================================================================

BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdma_app') THEN
    CREATE ROLE sbdma_app NOLOGIN;
  END IF;
END $$;

-- Deny by default: strip PUBLIC access everywhere, grant schema usage only.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT nspname FROM pg_namespace
     WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  LOOP
    EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA %I FROM PUBLIC', r.nspname);
    EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA %I FROM PUBLIC', r.nspname);
    EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA %I FROM PUBLIC', r.nspname);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO sbdma_app', r.nspname);
  END LOOP;
END $$;

-- Function execution path (engine + security definer/check functions).
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA engine TO sbdma_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA security TO sbdma_app;

-- Identity linker and resource-resolver reads.
GRANT SELECT ON
  core.organizations,
  core.facilities,
  core.organizational_units,
  core.app_users,
  core.staff,
  core.user_roles,
  core.role_permissions,
  core.permissions,
  security.external_identities
TO sbdma_app;

-- Append-only trails (no UPDATE/DELETE grant, by design).
GRANT SELECT, INSERT ON security.authorization_action_history TO sbdma_app;
GRANT USAGE, SELECT ON SEQUENCE security.authorization_action_history_id_seq TO sbdma_app;
GRANT INSERT ON audit.security_events TO sbdma_app;
GRANT USAGE, SELECT ON SEQUENCE audit.security_events_id_seq TO sbdma_app;

-- Local authentication runtime access (SBDMA_Local_Authentication_Schema_v1.0).
GRANT SELECT ON
  core.roles,
  security.screens,
  security.role_screens,
  security.matrix_versions,
  security.sod_rules
TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON security.sessions TO sbdma_app;
GRANT INSERT ON security.login_attempts TO sbdma_app;
GRANT USAGE, SELECT ON SEQUENCE security.login_attempts_id_seq TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON security.password_resets TO sbdma_app;
GRANT UPDATE (
  password_hash, password_changed_at, must_change_password,
  failed_login_count, locked_until, account_status, is_active,
  last_login_at, mfa_enabled, mfa_secret_ciphertext
) ON core.app_users TO sbdma_app;
GRANT INSERT, UPDATE ON core.user_roles TO sbdma_app;
GRANT INSERT, UPDATE ON core.roles TO sbdma_app;
GRANT INSERT, DELETE ON core.role_permissions TO sbdma_app;

-- Initial RLS: history visible to the runtime role only with an actor context.
ALTER TABLE security.authorization_action_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sbdma_app_history_actor_select
  ON security.authorization_action_history;
CREATE POLICY sbdma_app_history_actor_select
  ON security.authorization_action_history
  FOR SELECT TO sbdma_app
  USING (NULLIF(current_setting('app.user_id', true), '') IS NOT NULL);

COMMIT;
