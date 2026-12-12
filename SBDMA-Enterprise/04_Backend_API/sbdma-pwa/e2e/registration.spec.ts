import { expect, test } from '@playwright/test';

/**
 * Phase 13 demo-mode coverage for the Registration surface.
 * Uses the synthetic demo data only; the real backend path is exercised by
 * the Phase 13 HTTP evidence script and the SQL verification suite.
 */
test('registration demo: create an application, inspect tabs and verify a document', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'demo');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();

  await page.goto('/registration');
  await expect(
    page.getByRole('heading', { name: 'تسجيل الأدوية', exact: true }),
  ).toBeVisible();

  // The product list is derived from master data and selected by default.
  await expect(page.locator('#reg-product')).not.toHaveValue('');
  await page.fill('#reg-mah', 'شركة أدوية E2E');
  await page.getByRole('button', { name: 'إنشاء طلب', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('تم إنشاء طلب التسجيل');
  await expect(page.locator('table.data')).toContainText('شركة أدوية E2E');

  await page.getByRole('tab', { name: 'الشهادات', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('CRT-DEMO-0001');

  await page.getByRole('tab', { name: 'المستندات', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('PENDING');
  await page.getByRole('button', { name: 'تحقق', exact: true }).first().click();
  await expect(page.getByRole('status')).toContainText('تم التحقق من المستند');
  await expect(page.locator('table.data')).toContainText('VERIFIED');

  await page.getByRole('tab', { name: 'المنتجات', exact: true }).click();
  await expect(page.locator('table.data')).toContainText('باراسيتامول');

  expect(pageErrors).toEqual([]);
});
