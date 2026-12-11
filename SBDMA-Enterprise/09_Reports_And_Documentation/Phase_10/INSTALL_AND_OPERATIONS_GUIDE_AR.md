# دليل التثبيت والتشغيل — SBDMA Enterprise

**الإصدار:** 1.0 (Phase 10، 2026-12-12)
**النطاق:** تشغيل محلي/تطوير كامل (واجهة حقيقية + خلفية + قاعدة معزولة). النشر الإنتاجي على خوادم الهيئة موثق التصميم في `PRODUCTION_READINESS_AR.md` ولم يُنفذ.

---

## 1. المتطلبات

| المكون | الإصدار المطلوب | ملاحظة |
|---|---|---|
| Node.js | ‏22.x (مُتحقق: v22.24.0) | ‏npm مصاحب |
| PostgreSQL | ‏17.x (مُتحقق: 17.2) | قاعدة واحدة مركزية، مخططات متعددة |
| نظام التشغيل | Windows (الحالي) أو Linux | أوامر Linux في `PRODUCTION_READINESS_AR.md` |
| Git | أحدث | مصدر وحيد للحقيقة |

ممنوعات: لا اتصال بمنفذ 5432 الافتراضي إلا بقاعدة اختبار مخصصة، لا أسرار في المستودع، لا بيانات إنتاج في بيئات التطوير.

---

## 2. إنشاء القاعدة المعزولة (مرة واحدة)

```bash
createdb -h 127.0.0.1 -p 55432 sbdma_test   # أو اسم قاعدة محلي آخر
```

ضبط كلمة مرور المالك محليًا فقط (خارج المستودع، مثل `_local/pgadmin.pass`).

### ترتيب الترحيلات الإلزامي (كل ملف بـ`ON_ERROR_STOP=1` على حدة)

| # | الملف | ملاحظة |
|---:|---|---|
| 1 | `01_Database/Schema/SBDMA_Database_Schema_v2.1.sql` | أو v2.0 ثم `01_Database/Migrations/SBDMA_Database_Migration_v2.0_to_v2.1.sql` |
| 2 | `03_Core_Transaction_Engine/SBDMA_Core_Transaction_Engine_v1.0.sql` | محرك المعاملات الأساسي |
| 3 | `05_Security_Authorization/Database/SBDMA_Security_Database_Extension_v1.0.sql` | توسعة الأمان |
| 4 | `05_Security_Authorization/Database/SBDMA_Local_Authentication_Schema_v1.0.sql` | مصادقة محلية Phase 4 |
| 5 | `05_Security_Authorization/Database/SBDMA_Authorization_Engine_v1.0.sql` | محرك التفويض |
| 6 | `05_Security_Authorization/Database/SBDMA_Authorization_Engine_Corrective_AUTHZ06_v1.0.1.sql` | تصحيح AUTHZ-06 |
| 7 | `05_Security_Authorization/Database/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql` | محول الموارد |
| 8 | `03_Core_Transaction_Engine/SBDMA_Core_Transaction_Engine_v1.1.sql` | إصدار المحرك الحالي (يستبدل دوال v1.0) |
| 9 | `05_Security_Authorization/Database/SBDMA_Runtime_Grants_RLS_v1.0.sql` | منح/RLS وقت تشغيل |
| 10 | `05_Security_Authorization/Database/SBDMA_Siamed_Integration_Schema_v1.0.sql` | مخطط SIAMED الملفاتي |
| 11 | `05_Security_Authorization/Database/SBDMA_Phase5_Api_Support_v1.0.sql` ثم `…Phase5b…` | دعم واجهات الخلفية |
| 12 | `…/SBDMA_Phase8_Audit_Immutability_v1.0.sql` | تدقيق append-only ‏(G-14) |
| 13 | `…/SBDMA_Phase8_Matrix_SoD_Activation_v1.0.sql` | اعتماد المصفوفة وتفعيل SoD |
| 14 | `…/SBDMA_Phase8_Monitoring_Metrics_v1.0.sql` | عرض `ops.monitoring_metrics` |

نموذج تنفيذ (PowerShell/Windows أو bash بعد تكييف المسارات):

```powershell
$env:PGPASSWORD = (Get-Content '_local\pgadmin.pass' -Raw).Trim()
& 'C:\Program Files\PostgreSQL\17\bin\psql.exe' -h 127.0.0.1 -p 55432 -U postgres -d sbdma_test -v ON_ERROR_STOP=1 -f '<path-to-file>.sql'
```

بيئة اختبار جاهزة للترحيلات 1–7 مرقّمة في: `06_Testing_Validation/Authorization_Integration_Test_Environment_v1.0/migrations/`.

### تفعيل أرشفة WAL ‏(PITR)

```sql
ALTER SYSTEM SET archive_mode = 'on';
ALTER SYSTEM SET archive_command = 'copy /Y "%p" "<archive-dir>\%f"';  -- Windows؛ على Linux: cp
ALTER SYSTEM SET archive_timeout = '60s';
-- ثم إعادة تشغيل PostgreSQL والتحقق: SHOW archive_mode; SELECT * FROM pg_stat_archiver;
```

---

## 3. متغيرات البيئة (الخلفية A)

| المتغير | مطلوب | افتراضي | الوصف |
|---|---|---|---|
| `DATABASE_URL` | نعم | — | ‏`postgresql://<user>:<url-encoded-pw>@127.0.0.1:55432/sbdma_test` |
| `PORT` | لا | ‏3000 | منفذ الخلفية |
| `AUTH_MFA_ENCRYPTION_KEY` | عند تفعيل MFA | — | ‏64 رقمًا hex (32 بايت) |
| `CORS_ORIGINS` | نعم للإنتاج المحلي | — | قائمة مفصولة بفاصلة، مثال: `http://localhost:5173,http://127.0.0.1:5173` |
| `THROTTLE_LIMIT` | لا | ‏300 | طلب/دقيقة/IP عام |
| `THROTTLE_TTL_MS` | لا | ‏60000 | نافذة تحديد المعدل |
| `NODE_ENV` | لا | — | ‏`test`/`development`/`production` (لا أسرار افتراضية) |

الواجهة: `VITE_DEMO=1` فقط لوضع العرض الاصطناعي (عبر `--mode demo`)؛ `VITE_BASE=/SBDMA-ENTERPRISE/` لبناء GitHub Pages؛ وكيل `/api` يشير إلى `http://127.0.0.1:3000`.

---

## 4. التشغيل الكامل محليًا (حقيقي، كل الواجهات)

```powershell
# 1) PostgreSQL على 55432 (مثال Windows)
& 'C:\Program Files\PostgreSQL\17\bin\postgres.exe' -D 'D:\SBDMA\_local\pgdata'

# 2) الخلفية الأساسية (منفذ 3000)
cd SBDMA-Enterprise\04_Backend_API\SBDMA_Authorization_Integration_Backend_v1.0
$env:DATABASE_URL = 'postgresql://postgres:<pw>@127.0.0.1:55432/sbdma_test'
$env:PORT = '3000'; $env:CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173'
$env:AUTH_MFA_ENCRYPTION_KEY = '<64 hex>'
npm ci; npm run build; node dist/main.js

# 3) الواجهة الحقيقية (منفذ 5173)
cd ..\sbdma-pwa
npm ci; npm run dev:real
```

- الرابط: **http://localhost:5173/** (أو `http://127.0.0.1:5173/`).
- التحقق: ‏`GET /api/v1/health/live` ‏(200)، دخول مستخدم اختبار حقيقي، تنقل كل الأقسام.
- الخلفية الثانية (`SBDMA_Backend_Services_v1.0`) حزمة CI/مرجعية مستقلة؛ لا تخدم الواجهة (الوكيل على 3000 = الخلفية الأساسية). يمكن تشغيلها على منفذ آخر بنفس المتغيرات للفحص.
- وضع العرض دون خلفية: `npm run dev` (‏`--mode demo`، دخول `demo/demo`، بيانات اصطناعية موسومة).
- بناء النشر الثابت: `npm run build:pages` ‏(ينشره GitHub Pages تلقائيًا عند الدفع إلى `main`).

إنشاء أول مسؤول: نقطة `POST /api/v1/auth/bootstrap-admin` موجودة لإنشاء المسؤول الأول على قاعدة فارغة؛ بعدها تدار الحسابات من واجهة إدارة الأمن. مستخدمو الاختبار الاصطناعيون (مثل `phase4_active`) من بذور بيئات الاختبار فقط — لا تُنقل أسرارهم للإنتاج.

---

## 5. التشغيل المجدول (محلي)

| المهمة | السكربت | الجدول المحلي الحالي |
|---|---|---|
| الرصد | `06_Testing_Validation/Phase_8/monitoring.ps1` | كل 15 دقيقة (`SBDMA-Phase8-Monitoring`) |
| نسخة أساسية PITR | `…/backup_pitr.ps1` | يوميًا 02:00 (`SBDMA-Phase8-DailyBackup`) |
| اختبار استعادة | `…/restore_drill.ps1` | أسبوعيًا الجمعة 03:00 (`SBDMA-Phase8-WeeklyRestoreDrill`) |

على Linux تُستبدل المهام المجدولة بـ`systemd timers` أو `cron` بنفس السكربتات بعد تكييف مسارات `psql/pg_basebackup`.

---

## 6. فحوص بعد الإقلاع

1. `curl http://127.0.0.1:3000/api/v1/health/live` → ‏200.
2. فتح http://localhost:5173/ → توجيه لصفحة الدخول عند غياب جلسة.
3. تسجيل دخول مستخدم اختبار → لوحة المتابعة وشارة المصفوفة `APPROVED`.
4. فحص رصد: `monitoring.ps1` يعطي `status=OK`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
