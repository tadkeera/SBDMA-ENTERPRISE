# تقرير تقدم المرحلة 12 — الاستيراد/التصدير Import/Export

**المرحلة:** 12
**التاريخ:** 2026-12-12
**الحالة:** **مغلقة ومعتمدة (2026-12-12)** — اعتمدها مالك المشروع (`PHASE_12_APPROVAL_RECORD.md`)؛ التصنيف التقني وفق البند 21 يبقى **IMPLEMENTED — EXTERNAL INTEGRATION PENDING** (لا «COMPLETE» ولا نشر إنتاجي؛ انظر القسم 4)
**الأساس:** توجيه المالك (2026-12-12): «البدء بـ Import/Export ثم Registration»، وتحليل الفجوات في `MASTER_PROMPT_GAP_ANALYSIS_AR.md`
**النطاق:** بيئة اختبار محلية معزولة فقط (`127.0.0.1:55432/sbdma_test`) — لا إنتاج ولا بيانات حقيقية

---

## 1. الملخص التنفيذي

| البند | النتيجة | الدليل |
|---|---|---|
| نموذج البيانات | **منفّذ**: مخطط `import` بـ9 جداول + إعادة استخدام `mdm.importers` كبيانات رئيسية للمستوردين (لا جدول مكرر) | `SBDMA_Phase12_Import_Export_v1.0.sql` |
| الترحيل | **ناجح وقابل لإعادة التشغيل** (idempotent): ‏9 جداول، `direction` ‏IMPORT/EXPORT، ‏`difference_quantity` مولّد، ‏triggers، ‏grants، ‏10 أنواع مستندات شحن، ‏7 صلاحيات، شاشات، ‏3 قواعد SoD | `Evidence/raw/p12_migration_run.log` |
| خدمات الخلفية | **منفّذة**: `ImportCommandService` / `ImportQueryService` / DTOs / متحكم `/import` مسجّل في `app.module.ts` | `src/modules/import/` |
| عقد API | **موسّع ومُتحقق**: 20 مسارًا / 23 عملية Import بوسم `Import` + 13 مخططًا؛ `swagger-cli validate` ناجح | `contracts/SBDMA_API_v1.0.openapi.yaml`، ‏`Evidence/raw/openapi-validate.log` |
| التفويض وSoD | **منفّذ ومُتحقق HTTP وSQL**: فصل الصلاحيات + منع الاعتماد الذاتي (3 قواعد `SOD-IMP-*`) | `Evidence/raw/p12_import_http_lifecycle.log`، ‏`p12_verification_run.log` |
| دورة الحياة HTTP | **54/54 PASS**: إنشاء ← تحديث مسودة ← تقديم ← مراجعة مستقلة ← اعتماد ← تصريح ← مستند والتحقق منه ← بيان جمركي ← وصول ← تفتيش ← مطابقة كمية (+5.250) ← إفراج تنظيمي ← إغلاق (`CLOSED`) + ‏Idempotency replay + ‏Soft-delete إداري | `Evidence/raw/p12_import_http_lifecycle.log` |
| تحقق SQL | **كل الفحوص PASS** داخل معاملة تتراجع (ROLLBACK): بنية، منع المنشئ/المراجع، تصريح نشط واحد، فرق كمية، ‏append-only، ‏idempotency تحت `sbdma_app` | `Evidence/raw/p12_verification_run.log` |
| الواجهة | **عاملة**: `/import` بأربعة تبويبات (الطلبات، التصاريح، مستندات الشحنات، المستوردون) وإجراءات مشروطة بالصلاحية والحالة | `ImportPage.tsx`، Playwright E2E ‏8/8 |
| اختبارات آلية | **كلها خضراء**: Backend Jest ‏18 حزمة/‏73 اختبارًا؛ PWA Vitest ‏13/13؛ Playwright ‏8/8؛ typecheck/lint/build للطرفين | `Evidence/raw/backend-*.log`، ‏`pwa-*.log` |

طلب الدليل الرئيسي في التشغيل الناجح: `IMP-20261212-17ABF21B` (`cac879f8-a60e-4a30-9e0e-e38dbef53e02`) — الحالة النهائية `CLOSED`، و18 إدخالًا في سجل الحالات، وواحد من كل سجل دورة حياة (تصريح، مستند شحنة، بيان جمركي، وصول، تفتيش، مطابقة، إفراج). بقيت صفوف الأدلة في `sbdma_test` لأغراض التتبع بعد تعطيل المستخدمين الاصطناعيين وإلغاء منح أدوارهم.

## 2. دورة الحياة والتفويض

الحالات: `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → PERMIT_ISSUED → ARRIVED → INSPECTED → RELEASED → CLOSED`، مع `REJECTED/CANCELLED`.

| الخطوة | الصلاحية | ملاحظة تنفيذ |
|---|---|---|
| إنشاء/تعديل مسودة/إلغاء | `import.create` / `import.update` | ‏`IMPORT_OFFICER`؛ التعديل للمسودة فقط |
| تقديم | `import.submit` | من `DRAFT` فقط |
| مراجعة (إحالة أو إرجاع لمسودة) | `import.review` | ‏`SECTION_HEAD` (تعيين مبدئي — انظر القسم 5) |
| اعتماد/رفض/إغلاق/إصدار وإلغاء تصريح/إفراج تنظيمي | `import.approve` | ‏`DEPT_DIRECTOR` (تعيين مبدئي) |
| إرفاق مستند شحنة | `import.create` | يربط مستندًا قائمًا أو ينشئ سجل مستند جديدًا بحالة `PENDING` |
| التحقق من مستند شحنة / تفتيش شحنة / مطابقة كمية | `import.review` | المطابقة تحسب الفرق وتوسمه `BALANCED` أو `DISCREPANCY` |
| بيان جمركي / وصول | `import.update` | الوصول ينقل الطلب إلى `ARRIVED` |
| حذف ناعم (استرداد إداري) | `import.delete` | ‏`SYS_ADMIN`؛ لطلب `DRAFT/CANCELLED` فقط |

قواعد منع التضارب (SoD) النشطة على نفس الكيان: `SOD-IMP-CREATE-REVIEW` و`SOD-IMP-CREATE-APPROVE` و`SOD-IMP-REVIEW-APPROVE`. أثبت الدليل HTTP أن المنشئ لا يستطيع المراجعة، والمراجع لا يستطيع الاعتماد، وأن مستخدمًا واحدًا يملك الأدوار الثلاثة يُمنع في الحالتين (`403 SOD_POLICY_BLOCKED`) — إضافة إلى منع فصل الصلاحيات ذاته (`403 PERMISSION_DENIED`).

كل أمر يُمرَّر بمفتاح `Idempotency-Key`، ويُسجَّل في `security.authorization_action_history` و`import.status_history` (‏append-only بtrigger ومنع صلاحيات) و`audit.outbox_events` داخل نفس المعاملة مع `security.require_permission` في PostgreSQL.

## 3. بوابات التحقق (نتائج فعلية)

| الفحص | النتيجة | ملف الدليل |
|---|---|---|
| ترحيل Phase 12 على `sbdma_test` (تشغيلان متتاليان) | ناجح؛ ‏`PHASE12_IMPORT_EXPORT_READY: 9 tables, 7 permissions, 3 active SoD rules, document types=10` | `p12_migration_run.log` |
| تحقق SQL الشامل (معاملة تراجعية) | كل الفحوص `PASS` + ‏idempotency تحت `sbdma_app`، ثم `ROLLBACK` | `p12_verification_run.log` |
| Backend: `build` / `typecheck` / `lint` | ناجحة (رمز خروج ‏0) | `backend-build.log`، ‏`backend-typecheck.log`، ‏`backend-lint.log` |
| Backend: Jest ‏`--runInBand` | ‏**18 حزمة / 73 اختبارًا PASS** (منها 5 لوحدة Import) | `backend-jest.log` |
| OpenAPI: ‏`swagger-cli validate` | ناجح | `openapi-validate.log` |
| الخلفية تحمل مسارات Import | ‏`ImportController {/api/v1/import}` ومساراتها مسجلة عند الإقلاع على المنفذ 3000 | `p12_backend_import_routes.log` |
| دليل HTTP لدورة الحياة | **54 PASS / 0 FAIL** (تشغيل ثانٍ مصحح؛ انظر القسم 6) | `p12_import_http_lifecycle.log` |
| PWA: ‏`typecheck` / ‏Vitest / ‏`build` | ناجحة؛ ‏13/13 اختبار وحدة | `pwa-typecheck.log`، ‏`pwa-vitest.log`، ‏`pwa-build.log` |
| PWA: Playwright E2E (وضع demo) | ‏**8/8 PASS** بما فيها `e2e/import.spec.ts` | `pwa-e2e.log` |

## 4. مطابقة «تعريف الإنجاز» §21 من البرومبت الرئيسي

ينص §21 على أن الوحدة لا تُعد مكتملة بمجرد وجود صفحاتها أو جداولها، وتُوسم `COMPLETE` فقط عند استيفاء البنود الاثني عشر، وأن الوحدة ذات الاعتماد الخارجي الناقص تُوسم **IMPLEMENTED — EXTERNAL INTEGRATION PENDING** ولا تُوسم `COMPLETE` أبدًا.

| # | بند §21 | الحالة في Phase 12 | الدليل / القيد |
|---|---|---|---|
| 1 | المتطلبات موثقة | مستوفى | قرار المالك 2026-12-12 + نطاق Phase 12 في `MASTER_PROMPT_GAP_ANALYSIS_AR.md` + رأس ملف الترحيل |
| 2 | نموذج البيانات منفّذ | مستوفى | 9 جداول في مخطط `import` + `mdm.importers` قائم |
| 3 | الترحيلات تنجح | مستوفى | تشغيلان ناجحان على `sbdma_test` (`p12_migration_run.log`) |
| 4 | خدمات الأعمال منفّذة | مستوفى | `import-command.service.ts` / `import-query.service.ts` |
| 5 | عقود API منفّذة | مستوفى | 23 عملية موثقة ومُتحقق منها (`openapi-validate.log`) + مسارات حقيقية مُقلعة |
| 6 | التفويض مُنفّذ | مستوفى مع قيد موثق | ‏Guard + ‏`require_permission` + ‏SoD؛ **القيد:** تعيين `SECTION_HEAD` مراجعًا و`DEPT_DIRECTOR` معتمِدًا خيار مبدئي معتمد من المالك بانتظار تثبيته في مراجعة المصفوفة الرسمية التالية (ليس تعديلًا على Matrix v1.0) |
| 7 | سلامة المعاملات مختبرة | مستوفى | تحقق SQL تراجعي + ‏replay ‏Idempotency + رفض الاعتماد المكرر وإصدار التصريح الثاني (‏409) عبر HTTP |
| 8 | سلوك التدقيق مُتحقق | مستوفى | ‏`status_history` ‏append-only (‏trigger + منع امتياز على `sbdma_app`)، ‏`authorization_action_history`، ‏outbox؛ ‏18 إدخالًا في الدليل |
| 9 | واجهات المستخدم عاملة | مستوفى في نطاق الاختبار | `/import` بأربعة تبويبات وإجراءات حالة/صلاحية؛ Playwright demo ‏8/8. **القيد:** لم يُنفّذ E2E بوضع `dev:real` لصفحة الاستيراد بعد (الخلفية مُثبتة بـHTTP منفصلًا) |
| 10 | الاختبارات الآلية ناجحة | مستوفى محليًا | Jest ‏73/73، Vitest ‏13/13، E2E ‏8/8، typecheck/lint/build — بانتظار تأكيد CI على `main` |
| 11 | الوثائق محدّثة | مستوفى في هذا الالتزام | هذا التقرير + `Evidence/README.md` + فهرس الأدلة الخام |
| 12 | التكامل مع الوحدات المعتمِدة مُتحقق | مستوفى داخليًا مع قيد خارجي | روابط مُثبتة HTTP/SQL مع `mdm.importers` و`documents` و`inspection.inspections` (اختياري) و`ref.units` ومحرك ‏Idempotency والتدقيق/outbox. **القيد الخارجي:** لا اتصال حي بأنظمة خارجية (SIAMED الحي للبيانات الرئيسية، أنظمة الجمارك) — أنظمة الطرف الخارجي غير متوفرة/غير مفوَّضة بعد |

**الخلاصة وفق §21 حرفيًا:** البنود 1–5 و7–8 مستوفاة بأدلة فعلية على بيئة الاختبار، والبند 6 مستوفى تقنيًا مع تعيين أدوار مبدئي موثق، والبندان 9–11 مستوفاة في نطاق الاختبار المحلي بانتظار CI، والبند 12 مستوفى داخليًا مع اعتماد خارجي معلّق. لذلك التوصيف الصحيح وحده هو **IMPLEMENTED — EXTERNAL INTEGRATION PENDING**؛ ولا يُعلن اكتمالٌ (COMPLETE) ولا جاهزية إنتاجية للنظام كله قبل SIAMED الحي والبنية الإنتاجية واختبار الاختراق الخارجي والاعتماد المؤسسي النهائي.

## 5. فجوات متبقية موثقة صراحة (لا تُدّعى منجزة)

| البند | الحالة |
|---|---|
| تثبيت رسمي لمالكَي المراجعة والاعتماد في المصفوفة | تعيين مبدئي (`SECTION_HEAD`/`DEPT_DIRECTOR`) بانتظار مراجعة المصفوفة الرسمية التالية |
| CI على `main` واعتماد المالك لإغلاق Phase 12 | **تم**: ‏CI ناجح للالتزام `fe64b63` (3/3 سير عمل) وسجل اعتماد المالك في `PHASE_12_APPROVAL_RECORD.md` |
| SIAMED الحي (مصدر بيانات المستوردين/المنتجات) | خارجي معلّق كما في Phase 10/11 — البيانات الحالية اصطناعية اختبارية |
| تكامل جمركي حي / إشعارات خارجية | غير منفّذ؛ البيان الجمركي سجل داخلي للمحاسبة التنظيمية فقط |
| E2E بوضع `dev:real` لصفحة `/import` | غير منفّذ بعد؛ التغطية الحالية: E2E ‏demo + دليل HTTP خلفي كامل |
| الاختراق الخارجي / G-20 / بنية إنتاج وStaging وTLS | شروط خارجية نافذة قبل أي إطلاق إنتاجي (Phase 10) |
| الوحدة التالية: Registration | بدأت فور اعتماد إغلاق Phase 12 وفق توجيه المالك (Phase 13) |

## 6. ملاحظات تشغيلية ظهرت أثناء الدليل (وتصحيحها)

1. **قيد وحدة القياس:** أول تشغيل للدليل رفض تسجيل المطابقة (`409 INTEGRITY_CONFLICT`) لأن `unit_code='CTN'` غير موجود في `ref.units`؛ الكود الصحيح في بيانات الاختبار هو `BOX`. صُحّح السكربت وأعيد التشغيل بنجاح كامل (54/54). لم يُغيَّر سلوك الخادم لإخفاء القيد — القيد المرجعي يعمل كما يجب.
2. **قيمة حالة المستخدم:** تنظيف التشغيل الأول استخدم `DISABLED` فرفضها قيد `app_users_account_status_check`؛ القيم المسموحة هي `ACTIVE/SUSPENDED/DEACTIVATED`. عُدّلت أداة التنظيف إلى `DEACTIVATED` وأُغلق الاتصال دائمًا (`finally`).
3. **خادم Vite قديم على 5173:** فشل E2E الأول سببه خادم `dev:real` قديم يعمل دون `--mode demo` على المنفذ 5173 فالتقطه Playwright ‏(`reuseExistingServer` خارج CI). أُوقف الخادم الخاطئ ونجح E2E ‏8/8. تنبيه تشغيلي موثق في `Evidence/README.md`.
4. **اتصال الخلفية المحلي:** يعمل محليًا بحساب `postgres` عبر `DATABASE_URL` لأن دور `sbdma_app` ‏`NOLOGIN` في بيئة الاختبار؛ امتيازات `sbdma_app` ومسار ‏Idempotency تحته مُتحقق منهما في سكربت التحقق SQL. في النشر الحقيقي يلزم دور تشغيل قابل للدخول بأدنى الامتيازات (قرار بنية قائم).
5. **أدلة مؤقتة:** سجلات التشغيل الخام محفوظة تحت `Evidence/raw/` داخل المستودع؛ المخرجات المؤقتة الأصلية في `_local/` غير متتبعة ولا تُعتمد مرجعًا.

## 7. إقرار الإغلاق التقني

نُفّذت وحدة الاستيراد/التصدير كشريحة رأسية كاملة على بيئة الاختبار (بيانات وخدمات وعقود API وتفويض وSoD وواجهة واختبارات آلية وأدلة HTTP/SQL) ضمن معمارية NestJS + PostgreSQL القائمة، بتصدير مدمج عبر `direction`. أُغلقت المرحلة رسميًا باعتماد مالك المشروع في 2026-12-12 بعد نجاح CI على `main` (`PHASE_12_APPROVAL_RECORD.md`)، وتبقى التسمية التقنية الصحيحة **IMPLEMENTED — EXTERNAL INTEGRATION PENDING** وفق §21. لا يدّعي هذا التقرير اعتمادًا قانونيًا أو اكتمالًا شاملًا أو نشرًا إنتاجيًا.

الأدلة في `Evidence/raw/` والفهرس وأوامر إعادة التنفيذ في `Evidence/README.md`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
