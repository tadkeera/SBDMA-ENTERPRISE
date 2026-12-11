# أدلة المرحلة 6 — فهرس

**المرحلة:** 6 — التكاملات (SIAMED ملفاتي + إشعارات + جدولة)
**التاريخ:** 2026-12-11
**تقرير التقدم:** `../PHASE_6_PROGRESS_REPORT.md`
**المعمارية:** `../SIAMED_ARCHITECTURE.md`

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/phase6_migration_apply.log` | تطبيق ترحيل مخطط تكامل SIAMED |
| `raw/phase6_authz_typecheck.log` / `phase6_authz_lint.log` / `phase6_authz_build.log` | فحص وبناء ولينت |
| `raw/phase6_authz_test.log` | Jest ‏60/60 |
| `raw/phase6_openapi_validate.log` | تحقق العقد بعد إضافة مسارات التكامل |
| `raw/phase6_fixtures.log` / `phase6_db_tests.log` / `phase6_db_results.csv` | اختبارات SQL ‏6/6 (حماية مرآة وتجاوز التزام) |
| `raw/phase6_etl_load.log` | تشغيل ETL المكيف على DBF اصطناعي (ضخ staging فعلي) |
| `raw/siamed_sample.dbf` / `siamed_sample_utf8.csv` / `siamed_sample_errors.csv` | عينة DBF ‏cp1256 ومخرجات التحويل والتقرير |
| `raw/phase6_startup_smoke.log` | دخان HTTP شامل (مسارات الأعمال السابقة + تدفق الاستيراد الكامل) |
| `raw/phase6_startup_stdout.log` / `phase6_startup_stderr.log` | سجلات التطبيق الخام |

## حدود الأدلة

- لا اتصال حي بـSIAMED ولا بيانات اعتماد مخترعة؛ المصدر ملفات قوالب المالك وعينة DBF اصطناعية مولدة محلياً.
- كل التنفيذ على PostgreSQL في `127.0.0.1:55432` فقط، دون Docker، بصفر أسرار في السجلات.
- أداة ETL المكيفة في `../tools/siamed_dbf_etl.py` مع خريطة الأعمدة `siamed_column_map.json`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
