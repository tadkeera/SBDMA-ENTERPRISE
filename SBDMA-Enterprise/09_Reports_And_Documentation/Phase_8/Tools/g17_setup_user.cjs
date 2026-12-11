// SBDMA Phase 8 - G-17 credential setup helper (reproducible copy)
//
// Resets the password of one existing synthetic test user so the load
// generator can authenticate. Test database only (127.0.0.1:55432/sbdma_test).
// The temporary password is read from LOAD_PW_TMP and is never written to disk.
//
// Adjust the two require() paths to a local compiled backend checkout that
// contains the password hasher and the `pg` driver.
const { Client } = require('D:/SBDMA/_local/build_check_phase2/backend/node_modules/pg');
const {
  PasswordHasher,
} = require('D:/SBDMA/_local/build_check_phase2/backend/dist/common/identity/password-hasher.js');

(async () => {
  const pw = process.env.LOAD_PW_TMP;
  if (!pw) throw new Error('LOAD_PW_TMP missing');
  const c = new Client({ connectionString: process.env.SETUP_DATABASE_URL });
  await c.connect();
  const hash = await new PasswordHasher().hash(pw);
  const r = await c.query(
    "UPDATE core.app_users SET password_hash=$1, account_status='ACTIVE', is_active=true, must_change_password=false, failed_login_count=0, locked_until=NULL WHERE username='phase4_active' RETURNING id",
    [hash],
  );
  if (r.rowCount !== 1) throw new Error('phase4_active not found');
  console.log('LOADUSER=' + r.rows[0].id);
  await c.end();
})().catch((e) => {
  console.error('setup failed: ' + (e && e.message ? e.message : 'unknown'));
  process.exit(1);
});
