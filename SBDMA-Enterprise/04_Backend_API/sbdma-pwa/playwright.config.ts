import { defineConfig, devices } from '@playwright/test';

/**
 * Phase 9 E2E.
 * - Default (demo): Vite dev server in demo mode (--mode demo), synthetic
 *   data only, no backend required, credentials demo/demo.
 *   Specs: smoke.spec.ts + navigation.spec.ts.
 * - Real (E2E_REAL=1): Vite dev:real proxying /api to the backend on
 *   127.0.0.1:3000 backed by the isolated sbdma_test database (55432).
 *   Credentials come from E2E_USERNAME / E2E_PASSWORD env vars only.
 *   Specs: real.spec.ts. Prepare the test user with
 *   09_Reports_And_Documentation/Phase_9/Tools/e2e_setup_user.cjs.
 */
const realMode = process.env.E2E_REAL === '1';

export default defineConfig({
  testDir: './e2e',
  testIgnore: realMode
    ? [/smoke\.spec\.ts$/, /navigation\.spec\.ts$/]
    : [/real\.spec\.ts$/],
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: realMode ? 'chromium-real' : 'chromium-demo',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: realMode ? 'npm run dev:real' : 'npm run dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
