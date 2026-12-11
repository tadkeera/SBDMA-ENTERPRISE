# أدلة المرحلة 5 — فهرس

**المرحلة:** 5 — الوحدات الأساسية وواجهات API
**التاريخ:** 2026-12-11
**تقرير التقدم:** `../PHASE_5_PROGRESS_REPORT.md`

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/phase5_authz_typecheck.log` | فحص الأنواع لحزمة التفويض |
| `raw/phase5_authz_lint.log` | ESLint |
| `raw/phase5_authz_build.log` | بناء Nest (175 ملف `dist`) |
| `raw/phase5_authz_test.log` | Jest ‏51/51 في 12 حزمة |
| `raw/phase5_openapi_validate.log` | تحقق عقد OpenAPI |
| `raw/phase5_support_apply.log` | تطبيق ترحيل دعم Phase 5 (Outbox ومنح قراءة) |
| `raw/phase5_startup_smoke.log` | دخان HTTP تكامل 22/22 (كل الشرائح) |
| `raw/phase5_startup_stdout.log` / `phase5_startup_stderr.log` | سجلات التطبيق الخام أثناء الدخان |

## أدلة استكمال Phase 5b

| الملف | المحتوى |
|---|---|
| `raw/phase5b_authz_typecheck.log` / `phase5b_authz_lint.log` / `phase5b_authz_build.log` | فحص وبناء ولينت بعد الاستكمال |
| `raw/phase5b_authz_test.log` | Jest ‏55/55 في 13 حزمة |
| `raw/phase5b_openapi_validate.log` | تحقق العقد بعد إضافة كل مسارات 5b |
| `raw/phase5b_support_apply.log` | تطبيق ترحيل دعم Phase 5b |
| `raw/phase5b_startup_smoke.log` | دخان HTTP ‏35/35 شامل الشرائح المتبقية |
| `raw/phase5b_startup_stdout.log` / `phase5b_startup_stderr.log` | سجلات التطبيق الخام لدخان 5b |

## حدود الأدلة

- كل التنفيذ محلي عبر Node.js دون Docker على PostgreSQL `127.0.0.1:55432` فقط، ببيانات اصطناعية مولدة لكل تشغيل.
- لا أسرار في أي سجل (عدّاد ظهور كلمات المرور والتوكنات صفر).
- البناء في نسخة معزولة خارج الشجرة المعتمدة.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
