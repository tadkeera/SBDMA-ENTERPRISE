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
| `raw/g18_pitr_drill.log` | اختبار PITR فعلي: قاعدة أساسية 92.57MB/46.1s، استعادة إلى `2026-12-11 09:56:35+03` على Timeline 2، ‏`rows=1` و`has_after_marker=0`، RTO ‏16.50s |
| `raw/g18_rate_limit.log` | تحديد المعدل فعليًا: 10 محاولات دخول `401` ثم `429`، و`/health/live` دائمًا `200` |
| `raw/g18_sod_verification.log` | مصفوفة v1.0 ‏`APPROVED`، 8 قواعد `SOD-*` نشطة، منع الاعتماد الذاتي `SEGREGATION_OF_DUTIES_VIOLATION` ومنع نفس الكيان `SOD_POLICY_BLOCKED` |
| `raw/g18_monitoring_metrics.log` | لقطة رصد من `ops.monitoring_metrics`: ‏`status=OK`، ‏`matrix_v1=APPROVED`، ‏`active_sod_rules=8`، ‏`wal_failed=0` |
| `raw/g18_backup_basebackup.log` | نسخة أساسية `base_20261211_103810`: ‏76.63MB في 48.14s مع `backup_label=True` |
| `raw/g18_restore_drill_weekly.log` | اختبار استعادة أسبوعي: نسخ واستعادة في 12.06s وتطابق الأعداد ثم حذف قاعدة الحفر |

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../Tools/g17_load_test.mjs` | مولّد الحمل (5 عمال، 20 ثانية، مزيج قراءة) |
| `../Tools/g17_setup_user.cjs` | إعادة تعيين كلمة مرور مستخدم اختباري مؤقتة — لا تُكتب على القرص |
| `../../../06_Testing_Validation/Phase_8/monitoring.ps1` | فحص الرصد الدوري (كل 15 دقيقة) |
| `../../../06_Testing_Validation/Phase_8/backup_pitr.ps1` | النسخ الأساسي اليومي عبر `pg_basebackup` |
| `../../../06_Testing_Validation/Phase_8/restore_drill.ps1` | اختبار الاستعادة الأسبوعي مع مطابقة الأعداد |
| `../../../06_Testing_Validation/Phase_8/SBDMA_Phase8_SoD_Verification_v1.0.sql` | فحوص المصفوفة وSoD والاعتماد الذاتي |
| `../PHASE_8_APPROVAL_RECORD.md` | سجل اعتماد وإغلاق المرحلة 8 وقرارات المالك |

## الترحيلات المرتبطة

- `../../../05_Security_Authorization/Database/SBDMA_Phase8_Audit_Immutability_v1.0.sql`
- `../../../05_Security_Authorization/Database/SBDMA_Phase8_Matrix_SoD_Activation_v1.0.sql`
- `../../../05_Security_Authorization/Database/SBDMA_Phase8_Monitoring_Metrics_v1.0.sql`

## حدود الأدلة

- قياسات الحمل على جهاز تطوير محلي عبر loopback؛ ليست ضمان سعة إنتاجية.
- PITR/WAL مفعّل (`archive_mode=on`، `archive_timeout=60s`) ومختبر باستعادة فعلية؛ أهداف الإنتاج النهائية لـRPO/RTO تحتاج تأكيد المالك.
- المراجعة الأمنية داخلية؛ اختبار الاختراق الخارجي مؤجل بقرار المالك إلى ما قبل الإطلاق الإنتاجي، وPlaywright E2E منوط بـPhase 9.
- أدلة الحمل استُخدم فيها مستخدم اختباري اصطناعي وكلمة مرور مؤقتة لم تُسجَّل.
- ملف النسخة `sbdma_test_phase8.dump` بقي خارج المستودع في `_local/phase8_logs/` (569,630 بايت) لأنه ليس أصلاً مصدرياً.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
