# أدلة المرحلة 7 — فهرس

**المرحلة:** 7 — الواجهة وتجربة المستخدم (PWA)
**التاريخ:** 2026-12-11
**التقرير:** `../PHASE_7_PROGRESS_REPORT.md`
**سجل الاعتماد:** `../PHASE_7_APPROVAL_RECORD.md`

---

## الملفات — الدفعة الأولى (البناء الأصلي)

| الملف | المحتوى |
|---|---|
| `raw/phase7_pwa_install.log` | تثبيت اعتماديات الواجهة |
| `raw/phase7_pwa_typecheck.log` | فحص أنواع TypeScript |
| `raw/phase7_pwa_test.log` | Vitest ‏9/9 (الدفعة الأولى) |
| `raw/phase7_pwa_build.log` | بناء الإنتاج الأولي (236KB، gzip ‏68KB) |
| `raw/phase7_preview_smoke.log` | دخان معاينة Vite الأولي |

## الملفات — دفعة الإغلاق والنشر (2026-12-11)

| الملف | المحتوى |
|---|---|
| `raw/phase7_typecheck_v2.log` | فحص الأنواع بعد إصلاح التشغيل والتذييل ووضع العرض |
| `raw/phase7_test_v2.log` | Vitest ‏**12/12 PASS** (يشمل طبقة العرض وتدفق دفعة SIAMED) |
| `raw/phase7_build_v2.log` | بناء Pages: مسار `/SBDMA-ENTERPRISE/`، ‏404.html، ‏JS ‏250KB |
| `raw/phase7_dev_smoke_v2.log` | إصلاح التشغيل: HTTP 200 على `localhost:5173` و`127.0.0.1:5173` |
| `raw/phase7_preview_v2_smoke.log` | معاينة بناء Pages بمسار المشروع |
| `raw/phase7_browser_check.log` | فحص Chromium حقيقي: دخول، لوحة، 12 رابطاً، RTL، تذييل، صفر أخطاء Console |
| `raw/phase7_dev_demo_stdout.log` / `stderr.log` | تشغيل Vite في وضع العرض التجريبي |

## حدود الأدلة

- النسخة المنشورة على GitHub Pages هي **عرض تجريبي ببيانات اصطناعية** وليست بيئة إنتاجية.
- لا اختبار Playwright آلي شامل بعد؛ الفحص الحالي مكونات + بناء + معاينة + جلسة متصفح حقيقية موثقة.
- توليد عميل OpenAPI الآلي متعذر لغياب Java؛ العميل المكتوب المستخدم فعلياً موثق في تقرير المرحلة.
- التشغيل مع الخادم الحقيقي يتم عبر `npm run dev:real` بعد تشغيل حزمة التفويض على المنفذ 3000.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
