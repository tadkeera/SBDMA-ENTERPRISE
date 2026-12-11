# أدلة المرحلة 8 — فهرس

**المرحلة:** 8 — الأمن والأداء والرصد
**التاريخ:** 2026-12-11
**التقرير:** `../PHASE_8_PROGRESS_REPORT.md`
**نطاق التنفيذ:** قاعدة `sbdma_test` على `127.0.0.1:55432` فقط — لا إنتاج ولا بيانات حقيقية.

---

## الملفات

| الملف | المحتوى |
|---|---|
| `raw/g14_audit_immutability.log` | رفض UPDATE/DELETE/TRUNCATE على جداول التدقيق، سماح INSERT، وأعداد التصدير والبصمة |
| `raw/g14_security_events_export.csv` | تصدير 66 حدثاً أمنياً (بيانات اصطناعية) عبر `audit.export_security_events_v1` |
| `raw/g15_backup_restore.log` | نسخ `pg_dump` واستعادة إلى قاعدة حفر ومطابقة الأعداد ثم الحذف |
| `raw/sec06_dependency_audit.log` | فحص الاعتماديات قبل ترقية الواجهة (2 حرجة/2 عالية/4 متوسطة) |
| `raw/sec06_dependency_reaudit.log` | إعادة الفحص بعد الترقية: الواجهة 0، والخلفيتان 30 متوسطة أدوات تطوير |
| `raw/sec06_prod_dependency_audit.log` | فحص اعتماديات الإنتاج فقط (`--omit=dev`): 0 للخلفيتين |
| `raw/sec06_secret_scan.log` | مسح أنماط الأسرار في 529 ملفاً متتبعاً: 0 اعتماديات، و4 قوالب اتصال موثقة |
| `raw/g17_load_summary.json` | ملخص الحمل: 2,320 طلباً، 0 أخطاء، p50/p95/p99 |
| `raw/g17_load_requests.csv` | تفاصيل كل طلب في اختبار الحمل (هدف، حالة، زمن) |
| `raw/pwa_typecheck_after_upgrade.log` | فحص الأنواع بعد ترقية Vite/Vitest/Router |
| `raw/pwa_test_after_upgrade.log` | Vitest ‏12/12 بعد الترقية |
| `raw/pwa_build_after_upgrade.log` | بناء Vite 8 الإنتاجي |

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../Tools/g17_load_test.mjs` | مولّد الحمل (5 عمال، 20 ثانية، مزيج قراءة) |
| `../Tools/g17_setup_user.cjs` | إعادة تعيين كلمة مرور مستخدم اختباري مؤقتة — لا تُكتب على القرص |

## الترحيل المرتبط

`../../../05_Security_Authorization/Database/SBDMA_Phase8_Audit_Immutability_v1.0.sql`

## حدود الأدلة

- قياسات الحمل على جهاز تطوير محلي عبر loopback؛ ليست ضمان سعة إنتاجية.
- لا PITR/WAL؛ النسخ المنطقي هو خط الأساس الحالي.
- المراجعة الأمنية داخلية؛ لا اختبار اختراق خارجي ولا Playwright E2E بعد.
- أدلة الحمل استُخدم فيها مستخدم اختباري اصطناعي وكلمة مرور مؤقتة لم تُسجَّل.
- ملف النسخة `sbdma_test_phase8.dump` بقي خارج المستودع في `_local/phase8_logs/` (569,630 بايت) لأنه ليس أصلاً مصدرياً.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
