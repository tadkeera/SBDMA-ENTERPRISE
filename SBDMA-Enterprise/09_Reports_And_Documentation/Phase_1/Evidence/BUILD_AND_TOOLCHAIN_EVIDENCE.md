# دليل أدلة البناء والأدوات — Phase 1

**التاريخ:** 2026-12-10
**النطاق:** نسخة تحقق معزولة فقط — الشجرة المعتمدة **لم تُعدّل**

---

## 1. المسارات

| العنصر | المسار |
|---|---|
| الشجرة المعتمدة | `D:\SBDMA\SBDMA-Enterprise\04_Backend_API\SBDMA_Authorization_Integration_Backend_v1.0` |
| نسخة التحقق | `D:\SBDMA\_local\build_check\backend` |
| سجل التثبيت | `Evidence/npm_install.log` |
| سجل البناء | `Evidence/npm_build.log` |
| سجل التشغيل | `Evidence/startup_nest.log` |

---

## 2. الأدوات

| الأداة | الأمر | النتيجة |
|---|---|---|
| Node.js | `C:\Program Files\nodejs\node.exe --version` | `v22.24.0` |
| npm | `C:\Program Files\nodejs\npm.cmd --version` | `10.9.9` |
| Git | `git --version` | `2.47.1` |
| PostgreSQL | اتصال `127.0.0.1:55432` | 17.2، `sbdma_test` فارغة |

**ملاحظة بيئية:** عملية الشل الموروثة لا تحتوي `C:\Program Files\nodejs` في
`PATH`؛ يلزم إضافته صراحةً قبل أوامر npm/nest. هذا قيد بيئي لا عيب في المشروع.

---

## 3. التصحيحان المطبقان في نسخة التحقق فقط

### 3.1 تبعية OpenAPI

```diff
-    "openapi-generator-cli": "^2.15.0",
+    "@openapitools/openapi-generator-cli": "^2.15.0",
```

**السبب:** الحزمة `openapi-generator-cli` على npm بإصدار `1.0.0` فقط، ولا يوجد
`2.15.0`. الحزمة النشطة هي `@openapitools/openapi-generator-cli`.

### 3.2 نوع استعلام قاعدة البيانات

```diff
-import { Pool, PoolClient } from 'pg';
+import { Pool, PoolClient, QueryResultRow } from 'pg';
...
-  async query<T = unknown>(sql: string, values: unknown[] = []) {
+  async query<T extends QueryResultRow = QueryResultRow>(sql: string, values: unknown[] = []) {
```

**السبب:** `pg` يفرض `T extends QueryResultRow`؛ الخطأ `TS2344` يمنع البناء.

---

## 4. تسلسل التنفيذ والنتائج

| # | الأمر | النتيجة |
|---:|---|---|
| 1 | `npm install --no-audit --no-fund` على الحزمة الأصلية | **FAIL** — `ETARGET openapi-generator-cli@^2.15.0` |
| 2 | نفس الأمر بعد التصحيح 3.1 | **PASS** — 688 حزمة، 9 دقائق، `exit=0` |
| 3 | `npm run build` | **FAIL** — `TS2344` في `database.service.ts:24` |
| 4 | نفس الأمر بعد التصحيح 3.2 | **PASS** — `exit=0`، 79 ملفاً في `dist/` |
| 5 | `node dist/main.js` (PORT=3101) | **PASS** — 12 وحدة، المساران مسجلان |
| 6 | `GET http://127.0.0.1:3101/api/v1/health/live` | **200** — `{"status":"ok"}` |
| 7 | `npm run lint` | **FAIL** — `eslint` غير مثبت ولا توجد تبعية/إعداد في `package.json` |
| 8 | إيقاف العملية | تم — لا خدمة متروكة |

---

## 5. ما لا يثبته هذا الدليل

- لا يثبت أن الشجرة المعتمدة تُبنى كما هي (العيبان لا يزالان).
- لا يثبت صحة منطق الأعمال أو التفويض.
- لا يثبت أي اتصال بقاعدة بيانات أو تنفيذ SQL.
- لا يثبت اختبارات API أو أداء أو أمن.
- لا يثبت تشغيل Docker — انظر `DOCKER_INSTALL_ATTEMPT.md`.

**الخلاصة:** دليل بناء وتشغيل هيكلي فقط، بعد تصحيحين موثقين، في نسخة معزولة.

---

## 6. Docker Desktop

مثبّت Docker Desktop نُزّل كاملاً (`605,010,864` بايت) وتحقّق توقيعه الرقمي
(`CN=Docker Inc`)، لكن التثبيت **محجوب** لغياب الصلاحيات الإدارية وWSL2/Hyper-V.
التفصيل والأدلة في `DOCKER_INSTALL_ATTEMPT.md`.
