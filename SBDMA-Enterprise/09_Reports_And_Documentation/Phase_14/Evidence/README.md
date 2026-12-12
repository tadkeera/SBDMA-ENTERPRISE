# أدلة المرحلة 14 — فهرس

**المرحلة:** 14 — محرك المخزون + التحريز والحجر Inventory + Holds/Quarantine
**التاريخ:** 2026-12-12
**التقرير:** `../PHASE_14_PROGRESS_REPORT.md`
**نطاق التنفيذ:** قاعدة الاختبار المعزولة `sbdma_test` على `127.0.0.1:55432` فقط — لا إنتاج ولا بيانات حقيقية. صفوف أدلة HTTP باقية في قاعدة الاختبار للتتبع (تشغيلة `LOT-P14-7ca5da` وموقعها الفرعي)؛ المستخدمون الاصطناعيون الأربعة عُطّلوا (`DEACTIVATED`) وأُلغيت منح أدوارهم.

---

## الملفات الخام

| الملف | المحتوى |
|---|---|
| `raw/p14_migration_run.log` | تطبيق ترحيل Phase 14 على `sbdma_test` (idempotent) وينتهي بـ `PHASE14_INVENTORY_HOLDS_READY: 4 logistics tables + hold_events, 16 inventory permissions, 4 active SoD rules, quarantined bucket present` |
| `raw/p14_verification_run.log` | تحقق SQL الشامل داخل معاملة تراجعية: كل سطور `PASS` (بنية، استلام/صرف، رفض الصرف الزائد، تحويل وتسوية، حجر، منع اعتماد التحريز الذاتي، اعتماد مستقل، تاريخ قرارات، رفض تحريز، منع تطبيق الجرد الذاتي، تطبيق فروقات، ‏append-only للدفتر وسجل التحريز) + تنفيذ ‏idempotency تحت `sbdma_app` |
| `raw/p14_inventory_http_lifecycle.log` | دليل HTTP حقيقي: **56 PASS / 0 FAIL** — إنشاء تشغيلة وموقع فرعي، استلام ‏200 وتكراره، صرف ‏50 وتكراره، رفض صرف زائد ‏409، تحويل ‏40، تسويتان ±5، حجر ‏25 وتحرير جزئي ‏10، طلب تحريز معلّق ثم اعتماد مستقل وتحرير جزئي ‏8 وكلي، منع اعتماد ذاتي ‏403 ‏`SOD_POLICY_BLOCKED` للتحريز والجرد، جرد بفرق −3 طُبّق مستقلًا، دفتر بأنواعه التسعة وملف تتبع بموقعين |
| `raw/p14_backend_inventory_routes.log` | أسطر إقلاع Nest مفرزة لمسارات `/api/v1/inventory/*` وإقلاع التطبيق على المنفذ 3000 |
| `raw/backend-jest.log` | ‏Jest كامل: ‏20 حزمة / ‏87 اختبارًا ناجحة (سطر `ERROR` الظاهر سجل متوقع من اختبار فلتر الاستثناءات) |
| `raw/backend-typecheck.log` | ‏`tsc --noEmit` ناجح (رمز خروج 0) |
| `raw/backend-lint.log` | ‏`eslint "src/**/*.ts"` ناجح (رمز خروج 0) |
| `raw/backend-build.log` | ‏`nest build` ناجح |
| `raw/openapi-validate.log` | ‏`swagger-cli validate` للعقد بعد إضافة 23 عملية مخزون جديدة ناجح |
| `raw/pwa-typecheck.log` | ‏PWA ‏`tsc --noEmit` ناجح (رمز خروج 0) |
| `raw/pwa-vitest.log` | ‏Vitest: ‏14/14 ناجح |
| `raw/pwa-build.log` | ‏PWA ‏`build` ناجح |
| `raw/pwa-e2e.log` | Playwright وضع demo: ‏10/10 ناجح بما فيها `e2e/inventory.spec.ts` الجديد |

> ملاحظات أمانة: (1) تشغيل تحقق SQL الأول سقط عند مراجعة جرد بأسطر غير معدودة — عيب في سكربت التحقق لا في المحرك، صُحّح السكربت بتسجيل كل أسطر اللقطة وأعيد بنجاح؛ السجل هنا هو الناجح النظيف. (2) أنواع حركات النقل القديمة في الدفتر التاريخي لم تتغير؛ الحركة الجديدة `ISSUE` مميزة عنها.

## أدوات إعادة التنفيذ

| الملف | الاستخدام |
|---|---|
| `../../../05_Security_Authorization/Database/SBDMA_Phase14_Inventory_Holds_v1.0.sql` | ترحيل Phase 14 (حاوية حجر، جداول جديدة، دوال محرك، سجل قرارات، صلاحيات/SoD) |
| `../../../06_Testing_Validation/Phase_14/SBDMA_Phase14_Inventory_Holds_Verification_v1.0.sql` | فحوص SQL الشاملة (تتراجع بنفسها) |
| `../Tools/inventory_holds_http.cjs` | دليل HTTP لدورة المخزون/التحريز/الحجر/الجرد (يُنشئ مستخدمين اصطناعيين وموقعًا فرعيًا وتشغيلة، ثم يعطّل المستخدمين) |
| `../../../04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0/contracts/SBDMA_API_v1.0.openapi.yaml` | العقد الموسّع بعمليات المخزون الجديدة |

### أوامر إعادة التنفيذ (PowerShell، من جذر المستودع)

```powershell
# 1) الترحيل + التحقق على قاعدة الاختبار (كلمة المرور من ملف محلي غير متتبع؛ لا تُطبع)
$env:PGPASSWORD = (Get-Content 'D:\SBDMA\_local\pgadmin.pass' -Raw).Trim()
$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
& $psql -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -X -v ON_ERROR_STOP=1 `
  -f 'SBDMA-Enterprise\05_Security_Authorization\Database\SBDMA_Phase14_Inventory_Holds_v1.0.sql'
& $psql -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -X -v ON_ERROR_STOP=1 `
  -f 'SBDMA-Enterprise\06_Testing_Validation\Phase_14\SBDMA_Phase14_Inventory_Holds_Verification_v1.0.sql'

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

$env:P14_DATABASE_URL = $env:DATABASE_URL
$env:P14_API_BASE = 'http://127.0.0.1:3000/api/v1'   # اختياري؛ الافتراضي هذا
node 'D:\SBDMA\SBDMA-Enterprise\09_Reports_And_Documentation\Phase_14\Tools\inventory_holds_http.cjs'

# 4) الواجهة واختباراتها
Set-Location 'D:\SBDMA\SBDMA-Enterprise\04_Backend_API\sbdma-pwa'
npm.cmd run typecheck; npm.cmd test; npm.cmd run build; npm.cmd run test:e2e
```

### تنبيهات تشغيلية لإعادة التنفيذ

- **المنفذ 5173 قبل E2E الـdemo:** أوقف أي Vite قائم على 5173 قبل `npm run test:e2e` محليًا (`reuseExistingServer` خارج CI يلتقط الخادم القديم).
- **سقف دخول:** حد ‏Throttle للدخول ‏10/دقيقة؛ السكربت يسجل دخول 4 مستخدمين فقط.
- **بيانات السكربت:** يختار LOC-A/LOC-B وأول عرض منتج من بيانات الاختبار القائمة وينشئ موقعًا فرعيًا وتشغيلة جديدين بلاحقة عشوائية؛ كلمات المرور في الذاكرة فقط.
- **مواقع بلا منشأة:** دوال المحرك تشترط موقعًا مرتبطًا بمنشأة نشطة (`RESOURCE_LOCATION_NOT_MAPPED_TO_ACTIVE_FACILITY`) — المواقع الجديدة تشغيليًا يجب أن تحمل `facilityId`.
- **npm في PowerShell:** استخدم `npm.cmd`، وللتحقق من رمز الخروج وجّه المخرجات لملف عبر `cmd.exe /d /c`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
