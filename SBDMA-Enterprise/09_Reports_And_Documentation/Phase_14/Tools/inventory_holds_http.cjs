// SBDMA Phase 14 - Inventory + Holds/Quarantine HTTP lifecycle evidence.
//
// Runs against the isolated local test database (sbdma_test) and the local
// backend. Provisions synthetic users, creates a lot and a child storage
// location, then exercises receive/issue/transfer/adjust/quarantine/hold
// approval/stock-count flows over HTTP and deactivates the users.
// Passwords and tokens are never printed.
//
// Usage:
//   $env:P14_DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:55432/sbdma_test'
//   node inventory_holds_http.cjs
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

const API = process.env.P14_API_BASE ?? 'http://127.0.0.1:3000/api/v1';

let passCount = 0;
let failCount = 0;
const failures = [];

function log(line = '') { console.log(line); }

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

function codeOf(body) { return body?.error?.code ?? body?.code ?? ''; }
function num(value) { return Number(value ?? 0); }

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
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  return { status: res.status, body };
}

function expectStatus(label, res, expected) {
  const ok = res.status === expected;
  check(label, ok, `HTTP ${res.status}${ok ? '' : ` expected ${expected} code=${codeOf(res.body)}`}`);
  return ok;
}

function expectCode(label, res, expectedStatus, expectedCode) {
  const ok = res.status === expectedStatus && codeOf(res.body) === expectedCode;
  check(label, ok, `HTTP ${res.status} code=${codeOf(res.body) || '-'}${ok ? '' : ` expected ${expectedStatus}/${expectedCode}`}`);
  return ok;
}

async function login(username, password) {
  const res = await http('POST', '/auth/login', { body: { username, password } });
  if (res.status !== 201 || res.body?.status !== 'SUCCESS' || !res.body?.accessToken) {
    throw new Error(`login failed for ${username}: HTTP ${res.status} code=${codeOf(res.body)}`);
  }
  return { token: res.body.accessToken, userId: res.body.userId };
}

async function getAccount(token, lotId, locationId) {
  const res = await http('GET', `/inventory/accounts?lot_id=${lotId}&location_id=${locationId}`, { token });
  const rows = res.body?.data ?? [];
  return rows.find((r) => r.lot_id === lotId && r.location_id === locationId) ?? null;
}

async function main() {
  const connectionString = process.env.P14_DATABASE_URL;
  if (!connectionString) throw new Error('P14_DATABASE_URL missing');
  const db = new Client({ connectionString });
  await db.connect();

  const suffix = crypto.randomBytes(3).toString('hex');
  const password = `P14!${crypto.randomBytes(9).toString('base64url')}aA1`;
  const passwordHash = await new PasswordHasher().hash(password);

  const warehouseA = await db.query(
    "SELECT id, facility_id FROM logistics.locations WHERE location_code = 'LOC-A'",
  );
  const warehouseB = await db.query(
    "SELECT id FROM logistics.locations WHERE location_code = 'LOC-B'",
  );
  const presentation = await db.query(
    'SELECT id FROM mdm.product_presentations ORDER BY created_at LIMIT 1',
  );
  const warehouseAId = warehouseA.rows[0]?.id;
  const warehouseAFacilityId = warehouseA.rows[0]?.facility_id;
  const warehouseBId = warehouseB.rows[0]?.id;
  const presentationId = presentation.rows[0]?.id;
  if (!warehouseAId || !warehouseAFacilityId || !warehouseBId || !presentationId) {
    throw new Error('seed warehouse/presentation rows missing');
  }

  const roles = new Map(
    (await db.query(
      "SELECT id, role_code FROM core.roles WHERE role_code IN ('WAREHOUSE_OFFICER','INVENTORY_CONTROLLER')",
    )).rows.map((r) => [r.role_code, r.id]),
  );
  const users = {};

  async function provision(username, displayName, roleCodes) {
    const employeeNo = `P14-${username.toUpperCase()}`;
    const staff = await db.query(
      `INSERT INTO core.staff(employee_no, full_name_ar, full_name_en, job_title, is_active)
       VALUES ($1,$2,$2,$3,true)
       ON CONFLICT (employee_no) DO UPDATE SET is_active = true RETURNING id`,
      [employeeNo, displayName, `Phase 14 evidence ${username}`],
    );
    const user = await db.query(
      `INSERT INTO core.app_users(
         username, display_name, staff_id, password_hash, must_change_password,
         account_status, is_active, failed_login_count, locked_until)
       VALUES ($1,$2,$3,$4,false,'ACTIVE',true,0,NULL)
       ON CONFLICT (username) DO UPDATE
         SET display_name = EXCLUDED.display_name, staff_id = EXCLUDED.staff_id,
             password_hash = EXCLUDED.password_hash, must_change_password = false,
             account_status = 'ACTIVE', is_active = true,
             failed_login_count = 0, locked_until = NULL
       RETURNING id`,
      [username, displayName, staff.rows[0].id, passwordHash],
    );
    const userId = user.rows[0].id;
    await db.query(
      'UPDATE core.user_roles SET revoked_at = clock_timestamp() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
    for (const roleCode of roleCodes) {
      await db.query(
        'INSERT INTO core.user_roles(user_id, role_id, grant_reason) VALUES ($1,$2,$3)',
        [userId, roles.get(roleCode), 'Phase 14 HTTP evidence (synthetic, temporary)'],
      );
    }
    return userId;
  }

  try {
    users.warehouse = await provision(`phase14_warehouse_${suffix}`, 'Phase 14 Warehouse', ['WAREHOUSE_OFFICER']);
    users.controller = await provision(`phase14_controller_${suffix}`, 'Phase 14 Controller', ['INVENTORY_CONTROLLER']);
    users.reviewer = await provision(`phase14_reviewer_${suffix}`, 'Phase 14 Reviewer', ['INVENTORY_CONTROLLER']);
    users.sod = await provision(`phase14_sod_${suffix}`, 'Phase 14 SoD Probe', ['WAREHOUSE_OFFICER', 'INVENTORY_CONTROLLER']);

    const sessions = {};
    for (const [key, username] of Object.entries({
      warehouse: `phase14_warehouse_${suffix}`,
      controller: `phase14_controller_${suffix}`,
      reviewer: `phase14_reviewer_${suffix}`,
      sod: `phase14_sod_${suffix}`,
    })) {
      sessions[key] = await login(username, password);
    }
    check('provisioned 4 synthetic users and logged in', true, `suffix=${suffix}`);

    // 1. Create lot + child storage location under warehouse A.
    const lotNumber = `LOT-P14-${suffix}`;
    const lot = await http('POST', '/inventory/lots', {
      token: sessions.warehouse.token,
      body: {
        presentationId,
        lotNumber,
        manufactureDate: '2026-01-01',
        expiryDate: '2028-01-01',
      },
    });
    expectStatus('create lot', lot, 201);
    const lotId = lot.body?.lotId;
    check('lot created with identifier', Boolean(lotId), lotNumber);

    const location = await http('POST', '/inventory/locations', {
      token: sessions.warehouse.token,
      body: {
        locationCode: `LOC-P14-${suffix}`,
        nameAr: 'مخزن فرعي Phase 14 (اختبار)',
        locationType: 'OTHER',
        facilityId: warehouseAFacilityId,
        parentLocationId: warehouseAId,
      },
    });
    expectStatus('create child storage location under warehouse', location, 201);
    const locationId = location.body?.locationId;
    check('child location created with identifier', Boolean(locationId), locationId ?? '-');

    // 2. Receive 200 with idempotency replay.
    const receiveKey = crypto.randomUUID();
    const receiveBody = {
      lotId,
      locationId,
      quantity: '200',
      reason: 'Phase 14 evidence receipt',
      sourceReference: { type: 'shipments', id: crypto.randomUUID() },
    };
    const received = await http('POST', '/inventory/receipts', {
      token: sessions.warehouse.token,
      idempotencyKey: receiveKey,
      body: receiveBody,
    });
    expectStatus('receive stock', received, 201);
    const receiveTx = received.body?.transactionId;
    const replay = await http('POST', '/inventory/receipts', {
      token: sessions.warehouse.token,
      idempotencyKey: receiveKey,
      body: receiveBody,
    });
    expectStatus('idempotent receive replay accepted', replay, 201);
    check('receive replay returns same transaction', replay.body?.transactionId === receiveTx, String(receiveTx));
    let account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('on-hand is 200 after receive', num(account?.quantity_on_hand) === 200, String(account?.quantity_on_hand));

    // 3. Issue 50, replay, then excessive issue rejected.
    const issueKey = crypto.randomUUID();
    const issueBody = { lotId, locationId, quantity: '50', reason: 'Phase 14 evidence issue' };
    const issued = await http('POST', '/inventory/issues', {
      token: sessions.warehouse.token,
      idempotencyKey: issueKey,
      body: issueBody,
    });
    expectStatus('issue stock', issued, 201);
    const issueTx = issued.body?.transactionId;
    const issueReplay = await http('POST', '/inventory/issues', {
      token: sessions.warehouse.token,
      idempotencyKey: issueKey,
      body: issueBody,
    });
    check('issue replay returns same transaction', issueReplay.body?.transactionId === issueTx, String(issueTx));
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('on-hand is 150 after issue (no double-post)', num(account?.quantity_on_hand) === 150, String(account?.quantity_on_hand));

    const excessive = await http('POST', '/inventory/issues', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { lotId, locationId, quantity: '999999', reason: 'Excessive issue must fail' },
    });
    expectCode('issue beyond available rejected', excessive, 409, 'INSUFFICIENT_AVAILABLE');

    // 4. Transfer 40 to warehouse B, adjust -5 then +5.
    const transferred = await http('POST', '/inventory/transfers', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { lotId, fromLocationId: locationId, toLocationId: warehouseBId, quantity: '40', reason: 'Phase 14 evidence transfer' },
    });
    expectStatus('transfer stock between locations', transferred, 201);
    const destAccount = await getAccount(sessions.warehouse.token, lotId, warehouseBId);
    check('destination on-hand is 40 after transfer', num(destAccount?.quantity_on_hand) === 40, String(destAccount?.quantity_on_hand));

    const adjDown = await http('POST', '/inventory/adjustments', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { lotId, locationId, quantityDelta: '-5', reason: 'Phase 14 evidence adjustment down' },
    });
    expectStatus('adjust stock down', adjDown, 201);
    const adjUp = await http('POST', '/inventory/adjustments', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { lotId, locationId, quantityDelta: '5', reason: 'Phase 14 evidence adjustment up' },
    });
    expectStatus('adjust stock up', adjUp, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('on-hand is 110 after transfer and adjustments', num(account?.quantity_on_hand) === 110, String(account?.quantity_on_hand));

    // 5. Quarantine 25, partial release 10.
    const quarantined = await http('POST', '/inventory/quarantines', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        lotId, locationId, quantity: '25',
        reason: 'Suspect storage conditions',
        legalReference: `REF-LEGAL-P14-${suffix}`,
      },
    });
    expectStatus('quarantine stock', quarantined, 201);
    const quarantineId = quarantined.body?.quarantineId;
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('quarantined bucket is 25', num(account?.quantity_quarantined) === 25, String(account?.quantity_quarantined));
    check('available excludes quarantined', num(account?.quantity_available) === 85, String(account?.quantity_available));

    const quarRelease = await http('POST', `/inventory/quarantines/${quarantineId}/release`, {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { quantity: '10', reason: 'Partial clearance after checks' },
    });
    expectStatus('partially release quarantine', quarRelease, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('quarantined bucket is 15 after partial release', num(account?.quantity_quarantined) === 15, String(account?.quantity_quarantined));

    // 6. Hold request (pending, no movement), SoD self-approve probe, approval, releases.
    const holdRequested = await http('POST', '/inventory/holds', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        lotId, locationId, quantity: '20',
        holdNo: `HLD-P14-${suffix}`,
        reason: 'Suspect quality pending lab confirmation',
        reasonCode: 'QUALITY_SUSPECT',
        legalReference: `REF-LEGAL-P14-${suffix}`,
        scopeType: 'QUANTITY',
        sourceReference: { type: 'shipments', id: crypto.randomUUID() },
      },
    });
    expectStatus('request hold (pending approval)', holdRequested, 201);
    check('requested hold is PENDING_APPROVAL', holdRequested.body?.status === 'PENDING_APPROVAL', holdRequested.body?.status ?? '-');
    const holdId = holdRequested.body?.holdId;
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('held bucket unchanged while pending', num(account?.quantity_held) === 0, String(account?.quantity_held));

    const warehouseApprove = await http('POST', `/inventory/holds/${holdId}/approve`, {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Warehouse must not approve' },
    });
    expectCode('warehouse officer cannot approve hold (permission split)', warehouseApprove, 403, 'PERMISSION_DENIED');

    const sodHold = await http('POST', '/inventory/holds', {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        lotId, locationId, quantity: '5',
        holdNo: `HLD-P14-SOD-${suffix}`,
        reason: 'SoD probe hold',
        reasonCode: 'OTHER',
        scopeType: 'QUANTITY',
        sourceReference: { type: 'shipments', id: crypto.randomUUID() },
      },
    });
    expectStatus('SoD probe requests hold', sodHold, 201);
    const sodSelfApprove = await http('POST', `/inventory/holds/${sodHold.body?.holdId}/approve`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Same actor must not approve own hold' },
    });
    expectCode('SoD blocks hold request/approve by same actor', sodSelfApprove, 403, 'SOD_POLICY_BLOCKED');
    const sodReject = await http('POST', `/inventory/holds/${sodHold.body?.holdId}/reject`, {
      token: sessions.controller.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'SoD probe rejected by independent controller' },
    });
    expectStatus('independent controller rejects SoD hold', sodReject, 201);

    const approvedHold = await http('POST', `/inventory/holds/${holdId}/approve`, {
      token: sessions.controller.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Approved after documentation review' },
    });
    expectStatus('controller approves hold', approvedHold, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('held bucket is 20 after approval', num(account?.quantity_held) === 20, String(account?.quantity_held));

    const partial = await http('POST', `/inventory/holds/${holdId}/partial-release`, {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { quantity: '8', reason: 'Partial clearance' },
    });
    expectStatus('partially release hold', partial, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('held bucket is 12 after partial release', num(account?.quantity_held) === 12, String(account?.quantity_held));

    const fullRelease = await http('POST', `/inventory/holds/${holdId}/release`, {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Full clearance after lab confirmation' },
    });
    expectStatus('fully release hold', fullRelease, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('held bucket is 0 after full release', num(account?.quantity_held) === 0, String(account?.quantity_held));

    const holdDetail = await http('GET', `/inventory/holds/${holdId}`, { token: sessions.warehouse.token });
    expectStatus('read hold detail with decision history', holdDetail, 200);
    check('hold detail status is RELEASED', holdDetail.body?.status === 'RELEASED', holdDetail.body?.status ?? '-');
    check('hold decision history has >= 4 events', (holdDetail.body?.events?.length ?? 0) >= 4, `events=${holdDetail.body?.events?.length ?? 0}`);

    // 7. Stock count with variance -3, reviewed and applied by independent users.
    const countCreated = await http('POST', '/inventory/stock-counts', {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { locationId, countNo: `CNT-P14-${suffix}` },
    });
    expectStatus('create stock count', countCreated, 201);
    const stockCountId = countCreated.body?.stockCountId;
    const countDetail1 = await http('GET', `/inventory/stock-counts/${stockCountId}`, { token: sessions.warehouse.token });
    const lines1 = countDetail1.body?.lines ?? [];
    const targetLine = lines1.find((l) => l.lot_id === lotId);
    check('stock count snapshots the lot line', Boolean(targetLine), `lines=${lines1.length}`);
    for (const line of lines1) {
      const counted = line.lot_id === lotId ? num(line.system_quantity) - 3 : num(line.system_quantity);
      const recorded = await http('POST', `/inventory/stock-counts/${stockCountId}/lines`, {
        token: sessions.warehouse.token,
        idempotencyKey: crypto.randomUUID(),
        body: { lotId: line.lot_id, countedQuantity: String(counted), notes: 'Phase 14 evidence count' },
      });
      if (recorded.status !== 201) {
        check(`record counted line for ${line.lot_number ?? line.lot_id}`, false, `HTTP ${recorded.status} code=${codeOf(recorded.body)}`);
      }
    }
    check('all stock count lines recorded', true, `lines=${lines1.length}`);

    const warehouseApplyEarly = await http('POST', `/inventory/stock-counts/${stockCountId}/apply`, {
      token: sessions.warehouse.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Warehouse must not apply unreviewed count' },
    });
    expectCode('warehouse cannot apply stock count (permission split)', warehouseApplyEarly, 403, 'PERMISSION_DENIED');

    const reviewedCount = await http('POST', `/inventory/stock-counts/${stockCountId}/review`, {
      token: sessions.reviewer.token,
      idempotencyKey: crypto.randomUUID(),
    });
    expectStatus('reviewer reviews stock count', reviewedCount, 201);

    // SoD probe: sod creates+records+reviews own count, then self-apply blocked.
    const sodCount = await http('POST', '/inventory/stock-counts', {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { locationId, countNo: `CNT-P14-SOD-${suffix}` },
    });
    expectStatus('SoD probe creates stock count', sodCount, 201);
    const sodCountId = sodCount.body?.stockCountId;
    const sodDetail = await http('GET', `/inventory/stock-counts/${sodCountId}`, { token: sessions.sod.token });
    for (const line of sodDetail.body?.lines ?? []) {
      await http('POST', `/inventory/stock-counts/${sodCountId}/lines`, {
        token: sessions.sod.token,
        idempotencyKey: crypto.randomUUID(),
        body: { lotId: line.lot_id, countedQuantity: String(line.system_quantity) },
      });
    }
    const sodReviewed = await http('POST', `/inventory/stock-counts/${sodCountId}/review`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
    });
    expectStatus('SoD probe reviews own stock count', sodReviewed, 201);
    const sodApply = await http('POST', `/inventory/stock-counts/${sodCountId}/apply`, {
      token: sessions.sod.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Same actor must not apply own reviewed count' },
    });
    expectCode('SoD blocks review/apply by same actor', sodApply, 403, 'SOD_POLICY_BLOCKED');
    const sodCountApplied = await http('POST', `/inventory/stock-counts/${sodCountId}/apply`, {
      token: sessions.controller.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Independent zero-variance apply' },
    });
    expectStatus('independent controller applies zero-variance count', sodCountApplied, 201);

    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    const beforeApply = num(account?.quantity_on_hand);
    const applied = await http('POST', `/inventory/stock-counts/${stockCountId}/apply`, {
      token: sessions.controller.token,
      idempotencyKey: crypto.randomUUID(),
      body: { reason: 'Apply verified variance of -3' },
    });
    expectStatus('controller applies stock count variance', applied, 201);
    account = await getAccount(sessions.warehouse.token, lotId, locationId);
    check('on-hand decreased by exactly 3 after apply', num(account?.quantity_on_hand) === beforeApply - 3, `${beforeApply} -> ${account?.quantity_on_hand}`);

    // 8. Ledger + traceability.
    const ledger = await http('GET', `/inventory/ledger?lotId=${lotId}&limit=100`, { token: sessions.warehouse.token });
    expectStatus('list ledger for lot', ledger, 200);
    const movementTypes = new Set((ledger.body ?? []).map((r) => r.movement_type));
    check(
      'ledger contains ISSUE/TRANSFER_OUT/ADJUSTMENT/QUARANTINE/HOLD movements',
      movementTypes.has('ISSUE') && movementTypes.has('TRANSFER_OUT') &&
        movementTypes.has('ADJUSTMENT') && movementTypes.has('QUARANTINE') &&
        movementTypes.has('HOLD'),
      [...movementTypes].join(','),
    );

    const trace = await http('GET', `/inventory/lots/${lotId}/trace`, { token: sessions.warehouse.token });
    expectStatus('read lot traceability file', trace, 200);
    check('trace file lot number matches', trace.body?.lot_number === lotNumber, trace.body?.lot_number ?? '-');
    check('trace includes accounts at both locations', (trace.body?.accounts?.length ?? 0) >= 2, `accounts=${trace.body?.accounts?.length ?? 0}`);
    check('trace includes ledger timeline', (trace.body?.ledger?.length ?? 0) >= 8, `ledger=${trace.body?.ledger?.length ?? 0}`);

    log('');
    log('SUMMARY');
    log(`lot_number=${lotNumber}`);
    log(`lot_id=${lotId}`);
    log(`location_id=${locationId}`);
    log(`hold_id=${holdId}`);
    log(`quarantine_id=${quarantineId}`);
    log(`stock_count_id=${stockCountId}`);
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
