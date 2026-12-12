import { expect, test } from '@playwright/test';

/**
 * Phase 12 demo-mode coverage for the Import/Export surface.
 * Uses the synthetic demo data only; the real backend path is exercised by
 * the Phase 12 HTTP evidence script and the SQL verification suite.
 */
test('import/export demo: create a request, inspect tabs and verify a document', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'demo');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();

  await page.goto('/import');
  await expect(
    page.getByRole('heading', { name: 'الاستيراد والتصدير', exact: true }),
  ).toBeVisible();

  // The importer list is derived from master data and selected by default.
  await expect(page.locator('#imp-importer')).not.toHaveValue('');
  await page.fill('#imp-supplier', 'مورد اختبار E2E');
  await page.fill('#imp-invoice', 'INV-E2E-0001');
  await page.getByRole('button', { name: 'إنشاء الطلب', exact: true }).click();
  await expect(page.getByRole('status')).toContainText(
    'تم إنشاء طلب الاستيراد/التصدير',
  );
  await expect(page.locator('table.data')).toContainText('مورد اختبار E2E');

  await page.getByRole('tab', { name: 'التصاريح', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('PRM-DEMO-0001');

  await page.getByRole('tab', { name: 'مستندات الشحنات', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('PENDING');
  await page.getByRole('button', { name: 'تحقق', exact: true }).first().click();
  await expect(page.getByRole('status')).toContainText('تحقق');
  await expect(page.locator('table.data')).toContainText('VERIFIED');

  await page.getByRole('tab', { name: 'المستوردون', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('مستورد تجريبي');

  expect(pageErrors).toEqual([]);
});
