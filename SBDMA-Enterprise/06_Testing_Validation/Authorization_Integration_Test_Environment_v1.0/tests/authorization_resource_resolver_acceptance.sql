-- Run with psql against a dedicated TEST database after all migrations.
-- Supply fixture IDs with -v:
-- hold_actor_id, outside_location_id, authorized_location_id,
-- lab_actor_id, outside_lab_result_id, self_approver_id, self_authored_result_id,
-- out_of_scope_actor_id, out_of_scope_inspection_id.
-- Fixtures must include the corresponding role/permission/scope assignments.
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE authz_test_inputs(k text PRIMARY KEY, v text NOT NULL);
INSERT INTO authz_test_inputs VALUES
 ('hold_actor_id', :'hold_actor_id'),
 ('outside_location_id', :'outside_location_id'),
 ('authorized_location_id', :'authorized_location_id'),
 ('lab_actor_id', :'lab_actor_id'),
 ('outside_lab_result_id', :'outside_lab_result_id'),
 ('self_approver_id', :'self_approver_id'),
 ('self_authored_result_id', :'self_authored_result_id'),
 ('out_of_scope_actor_id', :'out_of_scope_actor_id'),
 ('out_of_scope_inspection_id', :'out_of_scope_inspection_id');

DO $$
DECLARE a uuid; loc uuid; denied boolean := false;
BEGIN
 SELECT v::uuid INTO a FROM authz_test_inputs WHERE k='hold_actor_id';
 SELECT v::uuid INTO loc FROM authz_test_inputs WHERE k='authorized_location_id';
 PERFORM set_config('app.user_id',a::text,true);
 PERFORM security.require_location_permission('inventory.hold',loc);
 RAISE NOTICE 'PASS: authorized facility hold permission';
EXCEPTION WHEN OTHERS THEN
 IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED:%' THEN
   RAISE EXCEPTION 'Fixture error: authorized_location_id was not authorized';
 END IF;
 RAISE;
END $$;

DO $$
DECLARE a uuid; loc uuid; denied boolean := false;
BEGIN
 SELECT v::uuid INTO a FROM authz_test_inputs WHERE k='hold_actor_id';
 SELECT v::uuid INTO loc FROM authz_test_inputs WHERE k='outside_location_id';
 PERFORM set_config('app.user_id',a::text,true);
 BEGIN
   PERFORM security.require_location_permission('inventory.hold',loc);
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED:%' THEN denied := true; ELSE RAISE; END IF;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: hold outside assigned facility was allowed'; END IF;
 RAISE NOTICE 'PASS: hold outside assigned facility denied';
END $$;

DO $$
DECLARE a uuid; r uuid; denied boolean := false;
BEGIN
 SELECT v::uuid INTO a FROM authz_test_inputs WHERE k='lab_actor_id';
 SELECT v::uuid INTO r FROM authz_test_inputs WHERE k='outside_lab_result_id';
 PERFORM set_config('app.user_id',a::text,true);
 BEGIN
   PERFORM engine.approve_lab_result(r,'PASS','acceptance test - out of scope');
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED:%' THEN denied := true; ELSE RAISE; END IF;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: result in an unauthorized laboratory was approved'; END IF;
 RAISE NOTICE 'PASS: result outside assigned laboratory denied';
END $$;

DO $$
DECLARE a uuid; r uuid; denied boolean := false;
BEGIN
 SELECT v::uuid INTO a FROM authz_test_inputs WHERE k='self_approver_id';
 SELECT v::uuid INTO r FROM authz_test_inputs WHERE k='self_authored_result_id';
 PERFORM set_config('app.user_id',a::text,true);
 BEGIN
   PERFORM engine.approve_lab_result(r,'PASS','acceptance test');
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM = 'SEGREGATION_OF_DUTIES_VIOLATION' THEN denied := true; ELSE RAISE; END IF;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: analyst/reviewer self-approval was allowed'; END IF;
 RAISE NOTICE 'PASS: self-approval denied';
END $$;

DO $$
DECLARE a uuid; i uuid; denied boolean := false;
BEGIN
 SELECT v::uuid INTO a FROM authz_test_inputs WHERE k='out_of_scope_actor_id';
 SELECT v::uuid INTO i FROM authz_test_inputs WHERE k='out_of_scope_inspection_id';
 PERFORM set_config('app.user_id',a::text,true);
 BEGIN
   PERFORM engine.authorize_inspection_action(i,'inspection.close');
 EXCEPTION WHEN OTHERS THEN
   IF SQLERRM LIKE 'PERMISSION_OR_SCOPE_DENIED:%' THEN denied := true; ELSE RAISE; END IF;
 END;
 IF NOT denied THEN RAISE EXCEPTION 'FAIL: out-of-scope branch/unit inspection was allowed'; END IF;
 RAISE NOTICE 'PASS: out-of-scope branch/unit inspection denied';
END $$;

ROLLBACK;
