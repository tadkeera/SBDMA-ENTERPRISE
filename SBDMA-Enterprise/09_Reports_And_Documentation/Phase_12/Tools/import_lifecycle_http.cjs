// SBDMA Phase 12 - Import/Export HTTP lifecycle evidence.
//
// Runs against the isolated local test database (sbdma_test) and the local
// backend. Provisions synthetic users, executes the full import lifecycle over
// HTTP, proves authorization/SoD/idempotency behaviour, then disables the
// synthetic users. Passwords and tokens are never printed or written.
//
// Usage:
//   $env:P12_DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:55432/sbdma_test'
//   node import_lifecycle_http.cjs
const path = require('node:path');
const crypto = require('node:crypto');

const backendDir = path.resolve(
  __dirname,
  '../../../04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0',
);
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
const {
  PasswordHasher,
} = require(path.join(backendDir, 'dist', 'common', 'identity', 'password-hasher.js'));

const API = process.env.P12_API_BASE ?? 'http://127.0.0.1:3000/api/v1';
const IMPORTER_ID = '389fac02-c8e4-4676-b21e-78567878dc4e';

let passCount = 0;
let failCount = 0;
const failures = [];

function log(line = '') {
  console.log(line);
}

function check(label, condition, detail = '') {
  if (condition) {
    passCount += 1;
    log(`PASS ${label}${detail ? ` [${detail}]` : ''}`);
  } else {
    failCount += 1;
    failures.push(`${label}${detail ? ` [${detail}]` : ''}`);
    log(`FAIL ${label}${detail ? ` [${detail}]` : ''}`);
  }
}

function codeOf(body) {
  return body?.error?.code ?? body?.code ?? '';
}

function statusOf(res) {
  return res.status;
}

async function http(method, route, options = {}) {
  const headers = { 'content-type': 'application/json' };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  headers['x-request-id'] = crypto.randomUUID();
  const res = await fetch(`${API}${route}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let body = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

function expectStatus(label, res, expected) {
  const ok = res.status === expected;
  check(label, ok, `HTTP ${res.status}${ok ? '' : ` expected ${expected} code=${codeOf(res.body)}`}`);
  return ok;
}

function expectCode(label, res, expectedStatus, expectedCode) {
  const ok = res.status === expectedStatus && codeOf(res.body) === expectedCode;
  check(
    label,
    ok,
    `HTTP ${res.status} code=${codeOf(res.body) || '-'}${ok ? '' : ` expected ${expectedStatus}/${expectedCode}`}`,
  );
  return ok;
}

async function login(username, password) {
  const res = await http('POST', '/auth/login', { body: { username, password } });
  if (res.status !== 201 || res.body?.status !== 'SUCCESS' || !res.body?.accessToken) {
    throw new Error(`login failed for ${username}: HTTP ${res.status} code=${codeOf(res.body)}`);
  }
  return { token: res.body.accessToken, userId: res.body.userId };
}

async function main() {
  const connectionString = process.env.P12_DATABASE_URL;
  if (!connectionString) throw new Error('P12_DATABASE_URL missing');
  const db = new Client({ connectionString });
  await db.connect();

  const suffix = crypto.randomBytes(3).toString('hex');
  const password = `P12!${crypto.randomBytes(9).toString('base64url')}aA1`;
  const hasher = new PasswordHasher();
  const passwordHash = await hasher.hash(password);

  const roles = new Map(
    (
      await db.query(
        "SELECT id, role_code FROM core.roles WHERE role_code IN ('IMPORT_OFFICER','SECTION_HEAD','DEPT_DIRECTOR','SYS_ADMIN')",
      )
    ).rows.map((row) => [row.role_code, row.id]),
  );
  for (const code of ['IMPORT_OFFICER', 'SECTION_HEAD', 'DEPT_DIRECTOR', 'SYS_ADMIN']) {
    if (!roles.has(code)) throw new Error(`missing role ${code}`);
  }

  const users = {};

  async function provision(username, displayName, roleCodes) {
    const employeeNo = `P12-${username.toUpperCase()}`;
    const staff = await db.query(
      `INSERT INTO core.staff(employee_no, full_name_ar, full_name_en, job_title, is_active)
       VALUES ($1,$2,$2,$3,true)
       ON CONFLICT (employee_no) DO UPDATE SET is_active = true
       RETURNING id`,
      [employeeNo, displayName, `Phase 12 evidence ${username}`],
    );
    const staffId = staff.rows[0].id;
    const user = await db.query(
      `INSERT INTO core.app_users(
         username, display_name, staff_id, password_hash, must_change_password,
         account_status, is_active, failed_login_count, locked_until)
       VALUES ($1,$2,$3,$4,false,'ACTIVE',true,0,NULL)
       ON CONFLICT (username) DO UPDATE
         SET display_name = EXCLUDED.display_name,
             staff_id = EXCLUDED.staff_id,
             password_hash = EXCLUDED.password_hash,
             must_change_password = false,
             account_status = 'ACTIVE',
             is_active = true,
             failed_login_count = 0,
             locked_until = NULL
       RETURNING id`,
      [username, displayName, staffId, passwordHash],
    );
    const userId = user.rows[0].id;
    await db.query(
      'UPDATE core.user_roles SET revoked_at = clock_timestamp() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
    for (const roleCode of roleCodes) {
      await db.query(
        'INSERT INTO core.user_roles(user_id, role_id, grant_reason) VALUES ($1,$2,$3)',
        [userId, roles.get(roleCode), 'Phase 12 HTTP evidence (synthetic, temporary)'],
      );
    }
    return userId;
  }

  try {
    users.creator = await provision(`phase12_creator_${suffix}`, 'Phase 12 Creator', ['IMPORT_OFFICER']);
    users.reviewer = await provision(`phase12_reviewer_${suffix}`, 'Phase 12 Reviewer', ['SECTION_HEAD']);
    users.approver = await provision(`phase12_approver_${suffix}`, 'Phase 12 Approver', ['DEPT_DIRECTOR']);
    users.sod = await provision(`phase12_sod_${suffix}`, 'Phase 12 SoD Probe', [
      'IMPORT_OFFICER',
      'SECTION_HEAD',
      'DEPT_DIRECTOR',
    ]);
    users.admin = await provision(`phase12_admin_${suffix}`, 'Phase 12 Sys Admin', ['SYS_ADMIN']);

    const sessions = {};
    for (const [key, username] of Object.entries({
      creator: `phase12_creator_${suffix}`,
      reviewer: `phase12_reviewer_${suffix}`,
      approver: `phase12_approver_${suffix}`,
      sod: `phase12_sod_${suffix}`,
      admin: `phase12_admin_${suffix}`,
    })) {
      sessions[key] = await login(username, password);
    }
    check('provisioned 5 synthetic users and logged in', true, `suffix=${suffix}`);

    // 1. Authentication and summary route.
    const unauth = await http('GET', '/import/summary');
    expectStatus('unauthenticated summary is rejected', unauth, 401);

    const summaryBefore = await http('GET', '/import/summary', { token: sessions.creator.token });
    expectStatus('import summary is reachable after login', summaryBefore, 200);

    // 2. Create with idempotency replay.
    const createKey = crypto.randomUUID();
    const createBody = {
      direction: 'IMPORT',
      importerId: IMPORTER_ID,
      requestType: 'STANDARD',
      originCountryCode: 'IND',
      supplierName: 'Phase 12 Evidence Supplier',
      invoiceNo: `INV-P12-${suffix}`,
      invoiceDate: '2026-12-01',
      currency: 'USD',
      totalValue: 125000,
      portOfEntry: 'ADEN',
      expectedArrivalDate: '2026-12-20',
      justification: 'Phase 12 HTTP lifecycle evidence run',
    };
    const created = await http('POST', '/import/requests', {
      token: sessions.creator.token,
      idempotencyKey: createKey,
      body: createBody,
    });
    expectStatus('create import request', created, 201);
    const requestId = created.body?.requestId;
    const requestNo = created.body?.requestNo;
    check('created request is DRAFT', created.body?.status === 'DRAFT', created.body?.status ?? '-');
    check('created request has an identifier', Boolean(requestId), requestNo ?? '-');

    const replay = await http('POST', '/import/requests', {
      token: sessions.creator.token,
      idempotencyKey: createKey,
      body: createBody,
    });
    expectStatus('idempotent create replay accepted', replay, 201);
    check(
      'idempotent replay returns the same request',
      replay.body?.requestId === requestId && replay.body?.replayed === true,
      `replayed=${replay.body?.replayed}`,
    );

    // 3. Draft-only update.
    const updated = await http('PATCH', `/import/requests/${requestId}`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { portOfEntry: 'ADEN FREE ZONE', justification: 'Updated during Phase 12 evidence run' },
    });
    expectStatus('update draft request', updated, 200);

    // 4. Submit and separation of duties.
    const submitted = await http('POST', `/import/requests/${requestId}/submit`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Submitting for independent review' },
    });
    expectStatus('submit request', submitted, 201);
    check('submitted status is SUBMITTED', submitted.body?.status === 'SUBMITTED', submitted.body?.status ?? '-');

    const creatorReview = await http('POST', `/import/requests/${requestId}/review`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Creator must not review own request', decision: 'FORWARD' },
    });
    expectCode('creator cannot review (permission split)', creatorReview, 403, 'PERMISSION_DENIED');

    const reviewed = await http('POST', `/import/requests/${requestId}/review`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Independent review completed', decision: 'FORWARD' },
    });
    expectStatus('independent review forwards request', reviewed, 201);
    check('reviewed status is UNDER_REVIEW', reviewed.body?.status === 'UNDER_REVIEW', reviewed.body?.status ?? '-');

    const reviewerApprove = await http('POST', `/import/requests/${requestId}/approve`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Reviewer must not approve' },
    });
    expectCode('reviewer cannot approve (permission split)', reviewerApprove, 403, 'PERMISSION_DENIED');

    // 5. Approval + stale transition + permit.
    const approved = await http('POST', `/import/requests/${requestId}/approve`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Approved after independent review' },
    });
    expectStatus('approver approves request', approved, 201);
    check('approved status is APPROVED', approved.body?.status === 'APPROVED', approved.body?.status ?? '-');

    const secondApprove = await http('POST', `/import/requests/${requestId}/approve`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Second approval must be rejected' },
    });
    expectCode(
      'approving an already approved request is rejected',
      secondApprove,
      409,
      'IMPORT_REQUEST_NOT_APPROVABLE',
    );

    const permit = await http('POST', `/import/requests/${requestId}/permits`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        validFrom: '2026-12-12',
        validTo: '2027-06-12',
        conditions: 'Phase 12 evidence permit',
        permitType: 'IMPORT_PERMIT',
      },
    });
    expectStatus('issue import permit', permit, 201);
    const permitId = permit.body?.permitId;
    check('request status is PERMIT_ISSUED', permit.body?.status === 'ISSUED', permit.body?.status ?? '-');

    const duplicatePermit = await http('POST', `/import/requests/${requestId}/permits`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { validFrom: '2026-12-12', validTo: '2027-06-12' },
    });
    expectCode(
      'second permit cannot be issued while one is active',
      duplicatePermit,
      409,
      'IMPORT_REQUEST_NOT_PERMITTABLE',
    );

    // 6. Shipment document + verification.
    const document = await http('POST', `/import/requests/${requestId}/documents`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        permitId,
        documentTypeCode: 'COMMERCIAL_INVOICE',
        documentNo: `DOC-P12-${suffix}`,
        title: 'Phase 12 commercial invoice evidence',
        issuer: 'Phase 12 Evidence Supplier',
        issueDate: '2026-12-01',
      },
    });
    expectStatus('attach shipment document', document, 201);
    const shipmentDocumentId = document.body?.shipmentDocumentId;
    check('shipment document is PENDING', document.body?.status === 'PENDING', document.body?.status ?? '-');

    const creatorVerify = await http('POST', `/import/documents/${shipmentDocumentId}/verify`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { decision: 'VERIFIED', notes: 'Creator must not verify own document' },
    });
    expectCode('creator cannot verify shipment document', creatorVerify, 403, 'PERMISSION_DENIED');

    const verified = await http('POST', `/import/documents/${shipmentDocumentId}/verify`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { decision: 'VERIFIED', notes: 'Document checked against permit' },
    });
    expectStatus('reviewer verifies shipment document', verified, 201);
    check('shipment document is VERIFIED', verified.body?.status === 'VERIFIED', verified.body?.status ?? '-');

    // 7. Customs, arrival, inspection, reconciliation.
    const customs = await http('POST', `/import/requests/${requestId}/customs-declarations`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        declarationNo: `CUS-P12-${suffix}`,
        declarationDate: '2026-12-15',
        customsOffice: 'Aden Customs',
        declaredValue: 125000,
        currency: 'USD',
        notes: 'Phase 12 evidence declaration',
      },
    });
    expectStatus('record customs declaration', customs, 201);

    const arrival = await http('POST', `/import/requests/${requestId}/arrivals`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        arrivalNo: `ARR-P12-${suffix}`,
        arrivalDate: '2026-12-18',
        portOfEntry: 'ADEN',
        carrierName: 'Phase 12 Evidence Carrier',
        vehicleReference: 'P12-TRUCK-01',
        sealNo: `SEAL-${suffix}`,
        notes: 'Phase 12 evidence arrival',
      },
    });
    expectStatus('record consignment arrival', arrival, 201);
    check('arrival moves request to ARRIVED', arrival.body?.status === 'ARRIVED', arrival.body?.status ?? '-');

    const inspection = await http('POST', `/import/requests/${requestId}/inspections`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        outcome: 'PASSED',
        findings: 'Consignment matches declared documents',
        inspectionType: 'CONSIGNMENT',
      },
    });
    expectStatus('record consignment inspection', inspection, 201);
    check('inspection moves request to INSPECTED', inspection.body?.outcome === 'PASSED', inspection.body?.outcome ?? '-');

    const reconciliation = await http('POST', `/import/requests/${requestId}/reconciliations`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        declaredQuantity: 100,
        arrivedQuantity: 105.25,
        releasedQuantity: 0,
        unitCode: 'BOX',
        notes: 'Phase 12 quantity difference evidence',
      },
    });
    expectStatus('record quantity reconciliation', reconciliation, 201);
    check(
      'reconciliation computes +5.250 difference',
      String(reconciliation.body?.differenceQuantity) === '5.250' &&
        reconciliation.body?.status === 'DISCREPANCY',
      `diff=${reconciliation.body?.differenceQuantity} status=${reconciliation.body?.status}`,
    );

    // 8. Regulatory release and closure.
    const release = await http('POST', `/import/requests/${requestId}/releases`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { decision: 'APPROVED', conditions: 'Released after passed inspection', validUntil: '2027-06-12' },
    });
    expectStatus('record regulatory release', release, 201);
    check('release status is ACTIVE', release.body?.status === 'ACTIVE', release.body?.status ?? '-');

    const closed = await http('POST', `/import/requests/${requestId}/close`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Import lifecycle completed' },
    });
    expectStatus('close released request', closed, 201);
    check('final status is CLOSED', closed.body?.status === 'CLOSED', closed.body?.status ?? '-');

    // 9. Full file assertions.
    const file = await http('GET', `/import/requests/${requestId}`, { token: sessions.creator.token });
    expectStatus('read final request file', file, 200);
    check('request file status is CLOSED', file.body?.status === 'CLOSED', file.body?.status ?? '-');
    const counts = {
      permits: file.body?.permits?.length ?? 0,
      shipment_documents: file.body?.shipment_documents?.length ?? 0,
      customs_declarations: file.body?.customs_declarations?.length ?? 0,
      arrivals: file.body?.arrivals?.length ?? 0,
      consignment_inspections: file.body?.consignment_inspections?.length ?? 0,
      quantity_reconciliations: file.body?.quantity_reconciliations?.length ?? 0,
      regulatory_releases: file.body?.regulatory_releases?.length ?? 0,
      history: file.body?.history?.length ?? 0,
    };
    check(
      'request file contains one of each lifecycle record',
      counts.permits === 1 &&
        counts.shipment_documents === 1 &&
        counts.customs_declarations === 1 &&
        counts.arrivals === 1 &&
        counts.consignment_inspections === 1 &&
        counts.quantity_reconciliations === 1 &&
        counts.regulatory_releases === 1,
      JSON.stringify(counts),
    );
    check('append-only status history is present', counts.history >= 12, `history=${counts.history}`);

    // 10. Direct SoD probes using one user with all three roles.
    const sodCreate = await http('POST', '/import/requests', {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, invoiceNo: `INV-SOD1-${suffix}`, justification: 'SoD probe create/review' },
    });
    expectStatus('SoD probe creates request', sodCreate, 201);
    const sodRequestId = sodCreate.body?.requestId;
    const sodSubmit = await http('POST', `/import/requests/${sodRequestId}/submit`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe submit' },
    });
    expectStatus('SoD probe submits request', sodSubmit, 201);
    const sodSelfReview = await http('POST', `/import/requests/${sodRequestId}/review`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Same actor must not review own request', decision: 'FORWARD' },
    });
    expectCode('SoD blocks create/review by same actor', sodSelfReview, 403, 'SOD_POLICY_BLOCKED');
    const sodCancel = await http('POST', `/import/requests/${sodRequestId}/cancel`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe cleanup' },
    });
    expectStatus('SoD probe request cancelled', sodCancel, 201);

    const sod2Create = await http('POST', '/import/requests', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, invoiceNo: `INV-SOD2-${suffix}`, justification: 'SoD probe review/approve' },
    });
    expectStatus('second SoD probe creates request', sod2Create, 201);
    const sod2RequestId = sod2Create.body?.requestId;
    const sod2Submit = await http('POST', `/import/requests/${sod2RequestId}/submit`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Second SoD probe submit' },
    });
    expectStatus('second SoD probe submits request', sod2Submit, 201);
    const sod2Review = await http('POST', `/import/requests/${sod2RequestId}/review`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'SoD probe reviews another actor request', decision: 'FORWARD' },
    });
    expectStatus('SoD probe reviews request created by another actor', sod2Review, 201);
    const sodSelfApprove = await http('POST', `/import/requests/${sod2RequestId}/approve`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Same actor must not approve after reviewing' },
    });
    expectCode('SoD blocks review/approve by same actor', sodSelfApprove, 403, 'SOD_POLICY_BLOCKED');
    const sod2Reject = await http('POST', `/import/requests/${sod2RequestId}/reject`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe rejected by independent approver' },
    });
    expectStatus('independent approver rejects second SoD probe', sod2Reject, 201);

    // 11. Soft delete permission and effect.
    const deleteCreate = await http('POST', '/import/requests', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, invoiceNo: `INV-DEL-${suffix}`, justification: 'Delete probe' },
    });
    expectStatus('delete probe creates draft', deleteCreate, 201);
    const deleteRequestId = deleteCreate.body?.requestId;
    const creatorDelete = await http('DELETE', `/import/requests/${deleteRequestId}`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Creator must not delete' },
    });
    expectCode('creator cannot soft-delete request', creatorDelete, 403, 'PERMISSION_DENIED');
    const adminDelete = await http('DELETE', `/import/requests/${deleteRequestId}`, {
      token: sessions.admin.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Administrative recovery evidence' },
    });
    expectStatus('administrator soft-deletes draft', adminDelete, 200);
    const deletedRead = await http('GET', `/import/requests/${deleteRequestId}`, {
      token: sessions.creator.token,
    });
    expectCode('soft-deleted request is no longer readable', deletedRead, 404, 'IMPORT_REQUEST_NOT_FOUND');

    // 12. Result summary.
    log('');
    log('SUMMARY');
    log(`main_request_no=${requestNo}`);
    log(`main_request_id=${requestId}`);
    log(`permit_id=${permitId}`);
    log(`shipment_document_id=${shipmentDocumentId}`);
    log(`final_status=${file.body?.status}`);
    log(`history_entries=${counts.history}`);
    log(`suffix=${suffix}`);
    log(`RESULT pass=${passCount} fail=${failCount}`);
    if (failCount > 0) {
      log(`FAILED_CHECKS=${failures.join(' | ')}`);
      process.exitCode = 1;
    }
  } finally {
    try {
      for (const userId of Object.values(users)) {
        await db.query(
          "UPDATE core.user_roles SET revoked_at = clock_timestamp() WHERE user_id = $1 AND revoked_at IS NULL",
          [userId],
        );
        await db.query(
          "UPDATE core.app_users SET is_active = false, account_status = 'DEACTIVATED', locked_until = NULL WHERE id = $1",
          [userId],
        );
      }
      log('');
      log('CLEANUP synthetic users deactivated, role grants revoked, evidence rows retained for traceability.');
    } finally {
      await db.end();
    }
  }
}

main().catch((error) => {
  console.error(`FATAL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
