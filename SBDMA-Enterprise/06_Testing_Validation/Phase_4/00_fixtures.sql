-- Phase 4 synthetic fixtures (disposable phase4 schema holds only the harness).
-- IDs below are fixed synthetic values for the isolated test database only.
BEGIN;

CREATE SCHEMA IF NOT EXISTS phase4;
CREATE TABLE IF NOT EXISTS phase4.results (
  test_id text PRIMARY KEY,
  status text NOT NULL,
  details text NOT NULL
);

CREATE OR REPLACE FUNCTION phase4.record_pass(p_test text, p_details text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase4.results VALUES (p_test, 'PASS', p_details)
  ON CONFLICT (test_id) DO UPDATE SET status = 'PASS', details = EXCLUDED.details;
END $$;

CREATE OR REPLACE FUNCTION phase4.record_fail(p_test text, p_details text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase4.results VALUES (p_test, 'FAIL', p_details)
  ON CONFLICT (test_id) DO UPDATE SET status = 'FAIL', details = EXCLUDED.details;
END $$;

INSERT INTO core.organizations(id, organization_code, name_ar, organization_type)
VALUES ('11111111-1111-1111-1111-111111111111', 'PHASE4-ORG', 'منظمة اختبار المرحلة 4', 'SBDMA')
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.facilities(id, organization_id, facility_code, name_ar, facility_type)
VALUES ('22222222-2222-2222-2222-222222222222',
        '11111111-1111-1111-1111-111111111111', 'PHASE4-FAC', 'منشأة اختبار المرحلة 4', 'WAREHOUSE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.staff(id, employee_no, full_name_ar, is_active)
VALUES ('33333333-3333-3333-3333-333333333333', 'PHASE4-EMP-1', 'موظف نشط مرحلة 4', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.staff(id, employee_no, full_name_ar, is_active)
VALUES ('33333333-3333-3333-3333-333333333334', 'PHASE4-EMP-2', 'موظف معطل مرحلة 4', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.app_users(id, staff_id, username, display_name, is_active)
VALUES ('44444444-4444-4444-4444-444444444441',
        '33333333-3333-3333-3333-333333333333', 'phase4_active', 'مستخدم نشط مرحلة 4', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.app_users(id, staff_id, username, display_name, is_active)
VALUES ('44444444-4444-4444-4444-444444444442',
        '33333333-3333-3333-3333-333333333333', 'phase4_disabled', 'مستخدم معطل مرحلة 4', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.app_users(id, staff_id, username, display_name, is_active)
VALUES ('44444444-4444-4444-4444-444444444443',
        '33333333-3333-3333-3333-333333333334', 'phase4_staffdisabled', 'مستخدم موظف معطل', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.app_users(id, staff_id, username, display_name, is_active)
VALUES ('44444444-4444-4444-4444-444444444444',
        '33333333-3333-3333-3333-333333333333', 'phase4_unlinked', 'مستخدم بلا ربط مرحلة 4', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.roles(id, role_code, role_name_ar)
VALUES ('55555555-5555-5555-5555-555555555551', 'PHASE4_ROLE', 'دور اختبار مرحلة 4')
ON CONFLICT (id) DO NOTHING;

INSERT INTO core.role_permissions(role_id, permission_id)
SELECT '55555555-5555-5555-5555-555555555551', p.id
  FROM core.permissions p
 WHERE p.permission_code IN ('inventory.receive', 'inspection.close')
ON CONFLICT DO NOTHING;

INSERT INTO core.user_roles(user_id, role_id, facility_id, granted_by, granted_at)
VALUES ('44444444-4444-4444-4444-444444444441',
        '55555555-5555-5555-5555-555555555551', NULL,
        '44444444-4444-4444-4444-444444444441', now())
ON CONFLICT DO NOTHING;

INSERT INTO security.external_identities(id, user_id, issuer, subject, identity_status)
VALUES ('77777777-7777-7777-7777-777777777771',
        '44444444-4444-4444-4444-444444444441', 'https://issuer.phase4.test', 'phase4-subject-active', 'ACTIVE')
ON CONFLICT (issuer, subject) DO NOTHING;

INSERT INTO security.external_identities(id, user_id, issuer, subject, identity_status)
VALUES ('77777777-7777-7777-7777-777777777772',
        '44444444-4444-4444-4444-444444444442', 'https://issuer.phase4.test', 'phase4-subject-disabled', 'ACTIVE')
ON CONFLICT (issuer, subject) DO NOTHING;

INSERT INTO security.external_identities(id, user_id, issuer, subject, identity_status)
VALUES ('77777777-7777-7777-7777-777777777773',
        '44444444-4444-4444-4444-444444444443', 'https://issuer.phase4.test', 'phase4-subject-staffdisabled', 'ACTIVE')
ON CONFLICT (issuer, subject) DO NOTHING;

INSERT INTO security.authorization_action_history(
  actor_user_id, permission_code, entity_schema, entity_table, entity_id, request_id, details)
VALUES ('44444444-4444-4444-4444-444444444441', 'inventory.receive',
        'core', 'organizations', '11111111-1111-1111-1111-111111111111',
        'phase4-grants-fixture', '{}'::jsonb);

COMMIT;
