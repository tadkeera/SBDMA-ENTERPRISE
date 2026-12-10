-- Phase 4 SEC-04 negative tests: runtime role sbdma_app (no direct DML),
-- function-path access allowed, RLS on authorization history (I-12 included).
-- Run as postgres on the isolated test DB after 00_fixtures.sql.
-- Each block resets the role to the session user before recording its result.

-- GRANT-01: direct INSERT into a business table is denied.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    INSERT INTO core.organizations(organization_code, name_ar, organization_type)
    VALUES ('PHASE4-HACK', 'x', 'SBDMA');
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('GRANT-01', 'direct INSERT unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('GRANT-01', 'direct INSERT denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('GRANT-01', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- GRANT-02: direct UPDATE of identity tables is denied.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    UPDATE core.app_users SET is_active = false
     WHERE id = '44444444-4444-4444-4444-444444444441'::uuid;
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('GRANT-02', 'direct UPDATE unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('GRANT-02', 'direct UPDATE denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('GRANT-02', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- GRANT-03: append-only history cannot be deleted by the runtime role.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    DELETE FROM security.authorization_action_history;
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('GRANT-03', 'history DELETE unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('GRANT-03', 'history DELETE denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('GRANT-03', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- GRANT-04: RLS hides history rows when no actor context is set.
DO $$
DECLARE v_count int;
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  PERFORM set_config('app.user_id', '', true);
  SELECT count(*) INTO v_count FROM security.authorization_action_history;
  PERFORM set_config('role', session_user::text, true);
  IF v_count = 0 THEN
    PERFORM phase4.record_pass('GRANT-04', 'RLS hides history without actor context (0 rows)');
  ELSE
    PERFORM phase4.record_fail('GRANT-04', 'RLS leaked ' || v_count || ' history rows without actor');
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_fail('GRANT-04', 'unexpected error: ' || sqlerrm);
END $$;

-- GRANT-05: RLS shows history rows inside an actor transaction context.
DO $$
DECLARE v_count int;
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  PERFORM set_config('app.user_id', '44444444-4444-4444-4444-444444444441', true);
  SELECT count(*) INTO v_count FROM security.authorization_action_history;
  PERFORM set_config('role', session_user::text, true);
  IF v_count >= 1 THEN
    PERFORM phase4.record_pass('GRANT-05', 'RLS shows history with actor context (' || v_count || ' rows)');
  ELSE
    PERFORM phase4.record_fail('GRANT-05', 'RLS hid all history rows with actor context');
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_fail('GRANT-05', 'unexpected error: ' || sqlerrm);
END $$;

-- GRANT-06: function path is callable by the runtime role (current_actor).
DO $$
DECLARE v_actor uuid;
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  PERFORM set_config('app.user_id', '44444444-4444-4444-4444-444444444441', true);
  SELECT security.current_actor() INTO v_actor;
  PERFORM set_config('role', session_user::text, true);
  IF v_actor = '44444444-4444-4444-4444-444444444441'::uuid THEN
    PERFORM phase4.record_pass('GRANT-06', 'security.current_actor() callable as sbdma_app');
  ELSE
    PERFORM phase4.record_fail('GRANT-06', 'unexpected actor: ' || COALESCE(v_actor::text, 'NULL'));
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_fail('GRANT-06', 'unexpected error: ' || sqlerrm);
END $$;

-- GRANT-07: security-event audit INSERT is allowed for the runtime role.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  INSERT INTO audit.security_events(event_type, outcome, actor_user_id, reason_code, details)
  VALUES ('IDENTITY_ACCEPTED', 'SUCCESS',
          '44444444-4444-4444-4444-444444444441'::uuid, 'PHASE4_GRANT_TEST', '{}'::jsonb);
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_pass('GRANT-07', 'audit.security_events INSERT allowed as sbdma_app');
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_fail('GRANT-07', 'unexpected error: ' || sqlerrm);
END $$;

-- GRANT-08: identity-linker SELECT path is allowed for the runtime role.
DO $$
DECLARE v_count int;
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  SELECT count(*) INTO v_count FROM security.external_identities
   WHERE issuer = 'https://issuer.phase4.test' AND subject = 'phase4-subject-active';
  PERFORM set_config('role', session_user::text, true);
  IF v_count = 1 THEN
    PERFORM phase4.record_pass('GRANT-08', 'external_identities SELECT allowed (linker path)');
  ELSE
    PERFORM phase4.record_fail('GRANT-08', 'expected 1 link row, got ' || v_count);
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase4.record_fail('GRANT-08', 'unexpected error: ' || sqlerrm);
END $$;

-- GRANT-09: security_events are insert-only for the runtime role (no SELECT).
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    PERFORM count(*) FROM audit.security_events;
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('GRANT-09', 'security_events SELECT unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('GRANT-09', 'security_events SELECT denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('GRANT-09', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- GRANT-10: direct INSERT into the permission catalogue is denied.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    INSERT INTO core.permissions(permission_code) VALUES ('phase4.hack');
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('GRANT-10', 'permission catalogue INSERT unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('GRANT-10', 'catalogue INSERT denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('GRANT-10', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- I-12: duplicate (issuer, subject) link is rejected by the unique constraint.
DO $$
BEGIN
  BEGIN
    INSERT INTO security.external_identities(user_id, issuer, subject, identity_status)
    VALUES ('44444444-4444-4444-4444-444444444444',
            'https://issuer.phase4.test', 'phase4-subject-active', 'ACTIVE');
    PERFORM phase4.record_fail('I-12', 'duplicate link unexpectedly succeeded');
  EXCEPTION WHEN unique_violation THEN
    PERFORM phase4.record_pass('I-12', 'duplicate (issuer,subject) rejected: ' || sqlerrm);
  WHEN OTHERS THEN
    PERFORM phase4.record_fail('I-12', 'unexpected error: ' || sqlerrm);
  END;
END $$;

SELECT test_id, status, details FROM phase4.results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed,
       count(*) FILTER (WHERE status <> 'PASS') AS failed,
       count(*) AS total
  FROM phase4.results;
