-- Phase 4 local-authentication schema tests (run after 00_fixtures.sql and
-- SBDMA_Local_Authentication_Schema_v1.0.sql on the isolated test DB).
-- Role is reset to the session user before each result is recorded.

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
    FROM information_schema.columns
   WHERE table_schema = 'core' AND table_name = 'app_users'
     AND column_name IN ('password_hash', 'password_changed_at',
       'must_change_password', 'failed_login_count', 'locked_until',
       'account_status', 'mfa_enabled', 'mfa_secret_ciphertext');
  IF v_count = 8 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-01', 'app_users local-auth columns present (8)');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-01', 'expected 8 local-auth columns, got ' || v_count);
  END IF;
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count
    FROM information_schema.tables
   WHERE table_schema = 'security'
     AND table_name IN ('sessions', 'login_attempts', 'password_resets',
                        'matrix_versions', 'screens', 'role_screens');
  IF v_count = 6 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-02', 'local-auth/security catalogue tables present (6)');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-02', 'expected 6 tables, got ' || v_count);
  END IF;
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM core.roles
   WHERE role_name_en LIKE 'DRAFT%';
  IF v_count = 22 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-03', '22 DRAFT matrix roles seeded');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-03', 'expected 22 DRAFT roles, got ' || v_count);
  END IF;
END $$;

DO $$
DECLARE v_screens int; v_admin int;
BEGIN
  SELECT count(*) INTO v_screens FROM security.screens;
  SELECT count(*) INTO v_admin
    FROM security.role_screens rs
    JOIN core.roles r ON r.id = rs.role_id
   WHERE r.role_code = 'SYS_ADMIN';
  IF v_screens >= 60 AND v_admin >= 1 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-04',
      'screen catalogue seeded (' || v_screens || ' screens, SYS_ADMIN sees ' || v_admin || ')');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-04',
      'screens=' || v_screens || ' sys_admin_screens=' || v_admin);
  END IF;
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM core.permissions
   WHERE permission_code IN ('security.users.manage', 'security.roles.assign',
                             'inspection.approve', 'laboratory.review',
                             'inventory.create', 'recall.approve');
  IF v_count = 6 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-05', 'granular permission catalogue seeded (samples present)');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-05', 'expected 6 sample permissions, got ' || v_count);
  END IF;
END $$;

DO $$
DECLARE v_status text;
BEGIN
  SELECT status INTO v_status FROM security.matrix_versions WHERE version = 'v1.0';
  IF v_status = 'DRAFT' THEN
    PERFORM phase4.record_pass('AUTHZ-DB-06', 'matrix v1.0 marked DRAFT pending institutional approval');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-06', 'unexpected matrix status: ' || COALESCE(v_status, 'NULL'));
  END IF;
END $$;

DO $$
DECLARE v_count int;
BEGIN
  SELECT count(*) INTO v_count FROM security.sod_rules
   WHERE rule_code LIKE 'DRAFT-SOD-%' AND NOT is_active;
  IF v_count = 8 THEN
    PERFORM phase4.record_pass('AUTHZ-DB-07', '8 DRAFT SoD pairs seeded inactive');
  ELSE
    PERFORM phase4.record_fail('AUTHZ-DB-07', 'expected 8 inactive DRAFT SoD rules, got ' || v_count);
  END IF;
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO security.screens(screen_code, module_code, title_ar)
    VALUES ('security.users', 'security', 'مكرر');
    PERFORM phase4.record_fail('AUTHZ-DB-08', 'duplicate screen_code unexpectedly succeeded');
  EXCEPTION WHEN unique_violation THEN
    PERFORM phase4.record_pass('AUTHZ-DB-08', 'duplicate screen_code rejected: ' || sqlerrm);
  WHEN OTHERS THEN
    PERFORM phase4.record_fail('AUTHZ-DB-08', 'unexpected error: ' || sqlerrm);
  END;
END $$;

-- Runtime role may record login attempts and touch its own sessions.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    INSERT INTO security.login_attempts(username, user_id, outcome, details)
    VALUES ('phase4-grant-probe',
            '44444444-4444-4444-4444-444444444441'::uuid, 'SUCCESS', '{}'::jsonb);
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_pass('AUTHZ-DB-09', 'runtime INSERT into login_attempts allowed');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('AUTHZ-DB-09', 'unexpected error: ' || sqlerrm);
  END;
END $$;

-- Runtime role still cannot write the permission catalogue directly.
DO $$
BEGIN
  PERFORM set_config('role', 'sbdma_app', true);
  BEGIN
    UPDATE core.permissions SET description = 'hacked' WHERE permission_code = 'inventory.receive';
    PERFORM set_config('role', session_user::text, true);
    PERFORM phase4.record_fail('AUTHZ-DB-10', 'catalogue UPDATE unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('role', session_user::text, true);
    IF sqlerrm LIKE '%permission denied%' THEN
      PERFORM phase4.record_pass('AUTHZ-DB-10', 'catalogue UPDATE denied: ' || sqlerrm);
    ELSE
      PERFORM phase4.record_fail('AUTHZ-DB-10', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

SELECT test_id, status, details FROM phase4.results
 WHERE test_id LIKE 'AUTHZ-DB-%' ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed,
       count(*) FILTER (WHERE status <> 'PASS') AS failed,
       count(*) AS total
  FROM phase4.results WHERE test_id LIKE 'AUTHZ-DB-%';
