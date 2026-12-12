import { expect, test } from '@playwright/test';

/**
 * Phase 9 demo-mode navigation coverage.
 * Every section reachable by the demo actor must load with its heading and
 * the mandatory footer, without uncaught page errors.
 */

const SECTIONS: Array<{ path: string; heading: string }> = [
  { path: '/', heading: 'لوحة المتابعة' },
  { path: '/inventory', heading: 'المخزون' },
  { path: '/transport', heading: 'النقل والتصاريح' },
  { path: '/import', heading: 'الاستيراد والتصدير' },
{ path: '/registration', heading: 'تسجيل الأدوية' },
  { path: '/laboratory', heading: 'المختبر' },
  { path: '/workflow', heading: 'سير العمل' },
  { path: '/inspection', heading: 'التفتيش' },
  { path: '/master-data', heading: 'البيانات المرجعية والتسجيلات' },
  { path: '/complaints', heading: 'الشكاوى والبلاغات' },
  { path: '/documents', heading: 'المستندات' },
  { path: '/security', heading: 'إدارة الأمن والأدوار' },
  { path: '/integration', heading: 'تكامل SIAMED — استيراد البيانات' },
  { path: '/notifications', heading: 'الإشعارات' },
];

const FOOTER_LINK = 'a[href="https://link.gettap.co/tadkrah"]';

test('all demo sections load with heading, footer and no page errors', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));

  await page.goto('/login');
  await page.fill('#username', 'demo');
  await page.fill('#password', 'demo');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'لوحة المتابعة' })).toBeVisible();

  for (const section of SECTIONS) {
    await page.goto(section.path);
    await expect(page.getByRole('heading', { name: section.heading, exact: true })).toBeVisible();
    await expect(page.locator(FOOTER_LINK)).toBeVisible();
  }

  expect(pageErrors).toEqual([]);
});
