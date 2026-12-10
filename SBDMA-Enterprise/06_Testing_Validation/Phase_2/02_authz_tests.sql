-- =============================================================================
-- SBDMA Phase 2 - Authorization acceptance tests (14 criteria)
-- Target: sbdma_test on 127.0.0.1:55432 only.
-- Prerequisite: 00_fixtures.sql and 01_engine_tests.sql.
--
-- The 14 criteria cover facility, organization and unit scope, laboratory
-- scope, segregation of duties, maker-checker, inactive/revoked identities and
-- missing permissions. AUTHZ-06 tests the documented unit semantics:
-- an assignment on a unit must cover that unit and its descendant units.
-- If it fails, the defect is recorded rather than hidden.
-- =============================================================================
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM phase2.results WHERE test_id='INV-001') THEN
    RAISE EXCEPTION 'RUN 01_engine_tests.sql FIRST';
  END IF;
  IF EXISTS (SELECT 1 FROM phase2.results WHERE test_id LIKE 'AUTHZ-%') THEN
    RAISE EXCEPTION 'AUTHORIZATION RESULTS ALREADY PRESENT';
  END IF;
END $$;

-- A location intentionally not mapped to an active facility, used to prove
-- that client-supplied scope is never trusted and resolution is DB-derived.
INSERT INTO logistics.locations(facility_id,location_code,name_ar,location_type)
VALUES (NULL,'LOC-NOFAC','موقع اختبار بلا منشأة','OTHER')
ON CONFLICT (location_code) DO NOTHING;

-- AUTHZ-01: facility-scoped role is allowed inside its facility.
DO $$
DECLARE v_actor uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_scope_holder');
    v_actor := security.require_location_permission('inventory.hold',phase2.id('loc_a'));
    PERFORM phase2.assert(v_actor=phase2.id('u_scope_holder'),'actor returned by scoped check');
    PERFORM phase2.record_pass('AUTHZ-01','Facility-scoped role allowed at its own facility');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-01',SQLERRM);
  END;
END $$;

-- AUTHZ-02: the same role is denied at another facility.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_scope_holder');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,%L)','inventory.hold',phase2.id('loc_b')),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-02','Facility-scoped role denied at another facility');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-02',SQLERRM);
  END;
END $$;

-- AUTHZ-03: a location without an active facility mapping is rejected.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_scope_holder');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,(SELECT id FROM logistics.locations WHERE location_code=%L))',
        'inventory.hold','LOC-NOFAC'),
      'RESOURCE_LOCATION_NOT_MAPPED_TO_ACTIVE_FACILITY');
    PERFORM phase2.record_pass('AUTHZ-03','Location without an active facility mapping rejected');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-03',SQLERRM);
  END;
END $$;

-- AUTHZ-04: organization-scoped role is allowed inside its organization.
DO $$
DECLARE v_actor uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_org');
    v_actor := security.require_location_permission('inventory.hold',phase2.id('loc_a'));
    PERFORM phase2.assert(v_actor=phase2.id('u_org'),'actor returned by organization-scoped check');
    PERFORM phase2.record_pass('AUTHZ-04','Organization-scoped role allowed inside its organization');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-04',SQLERRM);
  END;
END $$;

-- AUTHZ-05: organization scope does not cross into another organization.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_org');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,%L)','inventory.hold',phase2.id('loc_org2')),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-05','Organization-scoped role denied outside its organization');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-05',SQLERRM);
  END;
END $$;

-- AUTHZ-06: documented semantics require a parent-unit assignment to cover a
-- resource in a descendant unit. The current implementation walks descendants
-- of the resource unit instead of ancestors of it, so this test exposes the
-- defect instead of hiding it.
DO $$
DECLARE v_actor uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_unit_a');
    v_actor := engine.authorize_inspection_action(phase2.id('inspection_a'),'inspection.close');
    PERFORM phase2.assert(v_actor=phase2.id('u_unit_a'),'actor returned by unit-scoped inspection check');
    PERFORM phase2.record_pass('AUTHZ-06','Unit assignment covers a descendant unit (documented semantics)');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-06','EXPECTED ALLOW per documented descendant scope; actual: '||SQLERRM);
  END;
END $$;

-- AUTHZ-07: unit scope does not cover a sibling unit.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_unit_a');
    PERFORM phase2.expect_error(
      format('SELECT engine.authorize_inspection_action(%L,%L)',
        phase2.id('inspection_b'),'inspection.close'),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-07','Unit-scoped role denied for a sibling unit inspection');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-07',SQLERRM);
  END;
END $$;

-- AUTHZ-08: laboratory role is allowed at its assigned laboratory.
DO $$
DECLARE v_actor uuid;
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_a');
    v_actor := security.require_facility_permission(
      'laboratory.result.approve',phase2.id('lab_a'));
    PERFORM phase2.assert(v_actor=phase2.id('u_lab_a'),'actor returned by laboratory scope check');
    PERFORM phase2.record_pass('AUTHZ-08','Laboratory role allowed at its assigned laboratory');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-08',SQLERRM);
  END;
END $$;

-- AUTHZ-09: laboratory role is denied at another laboratory.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_a');
    PERFORM phase2.expect_error(
      format('SELECT security.require_facility_permission(%L,%L)',
        'laboratory.result.approve',phase2.id('lab_b')),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-09','Laboratory role denied at another laboratory');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-09',SQLERRM);
  END;
END $$;

-- AUTHZ-10: the analyst cannot approve their own result.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_self');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_self'),'PASS',NULL,'authz010-self-approve'),
      'SEGREGATION_OF_DUTIES_VIOLATION');
    PERFORM phase2.assert((
      SELECT approved_at IS NULL FROM laboratory.test_results WHERE id=phase2.id('result_self')
    ),'self-authored result must stay unapproved');
    PERFORM phase2.record_pass('AUTHZ-10','Analyst cannot approve own result');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-10',SQLERRM);
  END;
END $$;

-- AUTHZ-11: analyst and reviewer must be different people.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_lab_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.approve_lab_result(%L,%L,%L,%L)',
        phase2.id('result_same_person'),'PASS',NULL,'authz011-same-person'),
      'SEGREGATION_OF_DUTIES_VIOLATION');
    PERFORM phase2.assert((
      SELECT approved_at IS NULL FROM laboratory.test_results WHERE id=phase2.id('result_same_person')
    ),'result with analyst=reviewer must stay unapproved');
    PERFORM phase2.record_pass('AUTHZ-11','Analyst and reviewer must be different people');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-11',SQLERRM);
  END;
END $$;

-- AUTHZ-12: the requester cannot decide their own approval (maker-checker).
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_approver');
    PERFORM phase2.expect_error(
      format('SELECT engine.decide_approval(%L,%L,%L,%L,%L)',
        phase2.id('approval_maker'),'APPROVED','AUTHZ-012 maker-checker',
        'workflow.approvals.decide','authz012-maker-checker'),
      'SEGREGATION_OF_DUTIES_VIOLATION');
    PERFORM phase2.assert((
      SELECT decision='PENDING' FROM workflow.approvals WHERE id=phase2.id('approval_maker')
    ),'approval must stay PENDING');
    PERFORM phase2.record_pass('AUTHZ-12','Requester cannot decide own approval (maker-checker)');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-12',SQLERRM);
  END;
END $$;

-- AUTHZ-13: inactive users and revoked role assignments are denied.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_inactive');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,%L)','inventory.hold',phase2.id('loc_a')),
      'ACTOR_INACTIVE_OR_NOT_LINKED_TO_ACTIVE_STAFF');

    PERFORM phase2.actor('u_revoked');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,%L)','inventory.hold',phase2.id('loc_a')),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-13','Inactive user and revoked role assignment denied');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-13',SQLERRM);
  END;
END $$;

-- AUTHZ-14: a user without the permission is denied.
DO $$
BEGIN
  BEGIN
    PERFORM phase2.actor('u_no_perm');
    PERFORM phase2.expect_error(
      format('SELECT security.require_location_permission(%L,%L)','inventory.hold',phase2.id('loc_a')),
      'PERMISSION_OR_SCOPE_DENIED');
    PERFORM phase2.record_pass('AUTHZ-14','User without the required permission denied');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase2.record_fail('AUTHZ-14',SQLERRM);
  END;
END $$;

\echo ''
\echo '=== AUTHORIZATION ACCEPTANCE RESULTS ==='
SELECT test_id,status,details FROM phase2.results
WHERE test_id LIKE 'AUTHZ-%' ORDER BY test_id;
SELECT count(*) FILTER (WHERE status='PASS') AS passed,
       count(*) FILTER (WHERE status='FAIL') AS failed,
       count(*) AS total
FROM phase2.results WHERE test_id LIKE 'AUTHZ-%';
