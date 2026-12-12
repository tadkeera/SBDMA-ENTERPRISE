# أدلة المرحلة 12 — فهرس

**المرحلة:** 12 — الاستيراد/التصدير Import/Export
**التاريخ:** 2026-12-12
**التقرير:** `../PHASE_12_PROGRESS_REPORT.md`
**نطاق التنفيذ:** قاعدة الاختبار المعزولة `sbdma_test` على `127.0.0.1:55432` فقط — لا إنتاج ولا بيانات حقيقية. صفوف أدلة HTTP باقية في قاعدة الاختبار للتتبع؛ المستخدمون الاصطناعيون الخمسة عُطّلوا (`DEACTIVATED`) وأُلغيت منح أدوارهم بعد كل تشغيل.

---

## الملفات الخام

| الملف | المحتوى |
|---|---|
| `raw/p12_migration_run.log` | تطبيق ترحيل Phase 12 على `sbdma_test` (تشغيل idempotent) وينتهي بـ `PHASE12_IMPORT_EXPORT_READY: 9 tables, 7 permissions, 3 active SoD rules, document types=10, idempotency write granted` |
| `raw/p12_verification_run.log` | تحقق SQL الشامل داخل معاملة: 14 سطر `PASS` (بنية، منع المنشئ/المراجع عبر SoD، مستقلون مسموحون، تصريح نشط واحد، فرق كمية +5.000 مولّد، رفض تعديل `status_history`، 10 أنواع مستندات، تنفيذ ‏idempotency تحت `sbdma_app`) ثم `ROLLBACK` |
| `raw/p12_import_http_lifecycle.log` | دليل HTTP حقيقي: **54 PASS / 0 FAIL** — دورة كاملة إلى `CLOSED`، ‏Idempotency replay، ‏403 لعدم الصلاحية، ‏403 ‏`SOD_POLICY_BLOCKED` لحالتي إنشاء/مراجعة ومراجعة/اعتماد، ‏409 للاعتماد المكرر والتصريح الثاني، حذف ناعم إداري ‏200 ثم قراءة ‏404 |
| `raw/p12_backend_import_routes.log` | أسطر إقلاع Nest مفرزة: تسجيل `ImportController {/api/v1/import}` ومساراته وإقلاع التطبيق على المنفذ 3000 |
| `raw/backend-jest.log` | ‏Jest كامل: ‏18 حزمة / ‏73 اختبارًا ناجحة (سطر `ERROR` الظاهر هو سجل متوقع من اختبار فلتر الاستثناءات) |
| `raw/backend-typecheck.log` | ‏`tsc --noEmit` ناجح (رمز خروج 0) |
| `raw/backend-lint.log` | ‏`eslint "src/**/*.ts"` ناجح (رمز خروج 0) |
| `raw/backend-build.log` | ‏`nest build` ناجح |
| `raw/openapi-validate.log` | ‏`swagger-cli validate` للعقد الموسّع (20 مسارًا / 23 عملية Import) ناجح |
| `raw/pwa-typecheck.log` | ‏PWA ‏`tsc --noEmit` ناجح (رمز خروج 0) |
| `raw/pwa-vitest.log` | ‏Vitest: ‏13/13 ناجح |
| `raw/pwa-build.log` | ‏PWA ‏`build` ناجح |
| `raw/pwa-e2e.log` | Playwright وضع demo: ‏8/8 ناجح بما فيها `e2e/import.spec.ts` |

> ملاحظة أمانة الأدلة: تشغيل HTTP الأول (قبل التصحيح) رفض المطابقة بسبب `unit_code='CTN'` غير الموجود في `ref.units` (الصحيح `BOX`)، وفشل تنظيفه بقيمة حالة غير مسموحة. صُحّح السكربت فقط وأعيد التشغيل؛ السجل أعلاه هو التشغيل الناجح النظيف (54/54) وهو المعتمد. لا تُحذف صفوف الدليل الأول من قاعدة الاختبار — هي أثر اختبار موثق.

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../../../05_Security_Authorization/Database/SBDMA_Phase12_Import_Export_v1.0.sql` | ترحيل Phase 12 (9 جداول، صلاحيات، شاشات، 3 قواعد SoD، grants) |
| `../../../06_Testing_Validation/Phase_12/SBDMA_Phase12_Import_Export_Verification_v1.0.sql` | فحوص SQL الشاملة (تتراجع بنفسها) |
| `../Tools/import_lifecycle_http.cjs` | دليل HTTP لدورة الحياة الكاملة (يُنشئ مستخدمين اصطناعيين مؤقتين، ينفذ، ثم يعطّلهم) |
| `../../../04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0/contracts/SBDMA_API_v1.0.openapi.yaml` | العقد الموسّع بوحدة Import |

### أوامر إعادة التنفيذ (PowerShell، من جذر المستودع)

```powershell
# 1) الترحيل + التحقق على قاعدة الاختبار (كلمة المرور من ملف محلي غير متتبع؛ لا تُطبع)
$env:PGPASSWORD = (Get-Content 'D:\SBDMA\_local\pgadmin.pass' -Raw).Trim()
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
& $psql -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -X -v ON_ERROR_STOP=1 `
  -f 'SBDMA-Enterprise\05_Security_Authorization\Database\SBDMA_Phase12_Import_Export_v1.0.sql'
& $psql -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -X -v ON_ERROR_STOP=1 `
  -f 'SBDMA-Enterprise\06_Testing_Validation\Phase_12\SBDMA_Phase12_Import_Export_Verification_v1.0.sql'

# 2) الخلفية: بناء واختبارات وعقد (npm.cmd في PowerShell، أو cmd.exe لالتقاط رمز الخروج بدقة)
Set-Location 'D:\SBDMA\SBDMA-Enterprise\04_Backend_API\SBDMA_Authorization_Integration_Backend_v1.0'
npm.cmd run build; npm.cmd run typecheck; npm.cmd run lint
npm.cmd test -- --runInBand
npm.cmd run openapi:validate

# 3) تشغيل الخلفية محليًا على 3000 مقابل sbdma_test ثم دليل HTTP
$pw = (Get-Content 'D:\SBDMA\_local\pgadmin.pass' -Raw).Trim()
$env:DATABASE_URL = 'postgresql://postgres:' + [System.Uri]::EscapeDataString($pw) + '@127.0.0.1:55432/sbdma_test'
$env:PORT = '3000'; $env:NODE_ENV = 'test'
node dist/main.js   # في جلسة منفصلة

$env:P12_DATABASE_URL = $env:DATABASE_URL
$env:P12_API_BASE = 'http://127.0.0.1:3000/api/v1'   # اختياري؛ الافتراضي هذا
node 'D:\SBDMA\SBDMA-Enterprise\09_Reports_And_Documentation\Phase_12\Tools\import_lifecycle_http.cjs'

# 4) الواجهة واختباراتها
Set-Location 'D:\SBDMA\SBDMA-Enterprise\04_Backend_API\sbdma-pwa'
npm.cmd run typecheck; npm.cmd test; npm.cmd run build; npm.cmd run test:e2e
```

### تنبيهات تشغيلية لإعادة التنفيذ

- **المنفذ 5173 قبل E2E الـdemo:** إعداد Playwright يستخدم `reuseExistingServer: !process.env.CI`؛ إن كان خادم `dev:real` قديم يعمل على 5173 سيلتقطه ويفشل دخول demo. أوقف أي Vite قائم على 5173 قبل `npm run test:e2e` محليًا (في CI يُشغَّل خادم demo جديد دائمًا).
- **سقف دخول:** حد ‏Throttle للدخول ‏10/دقيقة؛ السكربت يسجل دخول 5 مستخدمين فقط.
- **بيانات اعتماد السكربت:** كلمات مرور المستخدمين الاصطناعيين تُولَّد عشوائيًا في الذاكرة ولا تُطبع ولا تُخزَّن؛ يُعاد تعيينها عند كل تشغيل على نفس أسماء المستخدمين المشتقة من لاحقة عشوائية.
- **مستورد الاختبار:** يستخدم الدليل مستورد `mdm.importers` النشط الاصطناعي الموجود في `sbdma_test`؛ لا يُنشئ مستوردين جددًا.
- **npm في PowerShell:** استخدم `npm.cmd`، وللتحقق من رمز خروج حقيقي وجّه المخرجات إلى ملف عبر `cmd.exe /d /c` (سطور ‏stderr المتوقعة من بعض الاختبارات تُظهرها PowerShell كأخطاء رغم النجاح).

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
