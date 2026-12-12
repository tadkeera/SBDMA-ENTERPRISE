import { expect, test } from '@playwright/test';

/**
 * Phase 14 demo-mode coverage for the Inventory surface.
 * Uses the synthetic demo data only; the real backend path is exercised by
 * the Phase 14 HTTP evidence script and the SQL verification suite.
 */
test('inventory demo: balances, ledger, holds/quarantine and counts tabs load', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'demo');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();

  await page.goto('/inventory');
  await expect(page.getByRole('heading', { name: 'المخزون', exact: true })).toBeVisible();
  await expect(page.locator('table.data')).toContainText('LOT-DEMO-001');
  await expect(page.locator('table.data')).toContainText('850');

  await page.getByRole('tab', { name: 'الحركات والتتبع', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('RECEIPT');

  await page.getByRole('tab', { name: 'التحريز والحجر', exact: true }).click();
  await expect(page.locator('table.data').first()).toContainText('HLD-DEMO-0001');
  await expect(page.locator('table.data').first()).toContainText('PENDING_APPROVAL');

  await page.getByRole('tab', { name: 'الجرد والمطابقة', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('CNT-DEMO-0001');

  expect(pageErrors).toEqual([]);
});
