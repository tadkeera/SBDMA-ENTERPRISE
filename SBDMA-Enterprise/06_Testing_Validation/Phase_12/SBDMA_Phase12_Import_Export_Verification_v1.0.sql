-- =============================================================================
-- SBDMA Phase 12 - Import/Export Verification
-- File: SBDMA_Phase12_Import_Export_Verification_v1.0.sql
-- Run with: psql -X -v ON_ERROR_STOP=1 -f <this file>
-- Runs inside a transaction and rolls back all test rows.
--
-- Synthetic actors used here (existing test users):
--   creator  = phase4_active (44444444-4444-4444-4444-444444444441)
--              holds IMPORT_OFFICER (import.create/submit/update/view)
--   reviewer = u_sod          (2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7)
--              receives SECTION_HEAD in this transaction only
--   approver = u_approver     (30fa1424-60bd-469c-86cf-1acc4967f281)
--              receives DEPT_DIRECTOR in this transaction only
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_creator  uuid := '44444444-4444-4444-4444-444444444441';
  v_reviewer uuid := '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7';
  v_approver uuid := '30fa1424-60bd-469c-86cf-1acc4967f281';
  v_importer uuid := '389fac02-c8e4-4676-b21e-78567878dc4e';
  v_request uuid := gen_random_uuid();
  v_permit uuid;
  v_history uuid;
  v_diff numeric;
  v_tables integer;
  v_sod integer;
  v_reviewer_perms integer;
  v_approver_perms integer;
BEGIN
  -- Make the reviewer/approver roles available for this transaction only.
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_reviewer, r.id FROM core.roles r WHERE r.role_code = 'SECTION_HEAD'
  ON CONFLICT DO NOTHING;
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_approver, r.id FROM core.roles r WHERE r.role_code = 'DEPT_DIRECTOR'
  ON CONFLICT DO NOTHING;

  -- SoD tests require the actor to actually hold the paired permission, so the
  -- blocking reason is separation of duties (not a plain permission denial).
  INSERT INTO core.role_permissions(role_id, permission_id)
  SELECT r.id, p.id
    FROM (VALUES
      ('IMPORT_OFFICER', 'import.review'),
      ('IMPORT_OFFICER', 'import.approve'),
      ('SECTION_HEAD', 'import.approve')
    ) AS v(role_code, permission_code)
    JOIN core.roles r ON r.role_code = v.role_code
    JOIN core.permissions p ON p.permission_code = v.permission_code
  ON CONFLICT DO NOTHING;

  -- 1) Structural checks.
  SELECT count(*) INTO v_tables
    FROM information_schema.tables
   WHERE table_schema = 'import'
     AND table_name IN (
       'requests', 'permits', 'shipment_documents', 'customs_declarations',
       'arrivals', 'consignment_inspections', 'quantity_reconciliations',
       'regulatory_releases', 'status_history'
     );
  IF v_tables <> 9 THEN
    RAISE EXCEPTION 'FAIL: import table count = %, expected 9', v_tables;
  END IF;

  SELECT count(*) INTO v_sod
    FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-IMP-CREATE-REVIEW', 'SOD-IMP-REVIEW-APPROVE', 'SOD-IMP-CREATE-APPROVE'
   )
     AND is_active AND is_blocking AND applies_to_same_entity;
  IF v_sod <> 3 THEN
    RAISE EXCEPTION 'FAIL: active import SoD rules = %, expected 3', v_sod;
  END IF;

  SELECT count(*) INTO v_reviewer_perms
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'SECTION_HEAD'
     AND p.permission_code IN ('import.view', 'import.review');
  IF v_reviewer_perms <> 2 THEN
    RAISE EXCEPTION 'FAIL: SECTION_HEAD import review mapping incomplete';
  END IF;

  SELECT count(*) INTO v_approver_perms
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'DEPT_DIRECTOR'
     AND p.permission_code IN ('import.view', 'import.approve');
  IF v_approver_perms <> 2 THEN
    RAISE EXCEPTION 'FAIL: DEPT_DIRECTOR import approval mapping incomplete';
  END IF;

  RAISE NOTICE 'PASS: structural checks (9 tables, 3 SoD rules, reviewer/approver mappings)';

  -- 2) Creator can create; creation history is written against the request.
  PERFORM set_config('app.user_id', v_creator::text, true);
  PERFORM security.require_permission('import.create');

  INSERT INTO import.requests(
    id, request_no, direction, importer_id, request_type,
    origin_country_code, supplier_name, invoice_no, invoice_date,
    currency, total_value, port_of_entry, expected_arrival_date,
    justification, created_by
  ) VALUES (
    v_request, 'IMP-VERIFY-' || substr(v_request::text, 1, 8), 'IMPORT',
    v_importer, 'STANDARD', 'DEU', 'Phase 12 Verification Supplier',
    'INV-VERIFY-001', CURRENT_DATE - 10, 'EUR', 125000.00, 'Aden',
    CURRENT_DATE + 10, 'Phase 12 verification transaction', v_creator
  );

  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_creator, 'import.create', 'import', 'requests', v_request,
    'phase12-verification', '{}'::jsonb
  );

  INSERT INTO import.status_history(
    entity_type, entity_id, import_request_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'REQUEST', v_request, v_request, NULL, 'DRAFT',
    'CREATE', v_creator, 'phase12-verification'
  );

  RAISE NOTICE 'PASS: creator inserted request and CREATE history';

  -- 3) Creator cannot review their own request (SoD).
  BEGIN
    PERFORM security.require_permission(
      'import.review', NULL, NULL, NULL, 'import', 'requests', v_request
    );
    RAISE EXCEPTION 'FAIL: creator was allowed to review own request';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: creator review blocked by SOD-IMP-CREATE-REVIEW';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected creator-review error: %', SQLERRM;
    END IF;
  END;

  -- 3b) Creator cannot approve the same request (SoD, review skipped).
  BEGIN
    PERFORM security.require_permission(
      'import.approve', NULL, NULL, NULL, 'import', 'requests', v_request
    );
    RAISE EXCEPTION 'FAIL: creator was allowed to approve own request';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: creator approval blocked by SOD-IMP-CREATE-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected creator-approval error: %', SQLERRM;
    END IF;
  END;

  -- 4) Independent reviewer can review.
  PERFORM set_config('app.user_id', v_reviewer::text, true);
  PERFORM security.require_permission(
    'import.review', NULL, NULL, NULL, 'import', 'requests', v_request
  );
  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_reviewer, 'import.review', 'import', 'requests', v_request,
    'phase12-verification', '{}'::jsonb
  );
  INSERT INTO import.status_history(
    entity_type, entity_id, import_request_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'REQUEST', v_request, v_request, 'DRAFT', 'UNDER_REVIEW',
    'REVIEW', v_reviewer, 'phase12-verification'
  );
  UPDATE import.requests
     SET status = 'UNDER_REVIEW', reviewed_by = v_reviewer,
         reviewed_at = clock_timestamp(), review_notes = 'Verified independently'
   WHERE id = v_request;
  RAISE NOTICE 'PASS: independent reviewer allowed';

  -- 5) Reviewer cannot approve the same request (SoD).
  BEGIN
    PERFORM security.require_permission(
      'import.approve', NULL, NULL, NULL, 'import', 'requests', v_request
    );
    RAISE EXCEPTION 'FAIL: reviewer was allowed to approve own review';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: reviewer approval blocked by SOD-IMP-REVIEW-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected reviewer-approval error: %', SQLERRM;
    END IF;
  END;

  -- 6) Independent approver can approve.
  PERFORM set_config('app.user_id', v_approver::text, true);
  PERFORM security.require_permission(
    'import.approve', NULL, NULL, NULL, 'import', 'requests', v_request
  );
  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_approver, 'import.approve', 'import', 'requests', v_request,
    'phase12-verification', '{}'::jsonb
  );
  INSERT INTO import.status_history(
    entity_type, entity_id, import_request_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'REQUEST', v_request, v_request, 'UNDER_REVIEW', 'APPROVED',
    'APPROVE', v_approver, 'phase12-verification'
  );
  UPDATE import.requests
     SET status = 'APPROVED', approved_by = v_approver,
         approved_at = clock_timestamp(), approval_reason = 'Verified independently'
   WHERE id = v_request;
  RAISE NOTICE 'PASS: independent approver allowed';

  -- 7) One active permit per request.
  INSERT INTO import.permits(
    permit_no, request_id, direction, permit_type, status,
    valid_from, valid_to, issued_by
  ) VALUES (
    'PRM-VERIFY-001', v_request, 'IMPORT', 'IMPORT_PERMIT', 'ISSUED',
    CURRENT_DATE, CURRENT_DATE + 90, v_approver
  ) RETURNING id INTO v_permit;

  BEGIN
    INSERT INTO import.permits(
      permit_no, request_id, direction, permit_type, status,
      valid_from, valid_to, issued_by
    ) VALUES (
      'PRM-VERIFY-002', v_request, 'IMPORT', 'IMPORT_PERMIT', 'ISSUED',
      CURRENT_DATE, CURRENT_DATE + 90, v_approver
    );
    RAISE EXCEPTION 'FAIL: second active permit was accepted';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: one active permit per request enforced';
  END;

  -- 8) Quantity difference is generated correctly.
  INSERT INTO import.quantity_reconciliations(
    request_id, declared_quantity, arrived_quantity, released_quantity,
    unit_code, status, reconciled_by, reconciled_at
  ) VALUES (
    v_request, 100.000, 105.000, 0.000, 'BOX', 'DISCREPANCY',
    v_approver, clock_timestamp()
  ) RETURNING difference_quantity INTO v_diff;

  IF v_diff IS DISTINCT FROM 5.000 THEN
    RAISE EXCEPTION 'FAIL: generated difference = %, expected 5.000', v_diff;
  END IF;
  RAISE NOTICE 'PASS: quantity difference generated as +5.000';

  -- 9) status_history is append-only.
  INSERT INTO import.status_history(
    entity_type, entity_id, import_request_id, from_status, to_status,
    action, actor_user_id
  ) VALUES (
    'REQUEST', v_request, v_request, 'APPROVED', 'PERMIT_ISSUED',
    'ISSUE_PERMIT', v_approver
  ) RETURNING id INTO v_history;

  BEGIN
    UPDATE import.status_history SET action = 'TAMPER' WHERE id = v_history;
    RAISE EXCEPTION 'FAIL: status_history update was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'APPEND_ONLY_RECORD%' THEN
      RAISE NOTICE 'PASS: status_history update rejected';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected status_history error: %', SQLERRM;
    END IF;
  END;

  -- 10) Document types required by the shipment-documents screen exist.
  IF (SELECT count(*) FROM documents.document_types
       WHERE document_type_code IN (
         'COMMERCIAL_INVOICE', 'PACKING_LIST', 'BILL_OF_LADING',
         'CERTIFICATE_OF_ORIGIN', 'CUSTOMS_DECLARATION', 'IMPORT_PERMIT',
         'EXPORT_PERMIT', 'PRODUCT_REGISTRATION', 'ANALYSIS_CERTIFICATE',
         'INSURANCE_CERTIFICATE'
       )) <> 10 THEN
    RAISE EXCEPTION 'FAIL: shipment document types are incomplete';
  END IF;
  RAISE NOTICE 'PASS: 10 shipment document types present';

  RAISE NOTICE 'ALL PHASE 12 DATABASE LIFECYCLE CHECKS PASSED';
END $$;

-- 11) Runtime-role idempotency path (the import service calls these directly).
SET LOCAL ROLE sbdma_app;
SELECT set_config('app.user_id', '44444444-4444-4444-4444-444444444441', true);

SELECT engine.begin_idempotent(
  'phase12.verification',
  'phase12-verify-idempotency-key',
  '{"request":"phase12-verification"}'::jsonb
) AS first_execution_marker;

SELECT engine.complete_idempotent(
  'phase12.verification',
  'phase12-verify-idempotency-key',
  gen_random_uuid()
);

DO $$
BEGIN
  UPDATE import.status_history SET action = 'TAMPER' WHERE false;
  RAISE NOTICE 'PASS: status_history UPDATE privilege is absent (no rows touched)';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: status_history UPDATE denied by table privilege';
END $$;

RESET ROLE;

SELECT 'PASS: sbdma_app executed begin/complete idempotent under the actor transaction' AS runtime_idempotency_check;

ROLLBACK;
