// SBDMA Phase 13 - Registration HTTP lifecycle evidence.
//
// Runs against the isolated local test database (sbdma_test) and the local
// backend. Provisions synthetic users, executes the full registration
// lifecycle over HTTP, proves authorization/SoD/idempotency behaviour, then
// disables the synthetic users. Passwords and tokens are never printed.
//
// Usage:
//   $env:P13_DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:55432/sbdma_test'
//   node registration_lifecycle_http.cjs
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

const API = process.env.P13_API_BASE ?? 'http://127.0.0.1:3000/api/v1';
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
  const connectionString = process.env.P13_DATABASE_URL;
  if (!connectionString) throw new Error('P13_DATABASE_URL missing');
  const db = new Client({ connectionString });
  await db.connect();

  const suffix = crypto.randomBytes(3).toString('hex');
  const password = `P13!${crypto.randomBytes(9).toString('base64url')}aA1`;
  const hasher = new PasswordHasher();
  const passwordHash = await hasher.hash(password);

  const productRow = await db.query(
    'SELECT id FROM mdm.products ORDER BY created_at LIMIT 1',
  );
  const productId = productRow.rows[0]?.id;
  if (!productId) throw new Error('no mdm.products test row available');
  const manufacturerRow = await db.query(
    'SELECT id FROM mdm.manufacturers ORDER BY created_at LIMIT 1',
  );
  const manufacturerId = manufacturerRow.rows[0]?.id ?? undefined;

  const roles = new Map(
    (
      await db.query(
        "SELECT id, role_code FROM core.roles WHERE role_code IN ('REGISTRATION_OFFICER','SECTION_HEAD','DEPT_DIRECTOR','SYS_ADMIN')",
      )
    ).rows.map((row) => [row.role_code, row.id]),
  );
  for (const code of ['REGISTRATION_OFFICER', 'SECTION_HEAD', 'DEPT_DIRECTOR', 'SYS_ADMIN']) {
    if (!roles.has(code)) throw new Error(`missing role ${code}`);
  }

  const users = {};

  async function provision(username, displayName, roleCodes) {
    const employeeNo = `P13-${username.toUpperCase()}`;
    const staff = await db.query(
      `INSERT INTO core.staff(employee_no, full_name_ar, full_name_en, job_title, is_active)
       VALUES ($1,$2,$2,$3,true)
       ON CONFLICT (employee_no) DO UPDATE SET is_active = true
       RETURNING id`,
      [employeeNo, displayName, `Phase 13 evidence ${username}`],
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
        [userId, roles.get(roleCode), 'Phase 13 HTTP evidence (synthetic, temporary)'],
      );
    }
    return userId;
  }

  try {
    users.creator = await provision(`phase13_creator_${suffix}`, 'Phase 13 Creator', ['REGISTRATION_OFFICER']);
    users.reviewer = await provision(`phase13_reviewer_${suffix}`, 'Phase 13 Reviewer', ['SECTION_HEAD']);
    users.approver = await provision(`phase13_approver_${suffix}`, 'Phase 13 Approver', ['DEPT_DIRECTOR']);
    users.sod = await provision(`phase13_sod_${suffix}`, 'Phase 13 SoD Probe', [
      'REGISTRATION_OFFICER',
      'SECTION_HEAD',
      'DEPT_DIRECTOR',
    ]);
    users.admin = await provision(`phase13_admin_${suffix}`, 'Phase 13 Sys Admin', ['SYS_ADMIN']);

    const sessions = {};
    for (const [key, username] of Object.entries({
      creator: `phase13_creator_${suffix}`,
      reviewer: `phase13_reviewer_${suffix}`,
      approver: `phase13_approver_${suffix}`,
      sod: `phase13_sod_${suffix}`,
      admin: `phase13_admin_${suffix}`,
    })) {
      sessions[key] = await login(username, password);
    }
    check('provisioned 5 synthetic users and logged in', true, `suffix=${suffix}`);

    // 1. Authentication and summary route.
    const unauth = await http('GET', '/registration/summary');
    expectStatus('unauthenticated summary is rejected', unauth, 401);

    const summaryBefore = await http('GET', '/registration/summary', { token: sessions.creator.token });
    expectStatus('registration summary is reachable after login', summaryBefore, 200);

    // 2. Create with idempotency replay.
    const createKey = crypto.randomUUID();
    const createBody = {
      applicationType: 'NEW',
      priority: 'NORMAL',
      productId,
      manufacturerId,
      importerId: IMPORTER_ID,
      mahName: 'Phase 13 Evidence MAH',
      applicantName: 'Phase 13 Evidence Applicant',
      requestedValidityYears: 5,
      justification: 'Phase 13 HTTP lifecycle evidence run',
    };
    const created = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: createKey,
      body: createBody,
    });
    expectStatus('create registration application', created, 201);
    const applicationId = created.body?.applicationId;
    const applicationNo = created.body?.applicationNo;
    check('created application is DRAFT', created.body?.status === 'DRAFT', created.body?.status ?? '-');
    check('created application has an identifier', Boolean(applicationId), applicationNo ?? '-');

    const replay = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: createKey,
      body: createBody,
    });
    expectStatus('idempotent create replay accepted', replay, 201);
    check(
      'idempotent replay returns the same application',
      replay.body?.applicationId === applicationId && replay.body?.replayed === true,
      `replayed=${replay.body?.replayed}`,
    );

    // 3. Renewal without a previous application is rejected.
    const badRenewal = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, applicationType: 'RENEWAL' },
    });
    expectCode('renewal without previous application is rejected', badRenewal, 400, 'PREVIOUS_APPLICATION_REQUIRED');

    // 4. Draft-only update.
    const updated = await http('PATCH', `/registration/applications/${applicationId}`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { applicantName: 'Phase 13 Evidence Applicant (updated)' },
    });
    expectStatus('update draft application', updated, 200);

    // 5. Submit and separation of duties (permission split + SoD).
    const submitted = await http('POST', `/registration/applications/${applicationId}/submit`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Submitting for independent review' },
    });
    expectStatus('submit application', submitted, 201);
    check('submitted status is SUBMITTED', submitted.body?.status === 'SUBMITTED', submitted.body?.status ?? '-');

    const creatorReview = await http('POST', `/registration/applications/${applicationId}/review`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Creator must not review own application', decision: 'FORWARD' },
    });
    expectCode('creator cannot review (permission split)', creatorReview, 403, 'PERMISSION_DENIED');

    const reviewed = await http('POST', `/registration/applications/${applicationId}/review`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Independent review completed', decision: 'FORWARD' },
    });
    expectStatus('independent review forwards application', reviewed, 201);
    check('reviewed status is UNDER_REVIEW', reviewed.body?.status === 'UNDER_REVIEW', reviewed.body?.status ?? '-');

    const technical = await http('POST', `/registration/applications/${applicationId}/technical-reviews`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { outcome: 'RECOMMENDED', findings: 'Dossier complete for approval' },
    });
    expectStatus('reviewer records technical review', technical, 201);
    check('technical review outcome is RECOMMENDED', technical.body?.outcome === 'RECOMMENDED', technical.body?.outcome ?? '-');

    const reviewerApprove = await http('POST', `/registration/applications/${applicationId}/approve`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Reviewer must not approve' },
    });
    expectCode('reviewer cannot approve (permission split)', reviewerApprove, 403, 'PERMISSION_DENIED');

    // 6. Approval + stale transition + certificate.
    const approved = await http('POST', `/registration/applications/${applicationId}/approve`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Approved after independent technical review', conditions: 'Standard conditions' },
    });
    expectStatus('approver approves application', approved, 201);
    check('approved status is APPROVED', approved.body?.status === 'APPROVED', approved.body?.status ?? '-');
    check('approval records a decision', Boolean(approved.body?.decisionId), approved.body?.decisionId ?? '-');

    const secondApprove = await http('POST', `/registration/applications/${applicationId}/approve`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Second approval must be rejected' },
    });
    expectCode('approving an already approved application is rejected', secondApprove, 409, 'REGISTRATION_APPLICATION_NOT_APPROVABLE');

    const certificate = await http('POST', `/registration/applications/${applicationId}/certificates`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        validFrom: '2026-12-12',
        validTo: '2031-12-12',
        conditions: 'Phase 13 evidence certificate',
      },
    });
    expectStatus('issue registration certificate', certificate, 201);
    const certificateId = certificate.body?.certificateId;
    check('certificate status is ISSUED', certificate.body?.status === 'ISSUED', certificate.body?.status ?? '-');

    const duplicateCertificate = await http('POST', `/registration/applications/${applicationId}/certificates`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { validFrom: '2026-12-12', validTo: '2031-12-12' },
    });
    expectCode('second certificate cannot be issued while one is issued', duplicateCertificate, 409, 'REGISTRATION_APPLICATION_NOT_CERTIFIABLE');

    // 7. Dossier document + verification.
    const document = await http('POST', `/registration/applications/${applicationId}/documents`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        certificateId,
        documentTypeCode: 'PRODUCT_DOSSIER',
        documentNo: `DOSSIER-P13-${suffix}`,
        title: 'Phase 13 product dossier evidence',
        issuer: 'Phase 13 Evidence MAH',
        issueDate: '2026-12-01',
      },
    });
    expectStatus('attach dossier document', document, 201);
    const applicationDocumentId = document.body?.applicationDocumentId;
    check('dossier document is PENDING', document.body?.status === 'PENDING', document.body?.status ?? '-');

    const creatorVerify = await http('POST', `/registration/documents/${applicationDocumentId}/verify`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { decision: 'VERIFIED', notes: 'Creator must not verify own document' },
    });
    expectCode('creator cannot verify dossier document', creatorVerify, 403, 'PERMISSION_DENIED');

    const verified = await http('POST', `/registration/documents/${applicationDocumentId}/verify`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
      body: { decision: 'VERIFIED', notes: 'Document checked against dossier' },
    });
    expectStatus('reviewer verifies dossier document', verified, 201);
    check('dossier document is VERIFIED', verified.body?.status === 'VERIFIED', verified.body?.status ?? '-');

    // 8. Closure.
    const closed = await http('POST', `/registration/applications/${applicationId}/close`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Registration lifecycle completed' },
    });
    expectStatus('close registered application', closed, 201);
    check('final status is CLOSED', closed.body?.status === 'CLOSED', closed.body?.status ?? '-');

    // 9. Full file assertions.
    const file = await http('GET', `/registration/applications/${applicationId}`, { token: sessions.creator.token });
    expectStatus('read final application file', file, 200);
    check('application file status is CLOSED', file.body?.status === 'CLOSED', file.body?.status ?? '-');
    const counts = {
      certificates: file.body?.certificates?.length ?? 0,
      application_documents: file.body?.application_documents?.length ?? 0,
      technical_reviews: file.body?.technical_reviews?.length ?? 0,
      decisions: file.body?.decisions?.length ?? 0,
      history: file.body?.history?.length ?? 0,
    };
    check(
      'application file contains one of each lifecycle record',
      counts.certificates === 1 &&
        counts.application_documents === 1 &&
        counts.technical_reviews === 1 &&
        counts.decisions === 1,
      JSON.stringify(counts),
    );
    check('append-only status history is present', counts.history >= 10, `history=${counts.history}`);

    // 10. Renewal probe referencing the closed main application.
    const renewal = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        ...createBody,
        applicationType: 'RENEWAL',
        previousApplicationId: applicationId,
        justification: 'Phase 13 renewal probe',
      },
    });
    expectStatus('renewal application referencing previous is created', renewal, 201);
    check('renewal application is DRAFT', renewal.body?.status === 'DRAFT', renewal.body?.status ?? '-');
    const renewalCancel = await http('POST', `/registration/applications/${renewal.body?.applicationId}/cancel`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Renewal probe cleanup' },
    });
    expectStatus('renewal probe cancelled', renewalCancel, 201);

    // 11. Direct SoD probes using one user with all three roles.
    const sodCreate = await http('POST', '/registration/applications', {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, justification: 'SoD probe create/review' },
    });
    expectStatus('SoD probe creates application', sodCreate, 201);
    const sodApplicationId = sodCreate.body?.applicationId;
    const sodSubmit = await http('POST', `/registration/applications/${sodApplicationId}/submit`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe submit' },
    });
    expectStatus('SoD probe submits application', sodSubmit, 201);
    const sodSelfReview = await http('POST', `/registration/applications/${sodApplicationId}/review`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'Same actor must not review own application', decision: 'FORWARD' },
    });
    expectCode('SoD blocks create/review by same actor', sodSelfReview, 403, 'SOD_POLICY_BLOCKED');
    const sodCancel = await http('POST', `/registration/applications/${sodApplicationId}/cancel`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe cleanup' },
    });
    expectStatus('SoD probe application cancelled', sodCancel, 201);

    const sod2Create = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, justification: 'SoD probe review/approve' },
    });
    expectStatus('second SoD probe creates application', sod2Create, 201);
    const sod2ApplicationId = sod2Create.body?.applicationId;
    const sod2Submit = await http('POST', `/registration/applications/${sod2ApplicationId}/submit`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Second SoD probe submit' },
    });
    expectStatus('second SoD probe submits application', sod2Submit, 201);
    const sod2Review = await http('POST', `/registration/applications/${sod2ApplicationId}/review`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { notes: 'SoD probe reviews another actor application', decision: 'FORWARD' },
    });
    expectStatus('SoD probe reviews application created by another actor', sod2Review, 201);
    const sodSelfApprove = await http('POST', `/registration/applications/${sod2ApplicationId}/approve`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Same actor must not approve after reviewing' },
    });
    expectCode('SoD blocks review/approve by same actor', sodSelfApprove, 403, 'SOD_POLICY_BLOCKED');
    const sod2Reject = await http('POST', `/registration/applications/${sod2ApplicationId}/reject`, {
      token: sessions.approver.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe rejected by independent approver' },
    });
    expectStatus('independent approver rejects second SoD probe', sod2Reject, 201);

    // 12. Soft delete permission and effect.
    const deleteCreate = await http('POST', '/registration/applications', {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { ...createBody, justification: 'Delete probe' },
    });
    expectStatus('delete probe creates draft', deleteCreate, 201);
    const deleteApplicationId = deleteCreate.body?.applicationId;
    const creatorDelete = await http('DELETE', `/registration/applications/${deleteApplicationId}`, {
      token: sessions.creator.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Creator must not delete' },
    });
    expectCode('creator cannot soft-delete application', creatorDelete, 403, 'PERMISSION_DENIED');
    const adminDelete = await http('DELETE', `/registration/applications/${deleteApplicationId}`, {
      token: sessions.admin.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Administrative recovery evidence' },
    });
    expectStatus('administrator soft-deletes draft', adminDelete, 200);
    const deletedRead = await http('GET', `/registration/applications/${deleteApplicationId}`, {
      token: sessions.creator.token,
    });
    expectCode('soft-deleted application is no longer readable', deletedRead, 404, 'REGISTRATION_APPLICATION_NOT_FOUND');

    // 13. Result summary.
    log('');
    log('SUMMARY');
    log(`main_application_no=${applicationNo}`);
    log(`main_application_id=${applicationId}`);
    log(`certificate_id=${certificateId}`);
    log(`application_document_id=${applicationDocumentId}`);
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
