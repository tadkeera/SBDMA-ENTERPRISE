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
  importRequest: 'a1a1a1a1-1111-4111-8111-a1a1a1a1a1a1',
  importRequestTwo: 'a2a2a2a2-2222-4222-8222-a2a2a2a2a2a2',
  importPermit: 'b1b1b1b1-1111-4111-8111-b1b1b1b1b1b1',
  importDocument: 'c1c1c1c1-1111-4111-8111-c1c1c1c1c1c1',
  registrationApplication: 'a3a3a3a3-1111-4111-8111-a3a3a3a3a3a3',
  registrationApplicationTwo: 'a4a4a4a4-1111-4111-8111-a4a4a4a4a4a4',
  registrationCertificate: 'b3b3b3b3-1111-4111-8111-b3b3b3b3b3b3',
  registrationDocument: 'c3c3c3c3-1111-4111-8111-c3c3c3c3c3c3',
};

const ALL_PERMISSIONS = [
  'inventory.view',
  'inventory.create',
  'inventory.receive',
  'inventory.issue',
  'inventory.transfer',
  'inventory.adjust',
  'inventory.reconcile',
  'inventory.quarantine',
  'inventory.release_quarantine',
  'inventory.hold',
  'inventory.approve',
  'inventory.review',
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
  'import.view',
  'import.create',
  'import.update',
  'import.submit',
  'import.review',
  'import.approve',
  'import.delete',
  'registration.view',
  'registration.create',
  'registration.update',
  'registration.submit',
  'registration.review',
  'registration.approve',
  'registration.delete',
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
      lot_number: 'LOT-DEMO-001',
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      location_code: 'LOC-DEMO-WH',
      location_name: 'مستودع تجريبي',
      location_type: 'WAREHOUSE',
      expiry_date: '2028-06-30',
      quantity_on_hand: '1200.000',
      quantity_held: '200.000',
      quantity_reserved: '100.000',
      quantity_quarantined: '50.000',
      quantity_available: '850.000',
      updated_at: NOW,
    },
  ] as Row[],
  inventoryLocations: [
    {
      id: ID.location,
      location_code: 'LOC-DEMO-WH',
      name_ar: 'مستودع تجريبي رئيسي',
      location_type: 'WAREHOUSE',
      parent_location_id: null,
      is_active: true,
    },
    {
      id: ID.destination,
      location_code: 'LOC-DEMO-CHILD',
      name_ar: 'منطقة تخزين فرعية تجريبية',
      location_type: 'OTHER',
      parent_location_id: ID.location,
      is_active: true,
    },
  ] as Row[],
  inventoryLots: [
    {
      id: ID.lot,
      lot_number: 'LOT-DEMO-001',
      presentation_id: ID.product,
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      manufacture_date: '2026-01-01',
      expiry_date: '2028-06-30',
    },
  ] as Row[],
  inventoryLedger: [
    {
      id: 1,
      lot_id: ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: ID.location,
      location_code: 'LOC-DEMO-WH',
      movement_type: 'RECEIPT',
      quantity_delta: '1200.000',
      on_hand_delta: '1200.000',
      held_delta: '0.000',
      reserved_delta: '0.000',
      quarantined_delta: '0.000',
      reason: 'استلام افتتاحي تجريبي',
      occurred_at: NOW,
    },
    {
      id: 2,
      lot_id: ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: ID.location,
      location_code: 'LOC-DEMO-WH',
      movement_type: 'HOLD',
      quantity_delta: '200.000',
      on_hand_delta: '0.000',
      held_delta: '200.000',
      reserved_delta: '0.000',
      quarantined_delta: '0.000',
      reason: 'تحريز تجريبي',
      occurred_at: NOW,
    },
  ] as Row[],
  holds: [
    {
      id: ID.hold,
      hold_no: 'HLD-DEMO-0001',
      lot_id: ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: ID.location,
      location_code: 'LOC-DEMO-WH',
      quantity: '200.000',
      released_quantity: '0.000',
      remaining_quantity: '200.000',
      hold_reason: 'اشتباه جودة (بيانات اصطناعية)',
      reason_code: 'QUALITY_SUSPECT',
      legal_reference: 'REF-DEMO-LEGAL',
      scope_type: 'QUANTITY',
      status: 'PENDING_APPROVAL',
      created_at: NOW,
    },
  ] as Row[],
  quarantines: [
    {
      id: 'qua-demo-1',
      quarantine_no: 'QUA-DEMO-0001',
      lot_id: ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: ID.location,
      location_code: 'LOC-DEMO-WH',
      quantity: '50.000',
      released_quantity: '0.000',
      remaining_quantity: '50.000',
      status: 'ACTIVE',
      reason: 'حجر احترازي تجريبي',
      legal_reference: 'REF-DEMO-LEGAL',
      created_at: NOW,
    },
  ] as Row[],
  stockCounts: [
    {
      id: 'cnt-demo-1',
      count_no: 'CNT-DEMO-0001',
      location_id: ID.location,
      location_code: 'LOC-DEMO-WH',
      status: 'DRAFT',
      created_at: NOW,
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
  importRequests: [
    {
      id: ID.importRequest,
      request_no: 'IMP-DEMO-0001',
      direction: 'IMPORT',
      request_type: 'STANDARD',
      importer_id: ID.importer,
      importer_name: 'مستورد تجريبي (بيانات اصطناعية)',
      local_license_no: 'LIC-DEMO-001',
      origin_country_code: 'DEU',
      supplier_name: 'مورد تجريبي',
      invoice_no: 'INV-DEMO-0001',
      invoice_date: '2026-12-01',
      currency: 'EUR',
      total_value: '125000.00',
      port_of_entry: 'عدن',
      expected_arrival_date: '2026-12-20',
      status: 'DRAFT',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: ID.importRequestTwo,
      request_no: 'EXP-DEMO-0002',
      direction: 'EXPORT',
      request_type: 'STANDARD',
      importer_id: ID.importer,
      importer_name: 'مستورد تجريبي (بيانات اصطناعية)',
      local_license_no: 'LIC-DEMO-001',
      origin_country_code: 'YEM',
      supplier_name: 'عميل تصدير تجريبي',
      invoice_no: 'INV-DEMO-0002',
      invoice_date: '2026-12-02',
      currency: 'USD',
      total_value: '80000.00',
      port_of_entry: 'المكلا',
      expected_arrival_date: '2026-12-25',
      status: 'APPROVED',
      created_at: NOW,
      updated_at: NOW,
    },
  ] as Row[],
  importPermits: [
    {
      id: ID.importPermit,
      permit_no: 'PRM-DEMO-0001',
      request_id: ID.importRequestTwo,
      request_no: 'EXP-DEMO-0002',
      direction: 'EXPORT',
      permit_type: 'EXPORT_PERMIT',
      status: 'ISSUED',
      valid_from: '2026-12-12',
      valid_to: '2027-03-12',
      conditions: 'بيانات اصطناعية للعرض فقط',
      issued_at: NOW,
    },
  ] as Row[],
  importDocuments: [
    {
      id: ID.importDocument,
      request_id: ID.importRequest,
      request_no: 'IMP-DEMO-0001',
      document_id: ID.document,
      document_title: 'فاتورة تجارية (بيانات اصطناعية)',
      document_type_code: 'COMMERCIAL_INVOICE',
      document_no: 'INV-DEMO-0001',
      verification_status: 'PENDING',
      created_at: NOW,
    },
  ] as Row[],
  registrationApplications: [
    {
      id: ID.registrationApplication,
      application_no: 'REG-DEMO-0001',
      application_type: 'NEW',
      priority: 'NORMAL',
      product_id: ID.product,
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      mah_name: 'شركة أدوية تجريبية',
      applicant_name: 'وكيل تجريبي',
      previous_application_id: null,
      requested_validity_years: 5,
      status: 'DRAFT',
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: ID.registrationApplicationTwo,
      application_no: 'REG-DEMO-0002',
      application_type: 'RENEWAL',
      priority: 'NORMAL',
      product_id: ID.product,
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      mah_name: 'شركة أدوية تجريبية',
      applicant_name: 'وكيل تجريبي',
      previous_application_id: ID.registrationApplication,
      requested_validity_years: 5,
      status: 'APPROVED',
      created_at: NOW,
      updated_at: NOW,
    },
  ] as Row[],
  registrationCertificates: [
    {
      id: ID.registrationCertificate,
      certificate_no: 'CRT-DEMO-0001',
      application_id: ID.registrationApplicationTwo,
      application_no: 'REG-DEMO-0002',
      application_type: 'RENEWAL',
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      status: 'ISSUED',
      valid_from: '2026-12-12',
      valid_to: '2031-12-12',
      conditions: 'بيانات اصطناعية للعرض فقط',
      issued_at: NOW,
    },
  ] as Row[],
  registrationDocuments: [
    {
      id: ID.registrationDocument,
      application_id: ID.registrationApplication,
      application_no: 'REG-DEMO-0001',
      document_id: ID.document,
      document_title: 'ملف فني تجريبي (بيانات اصطناعية)',
      document_type_code: 'PRODUCT_DOSSIER',
      document_no: 'DOSSIER-DEMO-0001',
      verification_status: 'PENDING',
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

function findImportRequest(requestId: string): Row {
  return (
    state.importRequests.find((r) => r['id'] === requestId) ??
    state.importRequests[0]
  );
}

function findRegistrationApplication(applicationId: string): Row {
  return (
    state.registrationApplications.find((r) => r['id'] === applicationId) ??
    state.registrationApplications[0]
  );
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
  if (method === 'GET' && path === '/inventory/locations') {
    return state.inventoryLocations;
  }
  if (method === 'POST' && path === '/inventory/locations') {
    const location = {
      id: `loc-${Date.now()}`,
      location_code: bodyObj['locationCode'] ?? 'LOC-DEMO-NEW',
      name_ar: bodyObj['nameAr'] ?? 'موقع تجريبي',
      location_type: bodyObj['locationType'] ?? 'OTHER',
      parent_location_id: bodyObj['parentLocationId'] ?? null,
      is_active: true,
    };
    state.inventoryLocations = [location, ...state.inventoryLocations];
    return { locationId: location.id };
  }
  if (method === 'GET' && path === '/inventory/lots') {
    return state.inventoryLots;
  }
  if (method === 'POST' && path === '/inventory/lots') {
    const lot = {
      id: `lot-${Date.now()}`,
      lot_number: bodyObj['lotNumber'] ?? 'LOT-DEMO-NEW',
      presentation_id: bodyObj['presentationId'] ?? ID.product,
      product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      manufacture_date: bodyObj['manufactureDate'] ?? null,
      expiry_date: bodyObj['expiryDate'] ?? null,
    };
    state.inventoryLots = [lot, ...state.inventoryLots];
    return { lotId: lot.id };
  }
  const lotTrace = path.match(/^\/inventory\/lots\/([^/]+)\/trace$/);
  if (method === 'GET' && lotTrace) {
    const lot =
      state.inventoryLots.find((l) => l['id'] === lotTrace[1]) ??
      state.inventoryLots[0];
    return {
      ...lot,
      accounts: state.accounts.filter((a) => a['lot_id'] === lot['id']),
      ledger: state.inventoryLedger.filter((l) => l['lot_id'] === lot['id']),
      holds: state.holds.filter((h) => h['lot_id'] === lot['id']),
      quarantines: state.quarantines.filter((q) => q['lot_id'] === lot['id']),
    };
  }
  if (method === 'GET' && path === '/inventory/ledger') {
    return state.inventoryLedger;
  }
  if (method === 'POST' && path === '/inventory/receipts') {
    return { transactionId: `txn-${Date.now()}`, status: 'POSTED' };
  }
  if (method === 'POST' && path === '/inventory/issues') {
    return { transactionId: `txn-${Date.now()}`, status: 'ISSUED' };
  }
  if (method === 'POST' && path === '/inventory/transfers') {
    return { transactionId: `txn-${Date.now()}`, status: 'TRANSFERRED' };
  }
  if (method === 'POST' && path === '/inventory/adjustments') {
    return { transactionId: `txn-${Date.now()}`, status: 'ADJUSTED' };
  }
  if (method === 'GET' && path === '/inventory/holds') {
    return state.holds;
  }
  if (method === 'POST' && path === '/inventory/holds') {
    const hold = {
      id: `hold-${Date.now()}`,
      hold_no: bodyObj['holdNo'] ?? 'HLD-DEMO-NEW',
      lot_id: bodyObj['lotId'] ?? ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: bodyObj['locationId'] ?? ID.location,
      location_code: 'LOC-DEMO-WH',
      quantity: bodyObj['quantity'] ?? '0.000',
      released_quantity: '0.000',
      remaining_quantity: bodyObj['quantity'] ?? '0.000',
      hold_reason: bodyObj['reason'] ?? '',
      reason_code: bodyObj['reasonCode'] ?? null,
      legal_reference: bodyObj['legalReference'] ?? null,
      scope_type: bodyObj['scopeType'] ?? 'QUANTITY',
      status: 'PENDING_APPROVAL',
      created_at: NOW,
    };
    state.holds = [hold, ...state.holds];
    return { holdId: hold.id, status: 'PENDING_APPROVAL' };
  }
  const holdItem = path.match(/^\/inventory\/holds\/([^/]+)$/);
  if (method === 'GET' && holdItem) {
    const hold =
      state.holds.find((h) => h['id'] === holdItem[1]) ?? state.holds[0];
    return {
      ...hold,
      events: [
        {
          id: `evt-${String(hold['id'])}`,
          hold_id: hold['id'],
          event_type: 'REQUESTED',
          quantity: hold['quantity'],
          reason: hold['hold_reason'],
          occurred_at: NOW,
        },
      ],
    };
  }
  const holdApprove = path.match(/^\/inventory\/holds\/([^/]+)\/approve$/);
  if (method === 'POST' && holdApprove) {
    const hold = state.holds.find((h) => h['id'] === holdApprove[1]);
    if (hold) hold['status'] = 'ACTIVE';
    return { holdId: holdApprove[1], status: 'ACTIVE' };
  }
  const holdReject = path.match(/^\/inventory\/holds\/([^/]+)\/reject$/);
  if (method === 'POST' && holdReject) {
    const hold = state.holds.find((h) => h['id'] === holdReject[1]);
    if (hold) hold['status'] = 'REJECTED';
    return { holdId: holdReject[1], status: 'REJECTED' };
  }
  const holdFullRelease = path.match(/^\/inventory\/holds\/([^/]+)\/release$/);
  if (method === 'POST' && holdFullRelease) {
    const hold = state.holds.find((h) => h['id'] === holdFullRelease[1]);
    if (hold) {
      hold['status'] = 'RELEASED';
      hold['released_quantity'] = hold['quantity'];
      hold['remaining_quantity'] = '0.000';
    }
    return { transactionId: `txn-${Date.now()}`, holdId: holdFullRelease[1], status: 'RELEASED' };
  }
  const partialRelease = path.match(/^\/inventory\/holds\/([^/]+)\/partial-release$/);
  if (method === 'POST' && partialRelease) {
    const hold = state.holds.find((h) => h['id'] === partialRelease[1]);
    if (hold) hold['status'] = 'PARTIALLY_RELEASED';
    return { transactionId: `txn-${Date.now()}`, holdId: partialRelease[1] };
  }
  if (method === 'GET' && path === '/inventory/quarantines') {
    return state.quarantines;
  }
  if (method === 'POST' && path === '/inventory/quarantines') {
    const record = {
      id: `qua-${Date.now()}`,
      quarantine_no: `QUA-DEMO-${String(state.quarantines.length + 1).padStart(4, '0')}`,
      lot_id: bodyObj['lotId'] ?? ID.lot,
      lot_number: 'LOT-DEMO-001',
      location_id: bodyObj['locationId'] ?? ID.location,
      location_code: 'LOC-DEMO-WH',
      quantity: bodyObj['quantity'] ?? '0.000',
      released_quantity: '0.000',
      remaining_quantity: bodyObj['quantity'] ?? '0.000',
      status: 'ACTIVE',
      reason: bodyObj['reason'] ?? '',
      legal_reference: bodyObj['legalReference'] ?? null,
      created_at: NOW,
    };
    state.quarantines = [record, ...state.quarantines];
    return { quarantineId: record.id, status: 'ACTIVE' };
  }
  const quarantineRelease = path.match(
    /^\/inventory\/quarantines\/([^/]+)\/release$/,
  );
  if (method === 'POST' && quarantineRelease) {
    const record = state.quarantines.find((q) => q['id'] === quarantineRelease[1]);
    if (record) record['status'] = 'RELEASED';
    return { transactionId: `txn-${Date.now()}`, quarantineId: quarantineRelease[1] };
  }
  if (method === 'GET' && path === '/inventory/stock-counts') {
    return state.stockCounts;
  }
  if (method === 'POST' && path === '/inventory/stock-counts') {
    const count = {
      id: `cnt-${Date.now()}`,
      count_no: bodyObj['countNo'] ?? 'CNT-DEMO-NEW',
      location_id: bodyObj['locationId'] ?? ID.location,
      location_code: 'LOC-DEMO-WH',
      status: 'DRAFT',
      created_at: NOW,
    };
    state.stockCounts = [count, ...state.stockCounts];
    return { stockCountId: count.id, countNo: count.count_no, status: 'DRAFT' };
  }
  const stockCountItem = path.match(/^\/inventory\/stock-counts\/([^/]+)$/);
  if (method === 'GET' && stockCountItem) {
    const count =
      state.stockCounts.find((c) => c['id'] === stockCountItem[1]) ??
      state.stockCounts[0];
    return {
      ...count,
      lines: [
        {
          id: 'cnt-line-demo-1',
          stock_count_id: count['id'],
          lot_id: ID.lot,
          lot_number: 'LOT-DEMO-001',
          product_name: 'باراسيتامول 500 ملغ — بيانات اصطناعية',
          system_quantity: '1200.000',
          counted_quantity: null,
          variance_quantity: null,
        },
      ],
    };
  }
  const stockCountLine = path.match(
    /^\/inventory\/stock-counts\/([^/]+)\/lines$/,
  );
  if (method === 'POST' && stockCountLine) {
    return {
      lineId: `cnt-line-${Date.now()}`,
      stockCountId: stockCountLine[1],
      lotId: bodyObj['lotId'] ?? ID.lot,
      countedQuantity: bodyObj['countedQuantity'] ?? '0',
    };
  }
  const stockCountReview = path.match(
    /^\/inventory\/stock-counts\/([^/]+)\/review$/,
  );
  if (method === 'POST' && stockCountReview) {
    const count = state.stockCounts.find((c) => c['id'] === stockCountReview[1]);
    if (count) count['status'] = 'REVIEWED';
    return { stockCountId: stockCountReview[1], status: 'REVIEWED' };
  }
  const stockCountApply = path.match(
    /^\/inventory\/stock-counts\/([^/]+)\/apply$/,
  );
  if (method === 'POST' && stockCountApply) {
    const count = state.stockCounts.find((c) => c['id'] === stockCountApply[1]);
    if (count) count['status'] = 'CLOSED';
    return { stockCountId: stockCountApply[1], status: 'CLOSED' };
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

  // Import / Export.
  if (method === 'GET' && path === '/import/summary') {
    const counts: Row[] = [];
    state.importRequests.forEach((request) => {
      const key = `${String(request['direction'])}|${String(request['status'])}`;
      const found = counts.find((c) => c['key'] === key);
      if (found) {
        found['count'] = Number(found['count'] ?? 0) + 1;
      } else {
        counts.push({
          key,
          direction: request['direction'],
          status: request['status'],
          count: 1,
        });
      }
    });
    return counts;
  }
  if (method === 'GET' && path === '/import/requests') {
    return state.importRequests;
  }
  if (method === 'POST' && path === '/import/requests') {
    const direction = String(bodyObj['direction'] ?? 'IMPORT');
    const request = {
      id: `imp-${Date.now()}`,
      request_no: `${direction === 'EXPORT' ? 'EXP' : 'IMP'}-DEMO-${String(
        state.importRequests.length + 1,
      ).padStart(4, '0')}`,
      direction,
      request_type: bodyObj['requestType'] ?? 'STANDARD',
      importer_id: bodyObj['importerId'] ?? ID.importer,
      importer_name: 'مستورد تجريبي (بيانات اصطناعية)',
      local_license_no: 'LIC-DEMO-001',
      origin_country_code: bodyObj['originCountryCode'] ?? null,
      supplier_name: bodyObj['supplierName'] ?? null,
      invoice_no: bodyObj['invoiceNo'] ?? null,
      invoice_date: bodyObj['invoiceDate'] ?? null,
      currency: bodyObj['currency'] ?? null,
      total_value: bodyObj['totalValue'] ?? null,
      port_of_entry: bodyObj['portOfEntry'] ?? null,
      expected_arrival_date: bodyObj['expectedArrivalDate'] ?? null,
      justification: bodyObj['justification'] ?? null,
      status: 'DRAFT',
      created_at: NOW,
      updated_at: NOW,
    };
    state.importRequests = [request, ...state.importRequests];
    return {
      requestId: request.id,
      requestNo: request.request_no,
      status: 'DRAFT',
      replayed: false,
    };
  }
  const importRequestItem = path.match(/^\/import\/requests\/([^/]+)$/);
  if (method === 'GET' && importRequestItem) {
    const request = findImportRequest(importRequestItem[1]);
    return {
      ...request,
      permits: state.importPermits.filter(
        (p) => p['request_id'] === request['id'],
      ),
      shipment_documents: state.importDocuments.filter(
        (d) => d['request_id'] === request['id'],
      ),
      customs_declarations: [],
      arrivals: [],
      consignment_inspections: [],
      quantity_reconciliations: [],
      regulatory_releases: [],
      history: [
        {
          id: `hist-${String(request['id'])}`,
          entity_type: 'REQUEST',
          action: 'CREATE',
          from_status: null,
          to_status: 'DRAFT',
          occurred_at: NOW,
        },
      ],
    };
  }
  if (method === 'PATCH' && importRequestItem) {
    const request = findImportRequest(importRequestItem[1]);
    [
      'supplierName',
      'invoiceNo',
      'invoiceDate',
      'currency',
      'totalValue',
      'portOfEntry',
      'expectedArrivalDate',
      'justification',
    ].forEach((field) => {
      if (bodyObj[field] !== undefined) {
        const column: Record<string, string> = {
          supplierName: 'supplier_name',
          invoiceNo: 'invoice_no',
          invoiceDate: 'invoice_date',
          currency: 'currency',
          totalValue: 'total_value',
          portOfEntry: 'port_of_entry',
          expectedArrivalDate: 'expected_arrival_date',
          justification: 'justification',
        };
        request[column[field]] = bodyObj[field];
      }
    });
    request['updated_at'] = NOW;
    return { requestId: request['id'], status: request['status'], replayed: false };
  }
  if (method === 'DELETE' && importRequestItem) {
    const request = findImportRequest(importRequestItem[1]);
    state.importRequests = state.importRequests.filter(
      (r) => r['id'] !== request['id'],
    );
    return { requestId: request['id'], status: request['status'], replayed: false };
  }
  const importAction = path.match(
    /^\/import\/requests\/([^/]+)\/(submit|review|approve|reject|cancel|close)$/,
  );
  if (method === 'POST' && importAction) {
    const request = findImportRequest(importAction[1]);
    const action = importAction[2];
    const nextStatus: Record<string, string> = {
      submit: 'SUBMITTED',
      review: bodyObj['decision'] === 'RETURN' ? 'DRAFT' : 'UNDER_REVIEW',
      approve: 'APPROVED',
      reject: 'REJECTED',
      cancel: 'CANCELLED',
      close: 'CLOSED',
    };
    request['status'] = nextStatus[action] ?? request['status'];
    request['updated_at'] = NOW;
    return { requestId: request['id'], status: request['status'], replayed: false };
  }
  const importPermitIssue = path.match(/^\/import\/requests\/([^/]+)\/permits$/);
  if (method === 'POST' && importPermitIssue) {
    const request = findImportRequest(importPermitIssue[1]);
    const permit = {
      id: `prm-${Date.now()}`,
      permit_no: `PRM-DEMO-${String(state.importPermits.length + 1).padStart(4, '0')}`,
      request_id: request['id'],
      request_no: request['request_no'],
      direction: request['direction'],
      permit_type:
        bodyObj['permitType'] ??
        (request['direction'] === 'EXPORT' ? 'EXPORT_PERMIT' : 'IMPORT_PERMIT'),
      status: 'ISSUED',
      valid_from: bodyObj['validFrom'] ?? null,
      valid_to: bodyObj['validTo'] ?? null,
      conditions: bodyObj['conditions'] ?? null,
      issued_at: NOW,
    };
    state.importPermits = [permit, ...state.importPermits];
    request['status'] = 'PERMIT_ISSUED';
    return {
      permitId: permit.id,
      permitNo: permit.permit_no,
      status: 'ISSUED',
      replayed: false,
    };
  }
  const importDocumentAdd = path.match(
    /^\/import\/requests\/([^/]+)\/documents$/,
  );
  if (method === 'POST' && importDocumentAdd) {
    const request = findImportRequest(importDocumentAdd[1]);
    const document = {
      id: `imdoc-${Date.now()}`,
      request_id: request['id'],
      request_no: request['request_no'],
      document_id: bodyObj['documentId'] ?? ID.document,
      document_title: bodyObj['title'] ?? 'مستند شحنة تجريبي',
      document_type_code: bodyObj['documentTypeCode'] ?? 'COMMERCIAL_INVOICE',
      document_no: bodyObj['documentNo'] ?? 'DOC-DEMO-NEW',
      verification_status: 'PENDING',
      created_at: NOW,
    };
    state.importDocuments = [document, ...state.importDocuments];
    return {
      shipmentDocumentId: document.id,
      documentId: document.document_id,
      status: 'PENDING',
      replayed: false,
    };
  }
  const importCustoms = path.match(
    /^\/import\/requests\/([^/]+)\/customs-declarations$/,
  );
  if (method === 'POST' && importCustoms) {
    return {
      customsDeclarationId: `cus-${Date.now()}`,
      status: 'SUBMITTED',
      replayed: false,
    };
  }
  const importArrival = path.match(/^\/import\/requests\/([^/]+)\/arrivals$/);
  if (method === 'POST' && importArrival) {
    const request = findImportRequest(importArrival[1]);
    request['status'] = 'ARRIVED';
    return { arrivalId: `arr-${Date.now()}`, status: 'ARRIVED', replayed: false };
  }
  const importInspection = path.match(
    /^\/import\/requests\/([^/]+)\/inspections$/,
  );
  if (method === 'POST' && importInspection) {
    const request = findImportRequest(importInspection[1]);
    request['status'] = 'INSPECTED';
    return {
      consignmentInspectionId: `cins-${Date.now()}`,
      outcome: bodyObj['outcome'] ?? 'PASSED',
      replayed: false,
    };
  }
  const importReconciliation = path.match(
    /^\/import\/requests\/([^/]+)\/reconciliations$/,
  );
  if (method === 'POST' && importReconciliation) {
    const declared = Number(bodyObj['declaredQuantity'] ?? 0);
    const arrived = Number(bodyObj['arrivedQuantity'] ?? 0);
    return {
      reconciliationId: `rec-${Date.now()}`,
      differenceQuantity: (arrived - declared).toFixed(3),
      status: declared === arrived ? 'BALANCED' : 'DISCREPANCY',
      replayed: false,
    };
  }
  const importRelease = path.match(/^\/import\/requests\/([^/]+)\/releases$/);
  if (method === 'POST' && importRelease) {
    const request = findImportRequest(importRelease[1]);
    const decision = String(bodyObj['decision'] ?? 'APPROVED');
    request['status'] = decision === 'REJECTED' ? 'REJECTED' : 'RELEASED';
    return {
      regulatoryReleaseId: `rel-${Date.now()}`,
      status: decision === 'REJECTED' ? 'REJECTED' : 'ACTIVE',
      replayed: false,
    };
  }
  if (method === 'GET' && path === '/import/permits') return state.importPermits;
  const importPermitRevoke = path.match(/^\/import\/permits\/([^/]+)\/revoke$/);
  if (method === 'POST' && importPermitRevoke) {
    const permit = state.importPermits.find(
      (p) => p['id'] === importPermitRevoke[1],
    );
    if (permit) permit['status'] = 'REVOKED';
    return {
      permitId: importPermitRevoke[1],
      status: 'REVOKED',
      replayed: false,
    };
  }
  if (method === 'GET' && path === '/import/documents') {
    return state.importDocuments;
  }
  const importDocumentVerify = path.match(
    /^\/import\/documents\/([^/]+)\/verify$/,
  );
  if (method === 'POST' && importDocumentVerify) {
    const document = state.importDocuments.find(
      (d) => d['id'] === importDocumentVerify[1],
    );
    if (document) {
      document['verification_status'] = bodyObj['decision'] ?? 'VERIFIED';
    }
    return {
      shipmentDocumentId: importDocumentVerify[1],
      status: bodyObj['decision'] ?? 'VERIFIED',
      replayed: false,
    };
  }

  // Registration.
  if (method === 'GET' && path === '/registration/summary') {
    const counts: Row[] = [];
    state.registrationApplications.forEach((application) => {
      const key = `${String(application['application_type'])}|${String(
        application['status'],
      )}`;
      const found = counts.find((c) => c['key'] === key);
      if (found) {
        found['count'] = Number(found['count'] ?? 0) + 1;
      } else {
        counts.push({
          key,
          application_type: application['application_type'],
          status: application['status'],
          count: 1,
        });
      }
    });
    return counts;
  }
  if (method === 'GET' && path === '/registration/applications') {
    return state.registrationApplications;
  }
  if (method === 'POST' && path === '/registration/applications') {
    const product = state.products.find(
      (p) => p['id'] === bodyObj['productId'],
    );
    const application = {
      id: `reg-${Date.now()}`,
      application_no: `REG-DEMO-${String(
        state.registrationApplications.length + 1,
      ).padStart(4, '0')}`,
      application_type: bodyObj['applicationType'] ?? 'NEW',
      priority: bodyObj['priority'] ?? 'NORMAL',
      product_id: bodyObj['productId'] ?? ID.product,
      product_name: product?.['trade_name'] ?? 'باراسيتامول 500 ملغ — بيانات اصطناعية',
      mah_name: bodyObj['mahName'] ?? null,
      applicant_name: bodyObj['applicantName'] ?? null,
      previous_application_id: bodyObj['previousApplicationId'] ?? null,
      requested_validity_years: bodyObj['requestedValidityYears'] ?? null,
      justification: bodyObj['justification'] ?? null,
      status: 'DRAFT',
      created_at: NOW,
      updated_at: NOW,
    };
    state.registrationApplications = [application, ...state.registrationApplications];
    return {
      applicationId: application.id,
      applicationNo: application.application_no,
      status: 'DRAFT',
      replayed: false,
    };
  }
  const registrationApplicationItem = path.match(
    /^\/registration\/applications\/([^/]+)$/,
  );
  if (method === 'GET' && registrationApplicationItem) {
    const application = findRegistrationApplication(registrationApplicationItem[1]);
    return {
      ...application,
      application_documents: state.registrationDocuments.filter(
        (d) => d['application_id'] === application['id'],
      ),
      technical_reviews: [],
      decisions: [],
      certificates: state.registrationCertificates.filter(
        (c) => c['application_id'] === application['id'],
      ),
      history: [
        {
          id: `hist-${String(application['id'])}`,
          entity_type: 'APPLICATION',
          action: 'CREATE',
          from_status: null,
          to_status: 'DRAFT',
          occurred_at: NOW,
        },
      ],
    };
  }
  if (method === 'PATCH' && registrationApplicationItem) {
    const application = findRegistrationApplication(registrationApplicationItem[1]);
    [
      'priority',
      'mahName',
      'applicantName',
      'requestedValidityYears',
      'justification',
    ].forEach((field) => {
      if (bodyObj[field] !== undefined) {
        const column: Record<string, string> = {
          priority: 'priority',
          mahName: 'mah_name',
          applicantName: 'applicant_name',
          requestedValidityYears: 'requested_validity_years',
          justification: 'justification',
        };
        application[column[field]] = bodyObj[field];
      }
    });
    application['updated_at'] = NOW;
    return {
      applicationId: application['id'],
      status: application['status'],
      replayed: false,
    };
  }
  if (method === 'DELETE' && registrationApplicationItem) {
    const application = findRegistrationApplication(registrationApplicationItem[1]);
    state.registrationApplications = state.registrationApplications.filter(
      (r) => r['id'] !== application['id'],
    );
    return {
      applicationId: application['id'],
      status: application['status'],
      replayed: false,
    };
  }
  const registrationAction = path.match(
    /^\/registration\/applications\/([^/]+)\/(submit|review|approve|reject|cancel|close)$/,
  );
  if (method === 'POST' && registrationAction) {
    const application = findRegistrationApplication(registrationAction[1]);
    const action = registrationAction[2];
    const nextStatus: Record<string, string> = {
      submit: 'SUBMITTED',
      review: bodyObj['decision'] === 'RETURN' ? 'DRAFT' : 'UNDER_REVIEW',
      approve: 'APPROVED',
      reject: 'REJECTED',
      cancel: 'CANCELLED',
      close: 'CLOSED',
    };
    application['status'] = nextStatus[action] ?? application['status'];
    application['updated_at'] = NOW;
    const result: Row = {
      applicationId: application['id'],
      status: application['status'],
      replayed: false,
    };
    if (action === 'approve' || action === 'reject') {
      result['decisionId'] = `dec-${Date.now()}`;
    }
    return result;
  }
  const registrationCertificateIssue = path.match(
    /^\/registration\/applications\/([^/]+)\/certificates$/,
  );
  if (method === 'POST' && registrationCertificateIssue) {
    const application = findRegistrationApplication(registrationCertificateIssue[1]);
    const certificate = {
      id: `crt-${Date.now()}`,
      certificate_no: `CRT-DEMO-${String(
        state.registrationCertificates.length + 1,
      ).padStart(4, '0')}`,
      application_id: application['id'],
      application_no: application['application_no'],
      application_type: application['application_type'],
      product_name: application['product_name'],
      status: 'ISSUED',
      valid_from: bodyObj['validFrom'] ?? null,
      valid_to: bodyObj['validTo'] ?? null,
      conditions: bodyObj['conditions'] ?? null,
      issued_at: NOW,
    };
    state.registrationCertificates = [certificate, ...state.registrationCertificates];
    application['status'] = 'REGISTERED';
    return {
      certificateId: certificate.id,
      certificateNo: certificate.certificate_no,
      status: 'ISSUED',
      replayed: false,
    };
  }
  const registrationDocumentAdd = path.match(
    /^\/registration\/applications\/([^/]+)\/documents$/,
  );
  if (method === 'POST' && registrationDocumentAdd) {
    const application = findRegistrationApplication(registrationDocumentAdd[1]);
    const document = {
      id: `rdoc-${Date.now()}`,
      application_id: application['id'],
      application_no: application['application_no'],
      document_id: bodyObj['documentId'] ?? ID.document,
      document_title: bodyObj['title'] ?? 'مستند تسجيل تجريبي',
      document_type_code: bodyObj['documentTypeCode'] ?? 'PRODUCT_DOSSIER',
      document_no: bodyObj['documentNo'] ?? 'DOC-DEMO-NEW',
      verification_status: 'PENDING',
      created_at: NOW,
    };
    state.registrationDocuments = [document, ...state.registrationDocuments];
    return {
      applicationDocumentId: document.id,
      documentId: document.document_id,
      status: 'PENDING',
      replayed: false,
    };
  }
  const registrationTechnicalReview = path.match(
    /^\/registration\/applications\/([^/]+)\/technical-reviews$/,
  );
  if (method === 'POST' && registrationTechnicalReview) {
    return {
      technicalReviewId: `trev-${Date.now()}`,
      outcome: bodyObj['outcome'] ?? 'RECOMMENDED',
      replayed: false,
    };
  }
  if (method === 'GET' && path === '/registration/certificates') {
    return state.registrationCertificates;
  }
  const registrationCertificateRevoke = path.match(
    /^\/registration\/certificates\/([^/]+)\/revoke$/,
  );
  if (method === 'POST' && registrationCertificateRevoke) {
    const certificate = state.registrationCertificates.find(
      (c) => c['id'] === registrationCertificateRevoke[1],
    );
    if (certificate) certificate['status'] = 'REVOKED';
    return {
      certificateId: registrationCertificateRevoke[1],
      status: 'REVOKED',
      replayed: false,
    };
  }
  if (method === 'GET' && path === '/registration/documents') {
    return state.registrationDocuments;
  }
  const registrationDocumentVerify = path.match(
    /^\/registration\/documents\/([^/]+)\/verify$/,
  );
  if (method === 'POST' && registrationDocumentVerify) {
    const document = state.registrationDocuments.find(
      (d) => d['id'] === registrationDocumentVerify[1],
    );
    if (document) {
      document['verification_status'] = bodyObj['decision'] ?? 'VERIFIED';
    }
    return {
      applicationDocumentId: registrationDocumentVerify[1],
      status: bodyObj['decision'] ?? 'VERIFIED',
      replayed: false,
    };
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
