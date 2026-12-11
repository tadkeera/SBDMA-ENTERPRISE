/**
 * Demo data layer for the static GitHub Pages deployment.
 *
 * The Pages build has no server; this module serves clearly-labelled synthetic
 * data only. It is never enabled in a normal build (VITE_DEMO must equal "1").
 * Real deployments must point VITE_API_BASE_URL at an authenticated backend.
 */
import type { ActorDto } from './client';

export function isDemoMode(): boolean {
  return import.meta.env.VITE_DEMO === '1';
}

const NOW = '2026-12-10T09:30:00.000Z';

const ID = {
  actor: '99999999-9999-4999-8999-999999999999',
  staff: '88888888-8888-4888-8888-888888888888',
  product: '11111111-1111-4111-8111-111111111111',
  productNew: '11111111-1111-4111-8111-222222222222',
  registration: '22222222-2222-4222-8222-222222222222',
  org: '33333333-3333-4333-8333-333333333333',
  facility: '44444444-4444-4444-8444-444444444444',
  importer: '55555555-5555-4555-8555-555555555555',
  lot: '66666666-6666-4666-8666-666666666666',
  location: '77777777-7777-4777-8777-777777777777',
  destination: '77777777-7777-4777-8777-888888888888',
  hold: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  permit: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  permitLine: 'bbbbbbbb-bbbb-4bbb-8bbb-cccccccccccc',
  manifest: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  testOrder: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  test: 'dddddddd-dddd-4ddd-8ddd-eeeeeeeeeeee',
  labResult: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  approval: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  inspection: '10101010-1010-4010-8010-101010101010',
  complaint: '20202020-2020-4020-8020-202020202020',
  document: '30303030-3030-4030-8030-303030303030',
  userId: '40404040-4040-4040-8040-404040404040',
  roleId: '50505050-5050-4050-8050-505050505050',
  batch: '60606060-6060-4060-8060-606060606060',
  batchRow: '70707070-7070-4070-8070-707070707070',
  notification: '80808080-8080-4080-8080-808080808080',
  made: '90909090-9090-4090-8090-909090909090',
};

const ALL_PERMISSIONS = [
  'inventory.view',
  'inventory.receive',
  'inventory.hold',
  'transport.approve',
  'transport.dispatch',
  'transport.receive',
  'laboratory.create',
  'laboratory.review',
  'laboratory.result.approve',
  'laboratory.disposition.apply',
  'workflow.tasks.view',
  'workflow.approvals.view',
  'workflow.approve',
  'inspection.view',
  'inspection.create',
  'masterdata.view',
  'masterdata.create',
  'complaints.view',
  'complaints.create',
  'documents.view',
  'documents.create',
  'security.users.manage',
  'security.roles.manage',
  'security.permissions.view',
  'integration.view',
  'integration.upload',
];

export const demoActor: ActorDto = {
  userId: ID.actor,
  staffId: ID.staff,
  permissions: ALL_PERMISSIONS,
};

type Row = Record<string, unknown>;

const state = {
  products: [
    {
      id: ID.product,
      trade_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      generic_display_name: 'Paracetamol',
    },
  ] as Row[],
  registrations: [
    {
      id: ID.registration,
      product_id: ID.product,
      siamed_reg_no: 'DEMO-REG-0001',
      trade_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      local_regulatory_status: 'VALIDATED',
      expiry_date: '2028-06-30',
    },
  ] as Row[],
  accounts: [
    {
      lot_id: ID.lot,
      location_id: ID.location,
      quantity_on_hand: '1200.000',
      quantity_held: '200.000',
      quantity_reserved: '100.000',
      updated_at: NOW,
    },
  ] as Row[],
  tasks: [
    {
      id: ID.approval,
      task_no: 'TASK-DEMO-001',
      title: 'مراجعة اعتماد تصريح نقل (بيانات اصطناعية)',
      status: 'OPEN',
      due_at: NOW,
    },
  ] as Row[],
  approvals: [
    {
      id: ID.approval,
      approval_stage: 'TRANSPORT_PERMIT',
      entity_schema: 'transport',
      entity_table: 'permits',
      decision: 'PENDING',
      created_at: NOW,
    },
  ] as Row[],
  inspections: [
    {
      id: ID.inspection,
      inspection_no: 'INS-DEMO-001',
      inspection_type: 'ROUTINE',
      status: 'PLANNED',
      planned_at: NOW,
    },
  ] as Row[],
  complaints: [
    {
      id: ID.complaint,
      complaint_no: 'CMP-DEMO-001',
      subject: 'بلاغ عن عبوات تالفة (بيانات اصطناعية)',
      priority: 'NORMAL',
      status: 'RECEIVED',
      received_at: NOW,
    },
  ] as Row[],
  documents: [
    {
      id: ID.document,
      document_no: 'DOC-DEMO-001',
      title: 'سياسة سحب التشغيلات (بيانات اصطناعية)',
      confidentiality: 'INTERNAL',
      latest_version: 1,
      created_at: NOW,
    },
  ] as Row[],
  users: [
    {
      id: ID.userId,
      username: 'demo.manager',
      display_name: 'مدير تجريبي',
      account_status: 'ACTIVE',
      must_change_password: false,
      mfa_enabled: false,
    },
  ] as Row[],
  roles: [
    {
      id: ID.roleId,
      role_code: 'DEMO_ADMIN',
      role_name_ar: 'مدير عرض تجريبي',
      role_name_en: 'Demo administrator',
      permission_count: ALL_PERMISSIONS.length,
    },
  ] as Row[],
  batches: [
    {
      id: ID.batch,
      batch_ref: 'BATCH-DEMO-001',
      entity_type: 'PRODUCTS',
      source_file_name: 'siamed_demo_products.csv',
      status: 'STAGED',
      total_rows: 1,
      created_at: NOW,
    },
  ] as Row[],
  rows: [
    {
      id: ID.batchRow,
      batch_id: ID.batch,
      row_number: 1,
      source_key: 'DEMO-REG-0001',
      validation_status: 'PENDING',
      planned_action: 'UPSERT_PRODUCT',
      review_status: 'PENDING',
    },
  ] as Row[],
  notifications: [
    {
      id: ID.notification,
      title: 'اكتمل تحقق دفعة تجريبية',
      body: 'هذه رسالة اصطناعية داخل نسخة العرض فقط.',
      is_read: false,
      created_at: NOW,
    },
  ] as Row[],
};

function bodyOf(value: unknown): Row {
  return (value ?? {}) as Row;
}

function findBatch(batchId: string): Row {
  return state.batches.find((b) => b['id'] === batchId) ?? state.batches[0];
}

function route(method: string, path: string, body: unknown): unknown {
  const bodyObj = bodyOf(body);

  // Authentication and identity.
  if (method === 'POST' && path === '/auth/login') {
    if (bodyObj['username'] === 'demo' && bodyObj['password'] === 'demo') {
      return {
        status: 'SUCCESS',
        accessToken: 'demo-token',
        userId: ID.actor,
        staffId: ID.staff,
        mustChangePassword: false,
      };
    }
    throw new Error('نسخة العرض: بيانات الدخول هي demo / demo');
  }
  if (method === 'POST' && path === '/auth/login/mfa') {
    return {
      status: 'SUCCESS',
      accessToken: 'demo-token',
      userId: ID.actor,
      staffId: ID.staff,
      mustChangePassword: false,
    };
  }
  if (method === 'POST' && path === '/auth/logout') return {};
  if (method === 'POST' && path === '/auth/change-password') return {};
  if (method === 'GET' && path === '/me') return demoActor;
  if (method === 'GET' && path === '/me/permissions') {
    return { permissions: ALL_PERMISSIONS };
  }

  // Master data.
  if (method === 'GET' && path === '/master-data/organizations') {
    return [
      {
        id: ID.org,
        organization_code: 'DEMO-ORG',
        name_ar: 'منظمة تجريبية (بيانات اصطناعية)',
        organization_type: 'MINISTRY',
      },
    ];
  }
  if (method === 'GET' && path === '/master-data/facilities') {
    return [
      {
        id: ID.facility,
        facility_code: 'DEMO-FAC',
        name_ar: 'مستودع تجريبي (بيانات اصطناعية)',
        facility_type: 'WAREHOUSE',
      },
    ];
  }
  if (method === 'GET' && path === '/master-data/importers') {
    return [
      {
        id: ID.importer,
        regulatory_uid: 'DEMO-IMP-001',
        name_ar: 'مستورد تجريبي (بيانات اصطناعية)',
        local_license_no: 'LIC-DEMO-001',
      },
    ];
  }
  if (method === 'GET' && path === '/master-data/products') return state.products;
  if (method === 'GET' && path === '/master-data/registrations') {
    return state.registrations;
  }
  if (method === 'POST' && path === '/master-data/products') {
    const product = {
      id: ID.productNew,
      trade_name: String(bodyObj['tradeName'] ?? 'منتج تجريبي جديد'),
      generic_display_name: '—',
    };
    state.products = [product, ...state.products];
    return { productId: product.id };
  }
  if (method === 'POST' && path === '/master-data/registrations') {
    const registration = {
      id: `reg-${Date.now()}`,
      product_id: bodyObj['productId'] ?? null,
      siamed_reg_no: bodyObj['siamedRegNo'] ?? 'DEMO-NEW',
      trade_name: 'منتج تجريبي',
      local_regulatory_status: 'UNREVIEWED',
      expiry_date: null,
    };
    state.registrations = [registration, ...state.registrations];
    return { registrationId: registration.id };
  }
  if (method === 'POST' && path === '/master-data/manufacturers') {
    return { manufacturerId: ID.made };
  }
  if (method === 'POST' && path === '/master-data/importers') {
    return { importerId: ID.importer };
  }
  const registrationPatch = path.match(/^\/master-data\/registrations\/([^/]+)$/);
  if (method === 'PATCH' && registrationPatch) {
    const status = String(bodyObj['localRegulatoryStatus'] ?? 'UNREVIEWED');
    const found = state.registrations.find((r) => r['id'] === registrationPatch[1]);
    if (found) found['local_regulatory_status'] = status;
    return { registrationId: registrationPatch[1], localRegulatoryStatus: status };
  }

  // Inventory.
  if (method === 'GET' && path === '/inventory/accounts') {
    return { data: state.accounts, meta: { count: state.accounts.length } };
  }
  if (method === 'POST' && path === '/inventory/receipts') {
    return { transactionId: `txn-${Date.now()}`, status: 'POSTED' };
  }
  if (method === 'POST' && path === '/inventory/holds') {
    return { holdId: ID.hold, status: 'ACTIVE' };
  }
  const partialRelease = path.match(/^\/inventory\/holds\/([^/]+)\/partial-release$/);
  if (method === 'POST' && partialRelease) {
    return { transactionId: `txn-${Date.now()}`, holdId: partialRelease[1] };
  }
  if (method === 'GET' && path === '/inventory/shipments') return [];
  if (method === 'POST' && path === '/inventory/shipments') {
    return { shipmentId: `shp-${Date.now()}` };
  }

  // Transport.
  const approveReserve = path.match(/^\/transport\/permits\/([^/]+)\/approve-and-reserve$/);
  if (method === 'POST' && approveReserve) {
    return { permitId: approveReserve[1], status: 'APPROVED_AND_RESERVED', reservedLines: 1 };
  }
  const createManifest = path.match(/^\/transport\/permits\/([^/]+)\/manifests$/);
  if (method === 'POST' && createManifest) {
    return { manifestId: ID.manifest, manifestNo: bodyObj['manifestNo'] ?? 'DEMO-MANIFEST' };
  }
  const dispatch = path.match(/^\/transport\/manifests\/([^/]+)\/dispatch$/);
  if (method === 'POST' && dispatch) {
    return { manifestId: dispatch[1], status: 'DISPATCHED' };
  }
  if (method === 'POST' && path === '/transport/receipts') {
    return { receiptId: `rcp-${Date.now()}`, status: 'RECEIVED' };
  }
  const unreserve = path.match(/^\/transport\/permit-lines\/([^/]+)\/unreserve$/);
  if (method === 'POST' && unreserve) {
    return { permitLineId: unreserve[1], status: 'UNRESERVED' };
  }

  // Laboratory.
  if (method === 'POST' && path === '/laboratory/results') {
    return { resultId: ID.labResult, status: 'ENTERED' };
  }
  const labReview = path.match(/^\/laboratory\/results\/([^/]+)\/review$/);
  if (method === 'POST' && labReview) {
    return { resultId: labReview[1], status: 'REVIEWED' };
  }
  const labApprove = path.match(/^\/laboratory\/results\/([^/]+)\/approve$/);
  if (method === 'POST' && labApprove) {
    return { resultId: labApprove[1], status: 'APPROVED', outcome: bodyObj['outcome'] };
  }
  const labDisposition = path.match(/^\/laboratory\/results\/([^/]+)\/disposition$/);
  if (method === 'POST' && labDisposition) {
    return { resultId: labDisposition[1], transactionId: `txn-${Date.now()}` };
  }

  // Workflow.
  if (method === 'GET' && path === '/workflow/tasks') return state.tasks;
  if (method === 'GET' && path === '/workflow/approvals') return state.approvals;
  const decide = path.match(/^\/workflow\/approvals\/([^/]+)\/decide$/);
  if (method === 'POST' && decide) {
    const found = state.approvals.find((a) => a['id'] === decide[1]);
    if (found) found['decision'] = bodyObj['decision'] ?? 'APPROVED';
    return { decisionId: `dec-${Date.now()}`, status: bodyObj['decision'] ?? 'APPROVED' };
  }

  // Inspection.
  if (method === 'GET' && path === '/inspection/inspections') return state.inspections;
  if (method === 'POST' && path === '/inspection/inspections') {
    const inspection = {
      id: ID.inspection,
      inspection_no: bodyObj['inspectionNo'] ?? 'INS-DEMO-NEW',
      inspection_type: bodyObj['inspectionType'] ?? 'ROUTINE',
      status: 'PLANNED',
      planned_at: NOW,
    };
    state.inspections = [inspection, ...state.inspections];
    return { inspectionId: inspection.id };
  }
  const inspectionItem = path.match(/^\/inspection\/inspections\/([^/]+)$/);
  if (method === 'GET' && inspectionItem) {
    return state.inspections.find((i) => i['id'] === inspectionItem[1]) ?? state.inspections[0];
  }
  const inspectionStart = path.match(/^\/inspection\/inspections\/([^/]+)\/start$/);
  if (method === 'POST' && inspectionStart) {
    const found = state.inspections.find((i) => i['id'] === inspectionStart[1]);
    if (found) found['status'] = 'IN_PROGRESS';
    return { inspectionId: inspectionStart[1], status: 'IN_PROGRESS' };
  }
  const inspectionTeam = path.match(/^\/inspection\/inspections\/([^/]+)\/team$/);
  if (method === 'POST' && inspectionTeam) {
    return { inspectionId: inspectionTeam[1], assigned: true };
  }
  const inspectionViolation = path.match(/^\/inspection\/inspections\/([^/]+)\/violations$/);
  if (method === 'POST' && inspectionViolation) {
    return { inspectionId: inspectionViolation[1], violationId: `vio-${Date.now()}` };
  }
  const inspectionComplete = path.match(/^\/inspection\/inspections\/([^/]+)\/complete$/);
  if (method === 'POST' && inspectionComplete) {
    const found = state.inspections.find((i) => i['id'] === inspectionComplete[1]);
    if (found) found['status'] = 'COMPLETED';
    return { inspectionId: inspectionComplete[1], status: 'COMPLETED' };
  }

  // Complaints.
  if (method === 'GET' && path === '/complaints/cases') return state.complaints;
  if (method === 'POST' && path === '/complaints/cases') {
    const complaint = {
      id: ID.complaint,
      complaint_no: bodyObj['complaintNo'] ?? 'CMP-DEMO-NEW',
      subject: bodyObj['subject'] ?? 'شكوى تجريبية',
      priority: bodyObj['priority'] ?? 'NORMAL',
      status: 'RECEIVED',
      received_at: NOW,
    };
    state.complaints = [complaint, ...state.complaints];
    return { caseId: complaint.id };
  }

  // Documents.
  if (method === 'GET' && path === '/documents') return state.documents;
  if (method === 'POST' && path === '/documents') {
    const document = {
      id: ID.document,
      document_no: bodyObj['documentNo'] ?? 'DOC-DEMO-NEW',
      title: bodyObj['title'] ?? 'مستند تجريبي',
      confidentiality: 'INTERNAL',
      latest_version: 1,
      created_at: NOW,
    };
    state.documents = [document, ...state.documents];
    return { documentId: document.id };
  }

  // Security administration.
  if (method === 'GET' && path === '/security/users') return state.users;
  if (method === 'POST' && path === '/security/users') {
    const user = {
      id: ID.userId,
      username: bodyObj['username'] ?? 'demo.user',
      display_name: bodyObj['displayName'] ?? 'مستخدم تجريبي',
      account_status: 'ACTIVE',
      must_change_password: true,
      mfa_enabled: false,
    };
    state.users = [user, ...state.users];
    return { userId: user.id };
  }
  const effective = path.match(/^\/security\/users\/([^/]+)\/effective-permissions$/);
  if (method === 'GET' && effective) {
    return { userId: effective[1], permissions: ALL_PERMISSIONS };
  }
  if (method === 'GET' && path === '/security/roles') return state.roles;
  if (method === 'POST' && path === '/security/roles') {
    return { roleId: ID.roleId };
  }
  const rolePermissions = path.match(/^\/security\/roles\/([^/]+)\/permissions$/);
  if (method === 'POST' && rolePermissions) {
    return { roleId: rolePermissions[1], updated: true };
  }
  if (method === 'GET' && path === '/security/matrix/screens') {
    return [
      { id: 'scr-1', code: 'inventory', name_ar: 'المخزون' },
      { id: 'scr-2', code: 'transport', name_ar: 'النقل' },
      { id: 'scr-3', code: 'laboratory', name_ar: 'المختبر' },
      { id: 'scr-4', code: 'security', name_ar: 'إدارة الأمن' },
      { id: 'scr-5', code: 'integration', name_ar: 'تكامل SIAMED' },
    ];
  }
  if (method === 'GET' && path === '/security/matrix/versions') {
    return [{ version: 'v1.0', status: 'APPROVED' }];
  }

  // SIAMED integration.
  if (method === 'GET' && path === '/integration/siamed/batches') return state.batches;
  if (method === 'POST' && path === '/integration/siamed/batches') {
    const batch = {
      id: ID.batch,
      batch_ref: `BATCH-DEMO-${String(state.batches.length + 1).padStart(3, '0')}`,
      entity_type: bodyObj['entityType'] ?? 'PRODUCTS',
      source_file_name: bodyObj['sourceFileName'] ?? 'demo.csv',
      status: 'CREATED',
      total_rows: 0,
      created_at: NOW,
    };
    state.batches = [batch, ...state.batches];
    return { batchId: batch.id, batchRef: batch.batch_ref };
  }
  const batchGet = path.match(/^\/integration\/siamed\/batches\/([^/]+)$/);
  if (method === 'GET' && batchGet) return findBatch(batchGet[1]);
  const batchRowsGet = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/rows$/);
  if (method === 'GET' && batchRowsGet) {
    return state.rows.filter((r) => r['batch_id'] === batchRowsGet[1] || !r['batch_id']);
  }
  const batchRowsPost = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/rows$/);
  if (method === 'POST' && batchRowsPost) {
    const rows = Array.isArray(bodyObj['rows']) ? (bodyObj['rows'] as Row[]) : [];
    const staged = rows.length || 1;
    state.rows = [
      ...rows.map((r, i) => ({
        id: `${ID.batchRow.slice(0, -1)}${i}`,
        batch_id: batchRowsPost[1],
        row_number: i + 1,
        source_key: String(r['sourceKey'] ?? r['siamed_reg_no'] ?? `ROW-${i + 1}`),
        validation_status: 'PENDING',
        planned_action: 'UPSERT',
        review_status: 'PENDING',
      })),
      ...state.rows,
    ];
    const found = findBatch(batchRowsPost[1]);
    found['total_rows'] = Number(found['total_rows'] ?? 0) + staged;
    found['status'] = 'STAGED';
    return { staged, totalRows: found['total_rows'] };
  }
  const batchValidate = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/validate$/);
  if (method === 'POST' && batchValidate) {
    state.rows.forEach((r) => {
      r['validation_status'] = 'VALID';
    });
    const found = findBatch(batchValidate[1]);
    found['status'] = 'VALIDATED';
    return { status: 'VALIDATED', valid: state.rows.length, invalid: 0 };
  }
  const batchDryRun = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/dry-run$/);
  if (method === 'POST' && batchDryRun) {
    const found = findBatch(batchDryRun[1]);
    found['status'] = 'DRY_RUN_PASSED';
    return { status: 'DRY_RUN_PASSED', wouldInsert: 1, wouldUpdate: state.rows.length - 1 };
  }
  const batchReview = path.match(
    /^\/integration\/siamed\/batches\/([^/]+)\/rows\/([^/]+)\/review$/,
  );
  if (method === 'POST' && batchReview) {
    const found = state.rows.find((r) => r['id'] === batchReview[2]);
    if (found) found['review_status'] = bodyObj['decision'] ?? 'APPROVED';
    return { rowId: batchReview[2], reviewStatus: bodyObj['decision'] ?? 'APPROVED' };
  }
  const batchApprove = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/approve$/);
  if (method === 'POST' && batchApprove) {
    const found = findBatch(batchApprove[1]);
    found['status'] = 'APPROVED';
    return { status: 'APPROVED' };
  }
  const batchCommit = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/commit$/);
  if (method === 'POST' && batchCommit) {
    const found = findBatch(batchCommit[1]);
    found['status'] = 'COMMITTED';
    state.rows.forEach((r) => {
      r['review_status'] = 'COMMITTED';
    });
    return { status: 'COMMITTED', committedRows: state.rows.length };
  }
  const batchRollback = path.match(/^\/integration\/siamed\/batches\/([^/]+)\/rollback$/);
  if (method === 'POST' && batchRollback) {
    const found = findBatch(batchRollback[1]);
    found['status'] = 'ROLLED_BACK';
    return { status: 'ROLLED_BACK' };
  }
  if (method === 'GET' && path === '/integration/notifications') {
    return state.notifications;
  }
  const notificationRead = path.match(/^\/integration\/notifications\/([^/]+)\/read$/);
  if (method === 'POST' && notificationRead) {
    const found = state.notifications.find((n) => n['id'] === notificationRead[1]);
    if (found) found['is_read'] = true;
    return { notificationId: notificationRead[1], isRead: true };
  }
  if (method === 'POST' && path === '/integration/outbox/publish') {
    return { published: 0, note: 'نسخة العرض لا تنشر أحداثاً حقيقية' };
  }

  throw new Error(`نسخة العرض لا تغطي المسار: ${method} ${path}`);
}

export async function demoRequest<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const cleanPath = path.split('?')[0];
  return route(method, cleanPath, body) as T;
}
