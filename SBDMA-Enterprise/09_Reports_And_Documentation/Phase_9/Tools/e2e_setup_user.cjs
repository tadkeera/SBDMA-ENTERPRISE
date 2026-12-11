// SBDMA Phase 9 - dev:real E2E credential setup helper
//
// Resets the password of the existing synthetic test user `phase4_active`
// (65 permissions incl. inventory/workflow/security views) so the Playwright
// dev:real suite can authenticate against the local backend.
// Test database only (127.0.0.1:55432/sbdma_test). The temporary password is
// read from E2E_SETUP_PW and is never written to disk or printed.
//
// Usage:
//   $env:E2E_SETUP_PW = '<temporary password>'
//   $env:E2E_SETUP_DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:55432/sbdma_test'
//   node e2e_setup_user.cjs
const path = require('node:path');

const backendDir = path.resolve(
  __dirname,
  '../../../04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0',
);
const { Client } = require(path.join(backendDir, 'node_modules', 'pg'));
const {
  PasswordHasher,
} = require(path.join(
  backendDir,
  'dist',
  'common',
  'identity',
  'password-hasher.js',
));

(async () => {
  const pw = process.env.E2E_SETUP_PW;
  if (!pw) throw new Error('E2E_SETUP_PW missing');
  const connectionString =
    process.env.E2E_SETUP_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connectionString) throw new Error('E2E_SETUP_DATABASE_URL missing');
  const username = process.env.E2E_SETUP_USERNAME ?? 'phase4_active';
  const c = new Client({ connectionString });
  await c.connect();
  const hash = await new PasswordHasher().hash(pw);
  const r = await c.query(
    "UPDATE core.app_users SET password_hash=$1, account_status='ACTIVE', is_active=true, must_change_password=false, failed_login_count=0, locked_until=NULL WHERE username=$2 RETURNING id",
    [hash, username],
  );
  if (r.rowCount !== 1) throw new Error(`user ${username} not found`);
  console.log(`E2EUSER_READY=${r.rows[0].id}`);
  await c.end();
})().catch((e) => {
  console.error('setup failed: ' + (e && e.message ? e.message : 'unknown'));
  process.exit(1);
});
