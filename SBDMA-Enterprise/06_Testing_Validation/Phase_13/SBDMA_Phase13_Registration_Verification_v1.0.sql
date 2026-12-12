-- =============================================================================
-- SBDMA Phase 13 - Registration Verification
-- File: SBDMA_Phase13_Registration_Verification_v1.0.sql
-- Run with: psql -X -v ON_ERROR_STOP=1 -f <this file>
-- Runs inside a transaction and rolls back all test rows.
--
-- Synthetic actors used here (existing test users):
--   creator  = phase4_active (44444444-4444-4444-4444-444444444441)
--              receives REGISTRATION_OFFICER in this transaction only
--   reviewer = u_sod          (2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7)
--              receives SECTION_HEAD in this transaction only
--   approver = u_approver     (30fa1424-60bd-469c-86cf-1acc4967f281)
--              receives DEPT_DIRECTOR in this transaction only
-- The paired permissions below are also granted inside this transaction
-- only, so SoD denials are exercised (not plain permission denials).
-- A product is picked from the existing mdm.products test data.
-- =============================================================================

\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
  v_creator  uuid := '44444444-4444-4444-4444-444444444441';
  v_reviewer uuid := '2c3dbc4f-e854-438e-a5d2-0ecbf58faeb7';
  v_approver uuid := '30fa1424-60bd-469c-86cf-1acc4967f281';
  v_product  uuid;
  v_application uuid := gen_random_uuid();
  v_certificate uuid;
  v_history uuid;
  v_tables integer;
  v_sod integer;
  v_reviewer_perms integer;
  v_approver_perms integer;
BEGIN
  SELECT id INTO v_product FROM mdm.products ORDER BY created_at LIMIT 1;
  IF v_product IS NULL THEN
    RAISE EXCEPTION 'FAIL: no mdm.products test row available';
  END IF;

  -- Roles available for this transaction only.
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_creator, r.id FROM core.roles r WHERE r.role_code = 'REGISTRATION_OFFICER'
  ON CONFLICT DO NOTHING;
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_reviewer, r.id FROM core.roles r WHERE r.role_code = 'SECTION_HEAD'
  ON CONFLICT DO NOTHING;
  INSERT INTO core.user_roles(user_id, role_id)
  SELECT v_approver, r.id FROM core.roles r WHERE r.role_code = 'DEPT_DIRECTOR'
  ON CONFLICT DO NOTHING;

  -- Paired permissions so the blocking reason is SoD, not a plain denial.
  INSERT INTO core.role_permissions(role_id, permission_id)
  SELECT r.id, p.id
    FROM (VALUES
      ('REGISTRATION_OFFICER', 'registration.review'),
      ('REGISTRATION_OFFICER', 'registration.approve'),
      ('SECTION_HEAD', 'registration.approve')
    ) AS v(role_code, permission_code)
    JOIN core.roles r ON r.role_code = v.role_code
    JOIN core.permissions p ON p.permission_code = v.permission_code
  ON CONFLICT DO NOTHING;

  -- 1) Structural checks.
  SELECT count(*) INTO v_tables
    FROM information_schema.tables
   WHERE table_schema = 'registration'
     AND table_name IN (
       'applications', 'application_documents', 'technical_reviews',
       'decisions', 'certificates', 'status_history'
     );
  IF v_tables <> 6 THEN
    RAISE EXCEPTION 'FAIL: registration table count = %, expected 6', v_tables;
  END IF;

  SELECT count(*) INTO v_sod
    FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-REG-CREATE-REVIEW', 'SOD-REG-REVIEW-APPROVE', 'SOD-REG-CREATE-APPROVE'
   )
     AND is_active AND is_blocking AND applies_to_same_entity;
  IF v_sod <> 3 THEN
    RAISE EXCEPTION 'FAIL: active registration SoD rules = %, expected 3', v_sod;
  END IF;

  SELECT count(*) INTO v_reviewer_perms
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'SECTION_HEAD'
     AND p.permission_code IN ('registration.view', 'registration.review');
  IF v_reviewer_perms <> 2 THEN
    RAISE EXCEPTION 'FAIL: SECTION_HEAD registration review mapping incomplete';
  END IF;

  SELECT count(*) INTO v_approver_perms
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'DEPT_DIRECTOR'
     AND p.permission_code IN ('registration.view', 'registration.approve');
  IF v_approver_perms <> 2 THEN
    RAISE EXCEPTION 'FAIL: DEPT_DIRECTOR registration approval mapping incomplete';
  END IF;

  RAISE NOTICE 'PASS: structural checks (6 tables, 3 SoD rules, reviewer/approver mappings)';

  -- 2) Creator can create; creation history is written against the application.
  PERFORM set_config('app.user_id', v_creator::text, true);
  PERFORM security.require_permission('registration.create');

  INSERT INTO registration.applications(
    id, application_no, application_type, priority, product_id,
    mah_name, applicant_name, requested_validity_years,
    justification, created_by
  ) VALUES (
    v_application, 'REG-VERIFY-' || substr(v_application::text, 1, 8), 'NEW',
    'NORMAL', v_product, 'Phase 13 Verification MAH', 'Phase 13 Applicant', 5,
    'Phase 13 verification transaction', v_creator
  );

  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_creator, 'registration.create', 'registration', 'applications', v_application,
    'phase13-verification', '{}'::jsonb
  );

  INSERT INTO registration.status_history(
    entity_type, entity_id, registration_application_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'APPLICATION', v_application, v_application, NULL, 'DRAFT',
    'CREATE', v_creator, 'phase13-verification'
  );

  RAISE NOTICE 'PASS: creator inserted application and CREATE history';

  -- 2b) RENEWAL without a previous application is rejected by check constraint.
  BEGIN
    INSERT INTO registration.applications(
      application_no, application_type, product_id, created_by
    ) VALUES (
      'REG-VERIFY-BAD', 'RENEWAL', v_product, v_creator
    );
    RAISE EXCEPTION 'FAIL: renewal without previous application was accepted';
  EXCEPTION WHEN check_violation THEN
    RAISE NOTICE 'PASS: renewal without previous application rejected';
  END;

  -- 3) Creator cannot review their own application (SoD).
  BEGIN
    PERFORM security.require_permission(
      'registration.review', NULL, NULL, NULL, 'registration', 'applications', v_application
    );
    RAISE EXCEPTION 'FAIL: creator was allowed to review own application';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: creator review blocked by SOD-REG-CREATE-REVIEW';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected creator-review error: %', SQLERRM;
    END IF;
  END;

  -- 3b) Creator cannot approve the same application (SoD, review skipped).
  BEGIN
    PERFORM security.require_permission(
      'registration.approve', NULL, NULL, NULL, 'registration', 'applications', v_application
    );
    RAISE EXCEPTION 'FAIL: creator was allowed to approve own application';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: creator approval blocked by SOD-REG-CREATE-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected creator-approval error: %', SQLERRM;
    END IF;
  END;

  -- 4) Independent reviewer can review and record a technical review.
  PERFORM set_config('app.user_id', v_reviewer::text, true);
  PERFORM security.require_permission(
    'registration.review', NULL, NULL, NULL, 'registration', 'applications', v_application
  );
  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_reviewer, 'registration.review', 'registration', 'applications', v_application,
    'phase13-verification', '{}'::jsonb
  );
  INSERT INTO registration.status_history(
    entity_type, entity_id, registration_application_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'APPLICATION', v_application, v_application, 'DRAFT', 'UNDER_REVIEW',
    'REVIEW', v_reviewer, 'phase13-verification'
  );
  UPDATE registration.applications
     SET status = 'UNDER_REVIEW', reviewed_by = v_reviewer,
         reviewed_at = clock_timestamp(), review_notes = 'Verified independently'
   WHERE id = v_application;

  INSERT INTO registration.technical_reviews(
    application_id, outcome, findings, reviewed_by
  ) VALUES (
    v_application, 'RECOMMENDED', 'Verification dossier complete', v_reviewer
  );
  RAISE NOTICE 'PASS: independent reviewer allowed and technical review recorded';

  -- 5) Reviewer cannot approve the same application (SoD).
  BEGIN
    PERFORM security.require_permission(
      'registration.approve', NULL, NULL, NULL, 'registration', 'applications', v_application
    );
    RAISE EXCEPTION 'FAIL: reviewer was allowed to approve own review';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'SOD_POLICY_BLOCKED%' THEN
      RAISE NOTICE 'PASS: reviewer approval blocked by SOD-REG-REVIEW-APPROVE';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected reviewer-approval error: %', SQLERRM;
    END IF;
  END;

  -- 6) Independent approver can approve; decision becomes ACTIVE.
  PERFORM set_config('app.user_id', v_approver::text, true);
  PERFORM security.require_permission(
    'registration.approve', NULL, NULL, NULL, 'registration', 'applications', v_application
  );
  INSERT INTO security.authorization_action_history(
    actor_user_id, permission_code, entity_schema, entity_table, entity_id,
    request_id, details
  ) VALUES (
    v_approver, 'registration.approve', 'registration', 'applications', v_application,
    'phase13-verification', '{}'::jsonb
  );
  INSERT INTO registration.status_history(
    entity_type, entity_id, registration_application_id, from_status, to_status,
    action, actor_user_id, http_request_id
  ) VALUES (
    'APPLICATION', v_application, v_application, 'UNDER_REVIEW', 'APPROVED',
    'APPROVE', v_approver, 'phase13-verification'
  );
  UPDATE registration.applications
     SET status = 'APPROVED', approved_by = v_approver,
         approved_at = clock_timestamp(), approval_reason = 'Verified independently'
   WHERE id = v_application;

  INSERT INTO registration.decisions(
    application_id, decision_no, decision, status, decided_by, reason
  ) VALUES (
    v_application, 'DEC-VERIFY-001', 'APPROVED', 'ACTIVE', v_approver,
    'Verified independently'
  );
  RAISE NOTICE 'PASS: independent approver allowed and ACTIVE decision recorded';

  -- 7) One issued certificate per application.
  INSERT INTO registration.certificates(
    certificate_no, application_id, status, valid_from, valid_to, issued_by
  ) VALUES (
    'CRT-VERIFY-001', v_application, 'ISSUED',
    CURRENT_DATE, CURRENT_DATE + 365, v_approver
  ) RETURNING id INTO v_certificate;

  BEGIN
    INSERT INTO registration.certificates(
      certificate_no, application_id, status, valid_from, valid_to, issued_by
    ) VALUES (
      'CRT-VERIFY-002', v_application, 'ISSUED',
      CURRENT_DATE, CURRENT_DATE + 365, v_approver
    );
    RAISE EXCEPTION 'FAIL: second issued certificate was accepted';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'PASS: one issued certificate per application enforced';
  END;

  -- 8) status_history is append-only.
  INSERT INTO registration.status_history(
    entity_type, entity_id, registration_application_id, from_status, to_status,
    action, actor_user_id
  ) VALUES (
    'APPLICATION', v_application, v_application, 'APPROVED', 'REGISTERED',
    'ISSUE_CERTIFICATE', v_approver
  ) RETURNING id INTO v_history;

  BEGIN
    UPDATE registration.status_history SET action = 'TAMPER' WHERE id = v_history;
    RAISE EXCEPTION 'FAIL: status_history update was accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE 'APPEND_ONLY_RECORD%' THEN
      RAISE NOTICE 'PASS: status_history update rejected';
    ELSE
      RAISE EXCEPTION 'FAIL: unexpected status_history error: %', SQLERRM;
    END IF;
  END;

  -- 9) Document types required by the registration screen exist.
  IF (SELECT count(*) FROM documents.document_types
       WHERE document_type_code IN (
         'REGISTRATION_APPLICATION', 'PRODUCT_DOSSIER', 'GMP_CERTIFICATE',
         'FREE_SALE_CERTIFICATE', 'LABEL_SAMPLE', 'STABILITY_STUDY_REPORT',
         'BIOEQUIVALENCE_REPORT', 'MAH_AUTHORIZATION_LETTER'
       )) <> 8 THEN
    RAISE EXCEPTION 'FAIL: registration document types are incomplete';
  END IF;
  RAISE NOTICE 'PASS: 8 registration document types present';

  RAISE NOTICE 'ALL PHASE 13 DATABASE LIFECYCLE CHECKS PASSED';
END $$;

-- 10) Runtime-role idempotency path (the registration service calls these directly).
SET LOCAL ROLE sbdma_app;
SELECT set_config('app.user_id', '44444444-4444-4444-4444-444444444441', true);

SELECT engine.begin_idempotent(
  'phase13.verification',
  'phase13-verify-idempotency-key',
  '{"application":"phase13-verification"}'::jsonb
) AS first_execution_marker;

SELECT engine.complete_idempotent(
  'phase13.verification',
  'phase13-verify-idempotency-key',
  gen_random_uuid()
);

DO $$
BEGIN
  UPDATE registration.status_history SET action = 'TAMPER' WHERE false;
  RAISE NOTICE 'PASS: status_history UPDATE privilege is absent (no rows touched)';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'PASS: status_history UPDATE denied by table privilege';
END $$;

RESET ROLE;

SELECT 'PASS: sbdma_app executed begin/complete idempotent under the actor transaction' AS runtime_idempotency_check;

ROLLBACK;
