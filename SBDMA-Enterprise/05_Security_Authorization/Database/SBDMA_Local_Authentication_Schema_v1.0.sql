-- =============================================================================
-- SBDMA Local Authentication & Authorization Matrix Schema v1.0
-- Owner decisions (2026-12-10, superseding the Phase 4 stub design):
--   1) No external identity provider. SBDMA owns database-backed local
--      authentication (password hashes, sessions, lockout, reset, optional
--      MFA). The temporary Phase 4 stub/OIDC adapters are removed.
--   2) Roles & Permissions Matrix v1.0 is seeded as a DRAFT baseline supplied
--      by the project owner. It is NOT an approved institutional regulation.
--      Every seeded role carries the DRAFT marker in role_name_en, and the
--      version row in security.matrix_versions has status DRAFT.
-- Requires: Schema v2.1 + Security Extension + Authorization Engine applied.
-- Idempotent: columns/tables IF NOT EXISTS, seeds ON CONFLICT DO NOTHING.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1) Local account credentials and lifecycle on core.app_users.
--    Passwords are stored only as salted hashes (backend format: scrypt$...).
--    account_status is the lifecycle source of truth; the backend keeps the
--    legacy is_active flag synchronized (ACTIVE <=> is_active).
-- -----------------------------------------------------------------------------
ALTER TABLE core.app_users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS failed_login_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'DEACTIVATED')),
  ADD COLUMN IF NOT EXISTS mfa_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mfa_secret_ciphertext text;

UPDATE core.app_users
   SET account_status = 'DEACTIVATED'
 WHERE is_active = false AND account_status = 'ACTIVE';

-- Role owning department/section binding (nullable; scope is enforced per
-- assignment in core.user_roles, this records the role's home unit).
ALTER TABLE core.roles
  ADD COLUMN IF NOT EXISTS owning_unit_id uuid
    REFERENCES core.organizational_units(id);

-- Assignment effective dates and reason (history rows keep revoked_at).
ALTER TABLE core.user_roles
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_to date,
  ADD COLUMN IF NOT EXISTS grant_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'core.user_roles'::regclass
       AND conname = 'ck_user_roles_effective_dates'
  ) THEN
    ALTER TABLE core.user_roles
      ADD CONSTRAINT ck_user_roles_effective_dates
      CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from);
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2) Database-backed sessions (opaque tokens; only SHA-256 hashes stored).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  token_hash text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'FULL' CHECK (kind IN ('FULL', 'MFA_PENDING')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  ip_address inet,
  user_agent text
);
CREATE INDEX IF NOT EXISTS ix_sessions_user_active
  ON security.sessions(user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_sessions_expires ON security.sessions(expires_at);

-- -----------------------------------------------------------------------------
-- 3) Login-attempt trail and single-use password resets.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security.login_attempts (
  id bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  username text NOT NULL,
  user_id uuid REFERENCES core.app_users(id),
  outcome text NOT NULL
    CHECK (outcome IN ('SUCCESS', 'FAILURE', 'LOCKED', 'MFA_REQUIRED', 'MFA_FAILURE')),
  ip_address inet,
  user_agent text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT ck_login_attempt_details_object CHECK (jsonb_typeof(details) = 'object')
);
CREATE INDEX IF NOT EXISTS ix_login_attempts_user_time
  ON security.login_attempts(user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_login_attempts_username_time
  ON security.login_attempts(username, occurred_at DESC);

CREATE TABLE IF NOT EXISTS security.password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES core.app_users(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4) Matrix versioning (DRAFT marking) and screen catalogue.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS security.matrix_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version text NOT NULL UNIQUE,
  status text NOT NULL CHECK (status IN ('DRAFT', 'APPROVED', 'RETIRED')),
  source_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO security.matrix_versions(version, status, source_note)
VALUES ('v1.0', 'DRAFT',
        'SBDMA Roles & Permissions Matrix v1.0 — DRAFT PENDING INSTITUTIONAL APPROVAL (owner-supplied baseline, 2026-12-10)')
ON CONFLICT (version) DO NOTHING;

CREATE TABLE IF NOT EXISTS security.screens (
  screen_code text PRIMARY KEY,
  module_code text NOT NULL,
  title_ar text NOT NULL,
  title_en text
);

CREATE TABLE IF NOT EXISTS security.role_screens (
  role_id uuid NOT NULL REFERENCES core.roles(id),
  screen_code text NOT NULL REFERENCES security.screens(screen_code),
  PRIMARY KEY (role_id, screen_code)
);

-- -----------------------------------------------------------------------------
-- 5) Granular permission catalogue (module.action), DRAFT baseline.
--    Actions: view, create, update, delete, submit, review, approve.
-- -----------------------------------------------------------------------------
INSERT INTO core.permissions(permission_code, description)
SELECT m.module_code || '.' || a.action_code,
       'DRAFT baseline permission: ' || m.module_code || '.' || a.action_code
  FROM (VALUES
    ('security'), ('dashboard'), ('registration'), ('import'), ('inspection'),
    ('warehouse'), ('inventory'), ('laboratory'), ('transport'),
    ('pharmacovigilance'), ('recall'), ('complaints'), ('finance'),
    ('audit'), ('reports')
  ) AS m(module_code)
 CROSS JOIN (VALUES
    ('view'), ('create'), ('update'), ('delete'), ('submit'), ('review'), ('approve')
  ) AS a(action_code)
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO core.permissions(permission_code, description) VALUES
  ('security.users.manage', 'DRAFT baseline: administer user accounts'),
  ('security.roles.assign', 'DRAFT baseline: assign roles to users'),
  ('security.roles.manage', 'DRAFT baseline: administer role definitions'),
  ('security.permissions.view', 'DRAFT baseline: inspect permission matrix'),
  ('security.audit.view', 'DRAFT baseline: view security audit trail')
ON CONFLICT (permission_code) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 6) Roles & Permissions Matrix v1.0 seed (22 proposed roles, all DRAFT).
-- -----------------------------------------------------------------------------
INSERT INTO core.roles(role_code, role_name_ar, role_name_en, is_system_role)
VALUES
  ('SYS_ADMIN', 'مسؤول إدارة النظام', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', true),
  ('USER_ADMIN', 'مسؤول حسابات المستخدمين', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', true),
  ('BOARD_EXEC', 'رئيس الهيئة / القيادة العليا', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('DEPT_DIRECTOR', 'مدير إدارة عامة', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('SECTION_HEAD', 'رئيس قسم', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('REGISTRATION_OFFICER', 'موظف التسجيل والترخيص', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('IMPORT_OFFICER', 'موظف الاستيراد والتصاريح', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('INSPECTOR', 'مفتش دوائي', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('INSPECTION_SUPERVISOR', 'مشرف التفتيش', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('WAREHOUSE_OFFICER', 'أمين مخزن', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('INVENTORY_CONTROLLER', 'مراقب مخزون', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('LAB_TECHNICIAN', 'فني مختبر', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('LAB_ANALYST', 'محلل مختبري', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('LAB_SUPERVISOR', 'رئيس المختبر / المراجع الفني', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('TRANSPORT_OFFICER', 'مسؤول نقل الشحنات', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('PHARMACOVIGILANCE_OFFICER', 'مسؤول اليقظة الدوائية', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('RECALL_OFFICER', 'مسؤول السحب والاستدعاء', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('COMPLAINTS_OFFICER', 'موظف الشكاوى والبلاغات', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('FINANCE_OFFICER', 'موظف مالي', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('INTERNAL_AUDITOR', 'مراجع داخلي', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('REPORTS_ANALYST', 'محلل تقارير', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false),
  ('READ_ONLY_AUDITOR', 'مستخدم اطلاع رقابي', 'DRAFT — PENDING INSTITUTIONAL APPROVAL', false)
ON CONFLICT (role_code) DO NOTHING;

-- Screen catalogue derived from the supplied matrix screen lists.
INSERT INTO security.screens(screen_code, module_code, title_ar) VALUES
  ('security.settings', 'security', 'إعدادات النظام'),
  ('security.users', 'security', 'المستخدمون'),
  ('security.roles', 'security', 'الأدوار'),
  ('security.permissions', 'security', 'الصلاحيات'),
  ('security.audit', 'security', 'سجل التدقيق'),
  ('security.monitoring', 'security', 'مراقبة النظام'),
  ('dashboard.executive', 'dashboard', 'لوحة القيادة'),
  ('dashboard.referrals', 'dashboard', 'القرارات المحالة والإحالات'),
  ('dashboard.department', 'dashboard', 'لوحة الإدارة'),
  ('dashboard.transactions', 'dashboard', 'معاملات الإدارة'),
  ('dashboard.approvals', 'dashboard', 'الموافقات'),
  ('dashboard.section', 'dashboard', 'معاملات القسم'),
  ('dashboard.section_tasks', 'dashboard', 'مهام الموظفين'),
  ('dashboard.checklists', 'dashboard', 'قوائم المراجعة'),
  ('registration.requests', 'registration', 'طلبات التسجيل'),
  ('registration.products', 'registration', 'ملفات المنتجات'),
  ('registration.licenses', 'registration', 'التراخيص'),
  ('registration.renewals', 'registration', 'التجديدات'),
  ('import.requests', 'import', 'طلبات الاستيراد'),
  ('import.shipment_documents', 'import', 'مستندات الشحنات'),
  ('import.permits', 'import', 'التصاريح'),
  ('import.importers', 'import', 'بيانات المستوردين'),
  ('inspection.plans', 'inspection', 'خطط التفتيش'),
  ('inspection.assignments', 'inspection', 'التكليفات'),
  ('inspection.visits', 'inspection', 'محاضر الزيارة'),
  ('inspection.violations', 'inspection', 'المخالفات'),
  ('inspection.evidence', 'inspection', 'الأدلة'),
  ('inspection.recommendations', 'inspection', 'التوصيات'),
  ('warehouse.receive', 'warehouse', 'الاستلام'),
  ('warehouse.issue', 'warehouse', 'الصرف'),
  ('warehouse.transfer', 'warehouse', 'التحويل'),
  ('warehouse.count', 'warehouse', 'الجرد'),
  ('warehouse.inventory', 'warehouse', 'المخزون'),
  ('warehouse.hold', 'warehouse', 'التحريز'),
  ('inventory.balances', 'inventory', 'أرصدة المخزون'),
  ('inventory.reconciliations', 'inventory', 'المطابقات'),
  ('inventory.counts', 'inventory', 'الجرد'),
  ('inventory.differences', 'inventory', 'فروقات المخزون'),
  ('inventory.movements', 'inventory', 'تقارير الحركات'),
  ('laboratory.orders', 'laboratory', 'أوامر الفحص'),
  ('laboratory.samples', 'laboratory', 'العينات'),
  ('laboratory.readings', 'laboratory', 'تسجيل القراءات'),
  ('laboratory.results', 'laboratory', 'نتائج الفحوص'),
  ('laboratory.reports', 'laboratory', 'التقارير الفنية'),
  ('transport.requests', 'transport', 'طلبات النقل'),
  ('transport.shipments', 'transport', 'الشحنات'),
  ('transport.delivery', 'transport', 'التسليم والاستلام'),
  ('transport.tracking', 'transport', 'تتبع الحركة'),
  ('pharmacovigilance.reports', 'pharmacovigilance', 'البلاغات الدوائية'),
  ('pharmacovigilance.signals', 'pharmacovigilance', 'تقييم الإشارات'),
  ('pharmacovigilance.safety', 'pharmacovigilance', 'تقارير السلامة'),
  ('recall.decisions', 'recall', 'قرارات السحب'),
  ('recall.scope', 'recall', 'نطاق المنتجات'),
  ('recall.followup', 'recall', 'متابعة التنفيذ'),
  ('recall.destruction', 'recall', 'الإتلاف'),
  ('complaints.cases', 'complaints', 'البلاغات والشكاوى'),
  ('complaints.attachments', 'complaints', 'المرفقات'),
  ('complaints.referrals', 'complaints', 'الإحالات'),
  ('complaints.followup', 'complaints', 'المتابعة'),
  ('finance.fees', 'finance', 'الرسوم'),
  ('finance.invoices', 'finance', 'الفواتير'),
  ('finance.payments', 'finance', 'المدفوعات'),
  ('finance.reconciliation', 'finance', 'المطابقات المالية'),
  ('audit.log', 'audit', 'سجل التدقيق'),
  ('audit.transactions', 'audit', 'المعاملات'),
  ('audit.control_reports', 'audit', 'تقارير الرقابة'),
  ('audit.violations', 'audit', 'المخالفات'),
  ('reports.analytics', 'reports', 'التقارير'),
  ('reports.statistics', 'reports', 'الإحصائيات'),
  ('reports.dashboards', 'reports', 'لوحات المؤشرات'),
  ('reports.department', 'reports', 'تقارير الإدارة'),
  ('reports.section', 'reports', 'تقارير القسم')
ON CONFLICT (screen_code) DO NOTHING;

-- Role-to-screen visibility from the supplied matrix.
INSERT INTO security.role_screens(role_id, screen_code)
SELECT r.id, v.screen_code
  FROM (VALUES
    ('SYS_ADMIN', 'security.settings'), ('SYS_ADMIN', 'security.users'),
    ('SYS_ADMIN', 'security.roles'), ('SYS_ADMIN', 'security.permissions'),
    ('SYS_ADMIN', 'security.audit'), ('SYS_ADMIN', 'security.monitoring'),
    ('USER_ADMIN', 'security.users'), ('USER_ADMIN', 'security.roles'),
    ('USER_ADMIN', 'security.permissions'),
    ('BOARD_EXEC', 'dashboard.executive'), ('BOARD_EXEC', 'reports.analytics'),
    ('BOARD_EXEC', 'reports.dashboards'), ('BOARD_EXEC', 'dashboard.referrals'),
    ('DEPT_DIRECTOR', 'dashboard.department'), ('DEPT_DIRECTOR', 'dashboard.transactions'),
    ('DEPT_DIRECTOR', 'reports.department'), ('DEPT_DIRECTOR', 'dashboard.referrals'),
    ('DEPT_DIRECTOR', 'dashboard.approvals'),
    ('SECTION_HEAD', 'dashboard.section'), ('SECTION_HEAD', 'dashboard.section_tasks'),
    ('SECTION_HEAD', 'dashboard.checklists'), ('SECTION_HEAD', 'reports.section'),
    ('REGISTRATION_OFFICER', 'registration.requests'), ('REGISTRATION_OFFICER', 'registration.products'),
    ('REGISTRATION_OFFICER', 'registration.licenses'), ('REGISTRATION_OFFICER', 'registration.renewals'),
    ('IMPORT_OFFICER', 'import.requests'), ('IMPORT_OFFICER', 'import.shipment_documents'),
    ('IMPORT_OFFICER', 'import.permits'), ('IMPORT_OFFICER', 'import.importers'),
    ('INSPECTOR', 'inspection.plans'), ('INSPECTOR', 'inspection.assignments'),
    ('INSPECTOR', 'inspection.visits'), ('INSPECTOR', 'inspection.violations'),
    ('INSPECTOR', 'inspection.evidence'),
    ('INSPECTION_SUPERVISOR', 'inspection.plans'), ('INSPECTION_SUPERVISOR', 'inspection.visits'),
    ('INSPECTION_SUPERVISOR', 'inspection.violations'), ('INSPECTION_SUPERVISOR', 'inspection.recommendations'),
    ('INSPECTION_SUPERVISOR', 'inspection.assignments'),
    ('WAREHOUSE_OFFICER', 'warehouse.receive'), ('WAREHOUSE_OFFICER', 'warehouse.issue'),
    ('WAREHOUSE_OFFICER', 'warehouse.transfer'), ('WAREHOUSE_OFFICER', 'warehouse.count'),
    ('WAREHOUSE_OFFICER', 'warehouse.inventory'), ('WAREHOUSE_OFFICER', 'warehouse.hold'),
    ('INVENTORY_CONTROLLER', 'inventory.balances'), ('INVENTORY_CONTROLLER', 'inventory.reconciliations'),
    ('INVENTORY_CONTROLLER', 'inventory.counts'), ('INVENTORY_CONTROLLER', 'inventory.differences'),
    ('INVENTORY_CONTROLLER', 'inventory.movements'),
    ('LAB_TECHNICIAN', 'laboratory.orders'), ('LAB_TECHNICIAN', 'laboratory.samples'),
    ('LAB_TECHNICIAN', 'laboratory.readings'), ('LAB_TECHNICIAN', 'laboratory.results'),
    ('LAB_ANALYST', 'laboratory.samples'), ('LAB_ANALYST', 'laboratory.readings'),
    ('LAB_ANALYST', 'laboratory.results'), ('LAB_ANALYST', 'laboratory.reports'),
    ('LAB_SUPERVISOR', 'laboratory.orders'), ('LAB_SUPERVISOR', 'laboratory.results'),
    ('LAB_SUPERVISOR', 'laboratory.reports'),
    ('TRANSPORT_OFFICER', 'transport.requests'), ('TRANSPORT_OFFICER', 'transport.shipments'),
    ('TRANSPORT_OFFICER', 'transport.delivery'), ('TRANSPORT_OFFICER', 'transport.tracking'),
    ('PHARMACOVIGILANCE_OFFICER', 'pharmacovigilance.reports'),
    ('PHARMACOVIGILANCE_OFFICER', 'pharmacovigilance.signals'),
    ('PHARMACOVIGILANCE_OFFICER', 'pharmacovigilance.safety'),
    ('RECALL_OFFICER', 'recall.decisions'), ('RECALL_OFFICER', 'recall.scope'),
    ('RECALL_OFFICER', 'recall.followup'), ('RECALL_OFFICER', 'recall.destruction'),
    ('COMPLAINTS_OFFICER', 'complaints.cases'), ('COMPLAINTS_OFFICER', 'complaints.attachments'),
    ('COMPLAINTS_OFFICER', 'complaints.referrals'), ('COMPLAINTS_OFFICER', 'complaints.followup'),
    ('FINANCE_OFFICER', 'finance.fees'), ('FINANCE_OFFICER', 'finance.invoices'),
    ('FINANCE_OFFICER', 'finance.payments'), ('FINANCE_OFFICER', 'finance.reconciliation'),
    ('INTERNAL_AUDITOR', 'audit.log'), ('INTERNAL_AUDITOR', 'audit.transactions'),
    ('INTERNAL_AUDITOR', 'audit.control_reports'), ('INTERNAL_AUDITOR', 'audit.violations'),
    ('REPORTS_ANALYST', 'reports.analytics'), ('REPORTS_ANALYST', 'reports.statistics'),
    ('REPORTS_ANALYST', 'reports.dashboards'),
    ('READ_ONLY_AUDITOR', 'audit.log'), ('READ_ONLY_AUDITOR', 'reports.analytics')
  ) AS v(role_code, screen_code)
  JOIN core.roles r ON r.role_code = v.role_code
ON CONFLICT DO NOTHING;

-- Role action permissions from the supplied operations column
-- (view/create/update/delete/submit/review/approve per module).
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('SYS_ADMIN', 'security', 'view,create,update,delete'),
    ('SYS_ADMIN', 'dashboard', 'view'),
    ('SYS_ADMIN', 'audit', 'view'),
    ('SYS_ADMIN', 'reports', 'view'),
    ('USER_ADMIN', 'security', 'view,create,update,submit'),
    ('BOARD_EXEC', 'dashboard', 'view,review,approve'),
    ('BOARD_EXEC', 'reports', 'view,review,approve'),
    ('DEPT_DIRECTOR', 'dashboard', 'view,create,update,submit,review,approve'),
    ('DEPT_DIRECTOR', 'reports', 'view,create,update,submit,review,approve'),
    ('SECTION_HEAD', 'dashboard', 'view,create,update,submit,review,approve'),
    ('SECTION_HEAD', 'reports', 'view,create,update,submit,review,approve'),
    ('REGISTRATION_OFFICER', 'registration', 'view,create,update,submit'),
    ('IMPORT_OFFICER', 'import', 'view,create,update,submit'),
    ('INSPECTOR', 'inspection', 'view,create,update,submit'),
    ('INSPECTION_SUPERVISOR', 'inspection', 'view,create,update,submit,review'),
    ('WAREHOUSE_OFFICER', 'warehouse', 'view,create,update,submit'),
    ('WAREHOUSE_OFFICER', 'inventory', 'view'),
    ('INVENTORY_CONTROLLER', 'inventory', 'view,submit,review'),
    ('LAB_TECHNICIAN', 'laboratory', 'view,create,update,submit'),
    ('LAB_ANALYST', 'laboratory', 'view,create,update,submit,review'),
    ('LAB_SUPERVISOR', 'laboratory', 'view,review,approve'),
    ('TRANSPORT_OFFICER', 'transport', 'view,create,update,submit'),
    ('PHARMACOVIGILANCE_OFFICER', 'pharmacovigilance', 'view,create,update,submit,review'),
    ('RECALL_OFFICER', 'recall', 'view,create,update,submit,review'),
    ('COMPLAINTS_OFFICER', 'complaints', 'view,create,update,submit'),
    ('FINANCE_OFFICER', 'finance', 'view,create,update,submit'),
    ('INTERNAL_AUDITOR', 'audit', 'view,review'),
    ('INTERNAL_AUDITOR', 'reports', 'view'),
    ('REPORTS_ANALYST', 'reports', 'view,create'),
    ('READ_ONLY_AUDITOR', 'dashboard', 'view'),
    ('READ_ONLY_AUDITOR', 'reports', 'view'),
    ('READ_ONLY_AUDITOR', 'audit', 'view')
  ) AS v(role_code, module_code, actions)
 CROSS JOIN LATERAL unnest(string_to_array(v.actions, ',')) AS act(action_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN core.permissions p ON p.permission_code = v.module_code || '.' || act.action_code
ON CONFLICT DO NOTHING;

-- Special administrative permission codes.
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('SYS_ADMIN', 'security.users.manage'),
    ('SYS_ADMIN', 'security.roles.manage'),
    ('SYS_ADMIN', 'security.roles.assign'),
    ('SYS_ADMIN', 'security.permissions.view'),
    ('USER_ADMIN', 'security.users.manage'),
    ('USER_ADMIN', 'security.roles.assign'),
    ('INTERNAL_AUDITOR', 'security.audit.view'),
    ('READ_ONLY_AUDITOR', 'security.audit.view')
  ) AS v(role_code, permission_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN core.permissions p ON p.permission_code = v.permission_code
ON CONFLICT DO NOTHING;

-- Matrix SoD pairs, seeded inactive: they activate only on institutional
-- approval of the matrix (enforced detection in the backend runs regardless).
INSERT INTO security.sod_rules(
  rule_code, rule_name_ar, first_permission_code, second_permission_code,
  applies_to_same_entity, is_blocking, is_active, rationale)
VALUES
  ('DRAFT-SOD-REG-CREATE-APPROVE', 'إنشاء طلب تسجيل واعتماده', 'registration.create', 'registration.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-INSPECT-CREATE-APPROVE', 'إجراء تفتيش واعتماد النتيجة النهائية', 'inspection.create', 'inspection.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-LAB-CREATE-APPROVE', 'تسجيل نتيجة مختبرية واعتمادها', 'laboratory.create', 'laboratory.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-WH-CREATE-APPROVE', 'إنشاء حركة مخزنية واعتمادها', 'warehouse.create', 'warehouse.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-INV-CREATE-APPROVE', 'إنشاء تسوية مخزنية واعتمادها', 'inventory.create', 'inventory.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-RECALL-CREATE-APPROVE', 'إعداد قرار سحب واعتماده', 'recall.create', 'recall.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-FIN-CREATE-APPROVE', 'تسجيل دفعة واعتماد المطابقة المالية', 'finance.create', 'finance.approve', true, true, false, 'DRAFT matrix v1.0 — pending institutional approval'),
  ('DRAFT-SOD-USERCREATE-ROLEASSIGN', 'إنشاء مستخدم ومنح صلاحيات إدارية', 'security.create', 'security.roles.assign', false, true, false, 'DRAFT matrix v1.0 — pending institutional approval')
ON CONFLICT (rule_code) DO NOTHING;

COMMIT;
