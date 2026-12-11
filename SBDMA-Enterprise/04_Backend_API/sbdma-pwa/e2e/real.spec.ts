import { expect, test } from '@playwright/test';

/**
 * Phase 9 dev:real E2E (E2E_REAL=1 only; ignored in demo runs).
 * Authenticates against the real backend + isolated sbdma_test database.
 * Credentials are supplied via E2E_USERNAME / E2E_PASSWORD env vars and are
 * never stored in the repository. Prepare the synthetic test user with
 * Phase_9/Tools/e2e_setup_user.cjs.
 */

const FOOTER_LINK = 'a[href="https://link.gettap.co/tadkrah"]';

test.skip(
  !process.env.E2E_USERNAME || !process.env.E2E_PASSWORD,
  'E2E_USERNAME / E2E_PASSWORD not set',
);

test('real login opens dashboard, navigates inventory and logs out', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/login');
  // Real mode has no synthetic-data banner.
  await expect(page.locator('.demo-banner')).toHaveCount(0);
  await page.fill('#username', process.env.E2E_USERNAME ?? '');
  await page.fill('#password', process.env.E2E_PASSWORD ?? '');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();
  await expect(page.locator('.badge.ok')).toContainText('APPROVED');
  await expect(page.locator(FOOTER_LINK)).toBeVisible();

  await page.locator('nav a[href="/inventory"]').click();
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(page.getByRole('heading', { name: 'المخزون', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'أرصدة المخزون' })).toBeVisible();

  await page.goto('/workflow');
  await expect(page.getByRole('heading', { name: 'سير العمل', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'تسجيل الخروج', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#username')).toBeVisible();

  expect(pageErrors).toEqual([]);
});
