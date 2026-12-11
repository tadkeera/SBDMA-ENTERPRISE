import { expect, test } from '@playwright/test';

/**
 * Phase 9 smoke E2E (demo mode).
 * Runs against `npm run dev` (--mode demo): synthetic data, no backend.
 * Credentials demo/demo are the documented public demo credentials.
 */

const FOOTER_LINK = 'a[href="https://link.gettap.co/tadkrah"]';

async function loginDemo(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'demo');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();
}

test('unauthenticated root redirects to login', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#username')).toBeVisible();
  await expect(page.locator('#password')).toBeVisible();
});

test('wrong demo credentials show an error and stay on login', async ({ page }) => {
  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'wrong-password');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('demo login opens dashboard with banner, approved matrix badge and footer', async ({ page }) => {
  await loginDemo(page);

  // Synthetic-data banner must be explicit in demo mode.
  await expect(page.locator('.demo-banner')).toBeVisible();

  // Matrix v1.0 was approved as the operational baseline on 2026-12-11.
  await expect(page.locator('.badge.ok')).toContainText('APPROVED');

  // Mandatory attribution footer.
  const footer = page.locator(FOOTER_LINK);
  await expect(footer).toBeVisible();
  await expect(footer).toHaveText('تذكرة للحلول البرمجية');
  await expect(footer).toHaveAttribute('target', '_blank');
  const rel = (await footer.getAttribute('rel')) ?? '';
  expect(rel).toContain('noopener');
  expect(rel).toContain('noreferrer');
});

test('sidebar navigation reaches inventory', async ({ page }) => {
  await loginDemo(page);
  await page.locator('nav a[href="/inventory"]').click();
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(page.getByRole('heading', { name: 'المخزون', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'أرصدة المخزون' })).toBeVisible();
});

test('logout returns to login', async ({ page }) => {
  await loginDemo(page);
  await page.getByRole('button', { name: 'تسجيل الخروج', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#username')).toBeVisible();
});

test('document is Arabic RTL', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});
