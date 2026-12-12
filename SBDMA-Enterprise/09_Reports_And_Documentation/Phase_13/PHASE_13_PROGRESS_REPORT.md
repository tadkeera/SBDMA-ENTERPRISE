# تقرير تقدم المرحلة 13 — تسجيل الأدوية والمنتجات Registration

**المرحلة:** 13
**التاريخ:** 2026-12-12
**الحالة:** **مغلقة ومعتمدة (2026-12-12)** — اعتمدها مالك المشروع (`PHASE_13_APPROVAL_RECORD.md`)؛ التصنيف التقني وفق البند 21 يبقى **IMPLEMENTED — EXTERNAL INTEGRATION PENDING** (لا «COMPLETE» ولا نشر إنتاجي؛ انظر القسم 4)
**الأساس:** اعتماد مالك المشروع إغلاق Phase 12 وتوجيهه البدء الفوري بـRegistration («اعتمد إغلاق Phase 12، ثم أبدأ فورًا وحدة Registration»)، ومتطلبات القسم B في البرومبت الرئيسي (تسجيلات أدوية، طلبات تسجيل، تجديدات، شهادات تنظيمية، صلاحية المنتج، قرارات، تعديلات) وتحليل الفجوات `MASTER_PROMPT_GAP_ANALYSIS_AR.md`
**النطاق:** بيئة اختبار محلية معزولة فقط (`127.0.0.1:55432/sbdma_test`) — لا إنتاج ولا بيانات حقيقية

---

## 1. الملخص التنفيذي

| البند | النتيجة | الدليل |
|---|---|---|
| نموذج البيانات | **منفّذ**: مخطط `registration` بـ6 جداول؛ إعادة استخدام `mdm.products/manufacturers/importers` و`documents.*`، وترك `mdm.product_registrations` مرآة SIAMED للقراءة فقط دون مساس | `SBDMA_Phase13_Registration_v1.0.sql` |
| الترحيل | **ناجح وقابل لإعادة التشغيل** (تشغيلان متتاليان): ‏6 جداول، قيد «تجديد/تعديل يتطلب طلبًا سابقًا»، ‏trigger منع تعديل السجل، ‏grants، ‏8 أنواع مستندات ملف، ‏7 صلاحيات، شاشات، ‏3 قواعد SoD | `Evidence/raw/p13_migration_run.log` |
| خدمات الخلفية | **منفّذة**: `RegistrationCommandService` / `RegistrationQueryService` / DTOs / متحكم `/registration` مسجّل في `app.module.ts` | `src/modules/registration/` |
| عقد API | **موسّع ومُتحقق**: 16 مسارًا / 19 عملية Registration بوسم `Registration` + 10 مخططات؛ `swagger-cli validate` ناجح | `contracts/SBDMA_API_v1.0.openapi.yaml`، ‏`Evidence/raw/openapi-validate.log` |
| التفويض وSoD | **منفّذ ومُتحقق HTTP وSQL**: فصل الصلاحيات + منع الاعتماد الذاتي (‏`SOD-REG-*` الثلاث) | `Evidence/raw/p13_registration_http_lifecycle.log`، ‏`p13_verification_run.log` |
| دورة الحياة HTTP | **52/52 PASS من أول تشغيل**: إنشاء ← ‏replay ← رفض تجديد بلا سابق (‏400) ← تحديث مسودة ← تقديم ← مراجعة مستقلة ← مراجعة فنية ← اعتماد وقرار ← شهادة ← مستند ملف والتحقق منه ← إغلاق (`CLOSED`) + طلب تجديد مرتبط وملغى | `Evidence/raw/p13_registration_http_lifecycle.log` |
| تحقق SQL | **كل الفحوص PASS** داخل معاملة تتراجع (ROLLBACK): بنية، منع المنشئ/المراجع، رفض تجديد بلا سابق، شهادة مُصدَرة واحدة، ‏append-only، ‏idempotency تحت `sbdma_app` | `Evidence/raw/p13_verification_run.log` |
| الواجهة | **عاملة**: `/registration` بأربعة تبويبات (الطلبات، الشهادات، المستندات، المنتجات) وإجراءات مشروطة بالصلاحية والحالة | `RegistrationPage.tsx`، Playwright E2E ‏9/9 |
| اختبارات آلية | **كلها خضراء**: Backend Jest ‏19 حزمة/‏79 اختبارًا (6 جديدة)؛ PWA Vitest ‏14/14؛ Playwright ‏9/9؛ typecheck/lint/build للطرفين | `Evidence/raw/backend-*.log`، ‏`pwa-*.log` |

طلب الدليل الرئيسي في التشغيل الناجح: `REG-20261212-926659A8` (`da47f980-aad0-48db-82bc-490bef6d254a`) — الحالة النهائية `CLOSED`، و12 إدخالًا في سجل الحالات، وواحد من كل سجل دورة حياة (شهادة، مستند ملف، مراجعة فنية، قرار). بقيت صفوف الأدلة في `sbdma_test` لأغراض التتبع بعد تعطيل المستخدمين الاصطناعيين وإلغاء منح أدوارهم.

## 2. دورة الحياة والتفويض

الحالات: `DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED → REGISTERED → CLOSED`، مع `REJECTED/CANCELLED`. أنواع الطلبات: `NEW` (تسجيل جديد)، `RENEWAL` (تجديد)، `VARIATION` (تعديل) — الأخيران يشترطان `previousApplicationId` (رفض خدمة ‏400 وقيد قاعدة ‏23514).

| الخطوة | الصلاحية | ملاحظة تنفيذ |
|---|---|---|
| إنشاء/تعديل مسودة/إلغاء | `registration.create` / `registration.update` | ‏`REGISTRATION_OFFICER`؛ التعديل للمسودة فقط |
| تقديم | `registration.submit` | من `DRAFT` فقط |
| مراجعة (إحالة أو إرجاع) + مراجعة فنية + تحقق مستند | `registration.review` | ‏`SECTION_HEAD` (تعيين مبدئي — انظر القسم 5) |
| اعتماد/رفض (قرار موثق) + إصدار/إلغاء شهادة + إغلاق | `registration.approve` | ‏`DEPT_DIRECTOR` (تعيين مبدئي) |
| إرفاق مستند ملف | `registration.create` | يربط مستندًا قائمًا أو ينشئ سجلًا بحالة `PENDING`، اختياريًا مرتبطًا بشهادة مُصدَرة |
| حذف ناعم (استرداد إداري) | `registration.delete` | ‏`SYS_ADMIN`؛ لطلب `DRAFT/CANCELLED` فقط |

قواعد منع التضارب النشطة على نفس الكيان: `SOD-REG-CREATE-REVIEW` و`SOD-REG-CREATE-APPROVE` و`SOD-REG-REVIEW-APPROVE`. أثبت الدليل HTTP أن المنشئ لا يستطيع المراجعة، والمراجع لا يستطيع الاعتماد، وأن مستخدمًا واحدًا يملك الأدوار الثلاثة يُمنع في الحالتين (`403 SOD_POLICY_BLOCKED`) — إضافة إلى منع فصل الصلاحيات (`403 PERMISSION_DENIED`).

كل أمر يُمرَّر بمفتاح `Idempotency-Key`، ويُسجَّل في `security.authorization_action_history` و`registration.status_history` (‏append-only بtrigger ومنع صلاحيات) و`audit.outbox_events` داخل نفس المعاملة مع `security.require_permission` في PostgreSQL. عند الاعتماد/الرفض يُنشأ صف قرار (`registration.decisions`)؛ وعند إصدار الشهادة ينتقل الطلب إلى `REGISTERED` وترتبط الشهادة بالقرار النشط الأخير.

## 3. بوابات التحقق (نتائج فعلية)

| الفحص | النتيجة | ملف الدليل |
|---|---|---|
| ترحيل Phase 13 على `sbdma_test` (تشغيلان متتاليان) | ناجح؛ ‏`PHASE13_REGISTRATION_READY: 6 tables, 7 permissions, 3 active SoD rules, document types=8` | `p13_migration_run.log` |
| تحقق SQL الشامل (معاملة تراجعية) | كل الفحوص `PASS` + ‏idempotency تحت `sbdma_app`، ثم `ROLLBACK` | `p13_verification_run.log` |
| Backend: `build` / `typecheck` / `lint` | ناجحة (رمز خروج ‏0) | `backend-build.log`، ‏`backend-typecheck.log`، ‏`backend-lint.log` |
| Backend: Jest ‏`--runInBand` | ‏**19 حزمة / 79 اختبارًا PASS** (6 جديدة لوحدة Registration) | `backend-jest.log` |
| OpenAPI: ‏`swagger-cli validate` | ناجح (16 مسارًا / 19 عملية Registration للمقارنة مع العقد الكلي) | `openapi-validate.log` |
| الخلفية تحمل مسارات Registration | ‏`RegistrationController {/api/v1/registration}` ومساراتها مسجلة عند الإقلاع على المنفذ 3000 | `p13_backend_registration_routes.log` |
| دليل HTTP لدورة الحياة | **52 PASS / 0 FAIL** | `p13_registration_http_lifecycle.log` |
| PWA: ‏`typecheck` / ‏Vitest / ‏`build` | ناجحة؛ ‏14/14 اختبار وحدة | `pwa-typecheck.log`، ‏`pwa-vitest.log`، ‏`pwa-build.log` |
| PWA: Playwright E2E (وضع demo) | ‏**9/9 PASS** بما فيها `e2e/registration.spec.ts` وقسم `/registration` في التنقل | `pwa-e2e.log` |

## 4. مطابقة «تعريف الإنجاز» §21 من البرومبت الرئيسي

| # | بند §21 | الحالة في Phase 13 | الدليل / القيد |
|---|---|---|---|
| 1 | المتطلبات موثقة | مستوفى | القسم B من البرومبت الرئيسي + تحليل الفجوات (G-02/D-01) + توجيه المالك بعد إغلاق Phase 12 |
| 2 | نموذج البيانات منفّذ | مستوفى | 6 جداول في مخطط `registration` + مرجعية `mdm.*` القائمة دون إعادة إنشاء |
| 3 | الترحيلات تنجح | مستوفى | تشغيلان ناجحان على `sbdma_test` (`p13_migration_run.log`) |
| 4 | خدمات الأعمال منفّذة | مستوفى | `registration-command.service.ts` / `registration-query.service.ts` |
| 5 | عقود API منفّذة | مستوفى | 19 عملية موثقة ومُتحقق منها (`openapi-validate.log`) + مسارات حقيقية مُقلعة |
| 6 | التفويض مُنفّذ | مستوفى مع قيد موثق | ‏Guard + ‏`require_permission` + ‏SoD؛ **القيد:** تعيين `SECTION_HEAD` مراجعًا و`DEPT_DIRECTOR` معتمِدًا خيار مبدئي على أساس Phase 12 بانتظار تثبيته في مراجعة المصفوفة الرسمية التالية (ليس تعديلًا على Matrix v1.0) |
| 7 | سلامة المعاملات مختبرة | مستوفى | تحقق SQL تراجعي + ‏replay ‏Idempotency + رفض الاعتماد المكرر والشهادة الثانية (‏409) ورفض التجديد بلا سابق (‏400 وقيد قاعدة) عبر HTTP/SQL |
| 8 | سلوك التدقيق مُتحقق | مستوفى | ‏`status_history` ‏append-only (‏trigger + منع امتياز على `sbdma_app`)، ‏`authorization_action_history`، ‏outbox؛ ‏12 إدخالًا في الدليل |
| 9 | واجهات المستخدم عاملة | مستوفى في نطاق الاختبار | `/registration` بأربعة تبويبات وإجراءات حالة/صلاحية؛ Playwright demo ‏9/9. **القيد:** لم يُنفّذ E2E بوضع `dev:real` لصفحة التسجيل بعد (الخلفية مُثبتة بـHTTP منفصلًا) |
| 10 | الاختبارات الآلية ناجحة | مستوفى محليًا | Jest ‏79/79، Vitest ‏14/14، E2E ‏9/9، typecheck/lint/build — بانتظار تأكيد CI على `main` |
| 11 | الوثائق محدّثة | مستوفى في هذا الالتزام | هذا التقرير + `Evidence/README.md` + فهرس الأدلة الخام |
| 12 | التكامل مع الوحدات المعتمِدة مُتحقق | مستوفى داخليًا مع قيد خارجي | روابط مُثبتة HTTP/SQL مع `mdm.products/manufacturers/importers` و`documents.*` ومحرك ‏Idempotency والتدقيق/outbox. **القيد الخارجي:** بيانات المنتجات/التسجيلات مصدرها SIAMED الحي غير المتوفر بعد، وربط الشهادة المحلية بسجل المرآة `mdm.product_registrations` عمل تكامل لاحق عند توفر SIAMED |

**الخلاصة وفق §21 حرفيًا:** البنود 1–5 و7–8 مستوفاة بأدلة فعلية على بيئة الاختبار، والبند 6 مستوفى تقنيًا مع تعيين أدوار مبدئي موثق، والبندان 9–11 مستوفاة في نطاق الاختبار المحلي بانتظار CI، والبند 12 مستوفى داخليًا مع اعتماد خارجي معلّق. لذلك التوصيف الصحيح وحده هو **IMPLEMENTED — EXTERNAL INTEGRATION PENDING**؛ ولا يُعلن اكتمالٌ (COMPLETE) ولا جاهزية إنتاجية للنظام كله قبل SIAMED الحي والبنية الإنتاجية واختبار الاختراق الخارجي والاعتماد المؤسسي النهائي.

## 5. فجوات متبقية موثقة صراحة (لا تُدّعى منجزة)

| البند | الحالة |
|---|---|
| تثبيت رسمي لمالكَي المراجعة والاعتماد في المصفوفة | تعيين مبدئي (`SECTION_HEAD`/`DEPT_DIRECTOR`) بانتظار مراجعة المصفوفة الرسمية التالية |
| CI على `main` واعتماد المالك لإغلاق Phase 13 | **تم**: ‏CI ناجح للالتزام `da5b6b8` (3/3 سير عمل) وسجل اعتماد المالك في `PHASE_13_APPROVAL_RECORD.md` |
| SIAMED الحي (مصدر بيانات المنتجات والتسجيلات) | خارجي معلّق كما في Phase 10–12 — البيانات الحالية اصطناعية اختبارية من `mdm.*` |
| ربط الشهادات المحلية بسجلات مرآة `mdm.product_registrations` | غير منفّذ؛ المرآة للقراءة فقط ولا تُنشأ محليًا (تُنشأ عند التكامل الحي) |
| قواعد أعمق للتجديد/التعديل (رسوم، حساب صلاحية، إصدارات ملف) | خارج نطاق هذه الشريحة؛ الرابط بالطلب السابق فقط |
| E2E بوضع `dev:real` لصفحة `/registration` | غير منفّذ بعد؛ التغطية الحالية: E2E ‏demo + دليل HTTP خلفي كامل |
| الاختراق الخارجي / G-20 / بنية إنتاج وStaging وTLS | شروط خارجية نافذة قبل أي إطلاق إنتاجي (Phase 10) |
| الوحدتان التاليتان | **Inventory Management** و**Holds and Quarantine Management** بدأتا فور اعتماد إغلاق Phase 13 وفق توجيه المالك (Phase 14) |

## 6. ملاحظات تشغيلية

1. **مرآة SIAMED لا تُمس:** جدول `mdm.product_registrations` محمي بtrigger ‏`reject_siamed_mirror_mutation`؛ لذلك بُنيت دورة الحياة في مخطط مستقل وتبقى الشهادة المحلية في `registration.certificates` دون توليد `siamed_reg_no`.
2. **التجديد والتعديل:** يُرفض إنشاؤهما بلا `previousApplicationId` على مستويين: خدمة (‏400 `PREVIOUS_APPLICATION_REQUIRED`) وقاعدة (قيد ‏`registration_applications_previous_required`)، وأثبت الدليلان المستويين.
3. **الدليل HTTP نجح من أول مرة (52/52)** دون تشغيل تصحيحي — عكس Phase 12؛ لم تُحذف أي صفوف أدلة، والمستخدمون الاصطناعيون الخمسة عُطّلوا (`DEACTIVATED`) وأُلغيت منحهم.
4. **اتصال الخلفية المحلي:** بحساب `postgres` عبر `DATABASE_URL` لأن دور `sbdma_app` ‏`NOLOGIN` في بيئة الاختبار؛ امتيازاته ومسار ‏Idempotency تحته مُتحقق منهما في سكربت التحقق SQL (نفس قيد Phase 12 الموثق).
5. **أدلة مؤقتة:** سجلات التشغيل الخام محفوظة تحت `Evidence/raw/` داخل المستودع؛ المخرجات المؤقتة الأصلية في `_local/` غير متتبعة ولا تُعتمد مرجعًا.

## 7. إقرار الإغلاق التقني

نُفّذت وحدة تسجيل الأدوية كشريحة رأسية كاملة على بيئة الاختبار (بيانات وخدمات وعقود API وتفويض وSoD وواجهة واختبارات آلية وأدلة HTTP/SQL) ضمن معمارية NestJS + PostgreSQL القائمة، بطلبات جديدة/تجديد/تعديل مرتبطة بسجل سابق حيث يلزم. أُغلقت المرحلة رسميًا باعتماد مالك المشروع في 2026-12-12 بعد نجاح CI على `main` (`PHASE_13_APPROVAL_RECORD.md`)، وتبقى التسمية التقنية الصحيحة **IMPLEMENTED — EXTERNAL INTEGRATION PENDING** وفق §21. لا يدّعي هذا التقرير اعتمادًا قانونيًا أو اكتمالًا شاملًا أو نشرًا إنتاجيًا.

الأدلة في `Evidence/raw/` والفهرس وأوامر إعادة التنفيذ في `Evidence/README.md`.

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
