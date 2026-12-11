-- =============================================================================
-- SBDMA Phase 8 - Operational Monitoring Metrics
-- File: SBDMA_Phase8_Monitoring_Metrics_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database
-- Read-only view consumed by 06_Testing_Validation/Phase_8/monitoring.ps1.
-- No secret values are stored in this view.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS ops;

CREATE OR REPLACE VIEW ops.monitoring_metrics AS
SELECT
  now()                                                              AS measured_at,
  current_database()                                                 AS database_name,
  pg_database_size(current_database())                               AS database_size_bytes,
  (SELECT count(*) FROM pg_stat_activity
    WHERE datname = current_database() AND state = 'active')         AS active_connections,
  current_setting('max_connections')::int                            AS max_connections,
  (SELECT archived_count FROM pg_stat_archiver)                      AS wal_archived_count,
  (SELECT failed_count FROM pg_stat_archiver)                        AS wal_failed_count,
  (SELECT last_archived_wal FROM pg_stat_archiver)                   AS last_archived_wal,
  (SELECT last_archived_time FROM pg_stat_archiver)                  AS last_archived_time,
  pg_is_in_recovery()                                                AS in_recovery,
  (SELECT count(*) FROM security.authorization_action_history)       AS audit_action_rows,
  (SELECT max(occurred_at) FROM security.authorization_action_history) AS audit_last_occurred_at,
  (SELECT count(*) FROM workflow.approvals WHERE decision = 'PENDING') AS pending_approvals,
  (SELECT status FROM security.matrix_versions WHERE version = 'v1.0') AS matrix_v1_status,
  (SELECT count(*) FROM security.sod_rules
    WHERE is_active AND rule_code LIKE 'SOD-%')                       AS active_sod_rules,
  (SELECT count(*) FROM security.login_attempts
    WHERE outcome = 'FAILURE'
      AND occurred_at > now() - interval '15 minutes')                AS failed_logins_15m,
  (SELECT count(*) FROM security.outbox_events
    WHERE published_at IS NULL)                                       AS unpublished_outbox,
  (SELECT count(*) FROM security.sessions
    WHERE revoked_at IS NULL AND expires_at > now())                  AS active_sessions;

COMMIT;
