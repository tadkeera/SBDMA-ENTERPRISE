import { defineConfig, devices } from '@playwright/test';

/**
 * Phase 9 E2E baseline.
 * Default project runs the Vite dev server in demo mode (--mode demo):
 * synthetic data only, no backend required, credentials demo/demo.
 * The dev:real project is opt-in and expects the backend on 127.0.0.1:3000
 * plus the isolated sbdma_test database; it is skipped unless E2E_REAL=1.
 */
export default defineConfig({
  testDir: './e2e',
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
    { name: 'chromium-demo', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: process.env.E2E_REAL === '1'
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://127.0.0.1:5173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
