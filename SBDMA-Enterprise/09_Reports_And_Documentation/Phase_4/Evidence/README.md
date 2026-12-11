# أدلة المرحلة 4 — فهرس

**المرحلة:** 4 — الهوية والأدوار والصلاحيات (تنفيذ البداية بـStub محلي)
**التاريخ:** 2026-12-10
**تقرير التقدم:** `../PHASE_4_PROGRESS_REPORT.md`

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/phase4_authz_typecheck.log` | فحص الأنواع لحزمة التفويض |
| `raw/phase4_authz_build.log` | بناء Nest لحزمة التفويض |
| `raw/phase4_authz_lint.log` | ESLint لحزمة التفويض |
| `raw/phase4_authz_test.log` | Jest: ‏37/37 PASS في 7 حزم (I-01..I-15 ضمنها) |
| `raw/phase4_grants_apply.log` | تطبيق ملف GRANT/RLS على `sbdma_test` |
| `raw/phase4_fixtures.log` | بيانات Phase 4 الاصطناعية (مستخدمون وارتباطات) |
| `raw/phase4_grants_tests.log` | اختبارات GRANT/RLS السلبية |
| `raw/phase4_grants_results.csv` | نتائج الاختبارات الأحد عشر مفصلة |
| `raw/phase4_grants_summary.txt` | ملخص المنح: 11 PASS / 0 FAIL |
| `raw/phase4_startup_smoke.log` | إقلاع مصادق كامل عبر HTTP (live/ready بحالات التوكن المختلفة) |
| `raw/phase4_startup_stdout.log` / `phase4_startup_stderr.log` | سجلات التطبيق الخام أثناء الاختبار |

## أدلة النسخة المحلية (v2 — القرار المعماري الجديد)

| الملف | المحتوى |
|---|---|
| `raw/phase4v2_authz_test.log` | Jest ‏43/43 (هوية محلية وجلسات وTOTP وإدارة) |
| `raw/phase4v2_authz_typecheck.log` / `phase4v2_authz_build.log` / `phase4v2_authz_lint.log` | فحص وبناء وESLint |
| `raw/phase4v2_openapi_validate.log` | تحقق عقد OpenAPI بعد إضافة مسارات auth/security |
| `raw/phase4_localauth_apply.log` | تطبيق ترحيل المصادقة المحلية وبذرة المصفوفة |
| `raw/phase4_grants_apply.log` / `phase4_grants_apply_v2.log` | تطبيق منح التشغيل (المحاولة الأولى الفاشلة بسبب اسم sequence ثم الناجحة) |
| `raw/phase4v2_fixtures.log` / `phase4v2_localauth_tests.log` / `phase4v2_localauth_results.csv` | اختبارات مخطط المصادقة المحلية 10/10 |
| `raw/phase4v2_startup_smoke.log` | إقلاع محلي كامل 16/16 (دخول/قفل/إنشاء مستخدم/صلاحيات/بووتستراب/خروج) |
| `raw/phase4v2_startup_stdout.log` / `phase4v2_startup_stderr.log` | سجلات التطبيق الخام لاختبار الإقلاع المحلي |

> ملفات v1 أعلاه توثق دفعة Stub السابقة وتاريخياً باقية؛ المصادقة الحالية هي المحلية (v2).

## حدود الأدلة

- المصادقة بـStub محلي فقط؛ لا مزود هوية حقيقي متصل بعد. بوابة G-09 مشروطة بهذا النطاق.
- كل الأسرار (كلمة مرور القاعدة وسر الـStub) بقيت في متغيرات بيئة الجلسة فقط؛ عدّاد ظهورها في السجلات صفر.
- قاعدة البيانات على `127.0.0.1:55432` فقط؛ المثيل الآخر على 5432 لم يُتصل به.
- منح `sbdma_app` وسياسة RLS باقيان مطبقين في `sbdma_test` كحالة تطوير Phase 4؛ أُسقط مخطط حزمة الاختبار فقط.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
