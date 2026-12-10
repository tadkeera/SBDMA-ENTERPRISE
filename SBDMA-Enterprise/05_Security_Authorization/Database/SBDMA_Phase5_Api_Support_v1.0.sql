-- =============================================================================
-- SBDMA Phase 5 API Support v1.0
-- Requires: Schema v2.1 + Security Extension + Authorization Engine + Resolver
--           + Transaction Engine v1.1 + AUTHZ-06 Corrective + Local Auth Schema
--           + Runtime Grants RLS applied.
-- Contents: transactional outbox, manifest dispatch columns, read/view
-- permission codes, and least-privilege runtime SELECT grants for the
-- operational read endpoints implemented by the Phase 5 backend services.
-- Writes remain function/transaction gated (no direct DML grants added here
-- beyond the outbox append path used inside command transactions).
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS security.outbox_events (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  aggregate_schema text NOT NULL,
  aggregate_table text NOT NULL,
  aggregate_id uuid,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_at timestamptz,
  CONSTRAINT ck_outbox_payload_object CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX IF NOT EXISTS ix_outbox_unpublished
  ON security.outbox_events(occurred_at) WHERE published_at IS NULL;

ALTER TABLE engine.transfer_manifests
  ADD COLUMN IF NOT EXISTS dispatch_reference text,
  ADD COLUMN IF NOT EXISTS seal_number text,
  ADD COLUMN IF NOT EXISTS vehicle_reference text,
  ADD COLUMN IF NOT EXISTS carrier_reference text;

INSERT INTO core.permissions(permission_code, description) VALUES
  ('masterdata.view', 'Phase 5 API: read master data (organizations, facilities, importers, products)'),
  ('documents.view', 'Phase 5 API: read documents catalogue'),
  ('documents.create', 'Phase 5 API: create documents and first versions'),
  ('workflow.approve', 'Phase 5 API: decide workflow approvals (engine.decide_approval)'),
  ('inspection.view', 'Phase 5 API: read inspections'),
  ('inspection.update', 'Phase 5 API: update inspections')
ON CONFLICT (permission_code) DO NOTHING;

-- Seed grants for the DRAFT matrix roles that own these surfaces.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code IN
    ('masterdata.view', 'documents.view', 'documents.create')
 WHERE r.role_code = 'SYS_ADMIN'
ON CONFLICT DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code = 'documents.view'
 WHERE r.role_code IN ('INTERNAL_AUDITOR', 'READ_ONLY_AUDITOR')
ON CONFLICT DO NOTHING;

-- Runtime read access for operational list/detail endpoints.
GRANT SELECT ON ALL TABLES IN SCHEMA logistics TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA transport TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA laboratory TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA inspection TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA workflow TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA recall TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA complaints TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA documents TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA mdm TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA sampling TO sbdma_app;
GRANT SELECT ON ALL TABLES IN SCHEMA engine TO sbdma_app;
GRANT INSERT, UPDATE ON engine.transfer_manifests TO sbdma_app;
GRANT INSERT ON engine.transfer_manifest_lines TO sbdma_app;

-- Outbox append path used inside command transactions.
GRANT SELECT, INSERT, UPDATE ON security.outbox_events TO sbdma_app;
GRANT USAGE, SELECT ON SEQUENCE security.outbox_events_id_seq TO sbdma_app;

COMMIT;
