-- =============================================================================
-- SBDMA Phase 5b API Support v1.0 (completion of remaining Phase 5 slices)
-- Requires: Phase 5 API Support v1.0 applied.
-- Adds permission codes for master-data writing, workflow inbox reads and
-- regulatory endpoints, grants them to the DRAFT matrix roles that own those
-- surfaces, and grants the runtime write paths the new services use inside
-- actor transactions (reads were granted in Phase 5 support).
-- =============================================================================

BEGIN;

INSERT INTO core.permissions(permission_code, description) VALUES
  ('masterdata.create', 'Phase 5b API: create manufacturers and importers'),
  ('masterdata.update', 'Phase 5b API: update master data'),
  ('workflow.tasks.view', 'Phase 5b API: list own workflow tasks'),
  ('workflow.approvals.view', 'Phase 5b API: list own workflow approvals'),
  ('regulatory.view', 'Phase 5b API: read regulatory decisions and restrictions'),
  ('regulatory.create', 'Phase 5b API: create regulatory decisions and restrictions')
ON CONFLICT (permission_code) DO NOTHING;

-- System administrator technical surface.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code IN
    ('masterdata.create', 'masterdata.update', 'workflow.tasks.view',
     'workflow.approvals.view', 'regulatory.view', 'regulatory.create')
 WHERE r.role_code = 'SYS_ADMIN'
ON CONFLICT DO NOTHING;

-- Board visibility over the regulatory catalogue (DRAFT baseline).
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  JOIN core.permissions p ON p.permission_code = 'regulatory.view'
 WHERE r.role_code = 'BOARD_EXEC'
ON CONFLICT DO NOTHING;

-- Every matrix role may list its own tasks/approvals inbox.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM core.roles r
  CROSS JOIN core.permissions p
 WHERE p.permission_code IN ('workflow.tasks.view', 'workflow.approvals.view')
ON CONFLICT DO NOTHING;

-- Runtime write paths used inside Phase 5b command transactions.
GRANT INSERT, UPDATE ON regulatory.decisions TO sbdma_app;
GRANT INSERT, UPDATE ON regulatory.restrictions TO sbdma_app;
GRANT INSERT ON mdm.manufacturers TO sbdma_app;
GRANT INSERT ON mdm.importers TO sbdma_app;
GRANT INSERT ON mdm.products TO sbdma_app;
GRANT INSERT, UPDATE ON mdm.product_registrations TO sbdma_app;
GRANT INSERT ON logistics.shipments TO sbdma_app;
GRANT INSERT ON logistics.shipment_lines TO sbdma_app;
GRANT INSERT ON laboratory.test_results TO sbdma_app;
GRANT UPDATE (reviewed_by) ON laboratory.test_results TO sbdma_app;
GRANT INSERT ON inspection.inspection_team TO sbdma_app;
GRANT UPDATE ON inspection.inspections TO sbdma_app;

COMMIT;
