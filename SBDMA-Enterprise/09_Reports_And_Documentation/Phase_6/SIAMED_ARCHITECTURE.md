# معمارية تكامل SIAMED ومواصفات هجرة البيانات — Phase 6

**المرحلة:** 6 — التكاملات
**التاريخ:** 2026-12-11
**الحالة:** هجرة ملفاتية مضبوطة منفذة ومتحققة؛ الاتصال الخارجي المباشر **غير مفعّل** لعدم توفر الوثائق الرسمية والتفويض (برومبت Phase 6 §2)

---

## 1. المبدأ الحاكم

لا تُنسخ جداول مقترحة متوازية (`md_*`/`ref_*`/`etl_*`) فوق المخطط الحالي. البنية الحالية في المخطط v2.1 تحتوي أصلاً: `integration.source_systems` (بصف SIAMED ‏FILE_IMPORT)، ‏`import_batches`، ‏`staging_records`، ‏`code_mappings`، ‏`sync_runs`، وجداول `mdm.*`/`ref.*` بمفاتيح `siamed_*` منفصلة عن UUIDs الداخلية. بُني Phase 6 كله على هذه الكائنات مع إضافات ترحيلية موثقة فقط.

| المقترح المرفق | التنفيذ الفعلي |
|---|---|
| ‏`etl_import_batches` | ‏`integration.import_batches` الحالية (+ حالة review على الصفوف) |
| ‏`stg_siamed_products` | ‏`integration.staging_records` (raw/normalized + match/review) |
| ‏`etl_code_mappings` | ‏`integration.code_mappings` (SIAMED/REG_STATUS مزروعة) |
| ‏`md_products` المسطحة | ‏`mdm.products` + `product_presentations` + `product_registrations` |
| ‏`fn_commit_siamed_products_batch` | خدمة التزام خلفية داخل معاملة الفاعل مع GUC ‏`app.import_commit` |

## 2. دورة الدفعة الإلزامية

1. **إنشاء دفعة** (`POST /integration/siamed/batches`) ببصمة ملف SHA-256 وترميز مصدر موثقين.
2. **Staging** صفوف خام كما وردت (`raw_payload`) دون أي كتابة في البيانات المرجعية.
3. **تحقق** خادمي كامل: حقول إلزامية، أنواع وتواريخ (منطق ترتيب expiry≥reg)، أكواد مرجعية (dosage/route/country/governorate عبر جداول ref و`code_mappings`)، علاقات مصنّع/مستورد موجودة، تكرار داخل الملف، حالة تسجيل معروفة وفئة صرف معروفة. تحذير وحيد مسموح: مكوّن فعال سيُنشأ عند الالتزام.
4. **Dry-Run** قراءة فقط تعرض المخطط (INSERT/UPDATE) والأخطاء دون تعديل المرجعية.
5. **مراجعة بشرية** لكل صف (APPROVED/REJECTED) بصلاحية `integration.review`.
6. **اعتماد الدفعة** بصلاحية `integration.approve` مع منع المنشئ من اعتماد دفعته (SoD ‏409).
7. **التزام معاملاتي** بصلاحية `integration.execute`: كل الصفوف الصالحة المعتمدة فقط؛ أي خطأ يلغي المعاملة كاملة؛ بلا حذف لأي سجل غائب من ملف لاحق أبداً.
8. **تراجع** للدفعات غير الملتزَمة فقط (حذف الـstaging وتعليم ROLLED_BACK)؛ الملتزَمة لا تُتراجع (تصحيح بدفعة جديدة).

## 3. تحويلات الالتزام (Commit Transforms)

| الكيان | القاعدة |
|---|---|
| PRODUCTS | مطابقة عبر `siamed_reg_no` في التسجيلات: موجود ← تحديث منتج/عرض/تسجيل؛ غائب ← إنشاء السلسلة الثلاثية كاملة. الحالة تُرسم: REGISTERED/UNDER_RENEWAL←VALIDATED، SUSPENDED←SUSPENDED، CANCELLED/EXPIRED←CANCELLED. ربط مكوّن فعال (بحث بالاسم أو إنشاء) بتحليل قوة العرض — فشل الربط وحده لا يوقف الالتزام (نقطة حفظ). |
| MANUFACTURERS | Upsert بمفتاح `siamed_mfg_id` مع GMP/ملاحظات وحالة محلية مطابقة |
| IMPORTERS | Upsert بمفتاح `siamed_agent_id` مع ترخيص ومحافظة ومخزن عدن |

المعرفات الداخلية UUID لا تُستبدل أبداً بمعرفات SIAMED؛ الأخيرة محفوظة في أعمدة `siamed_*` المنفصلة.

## 4. حماية القراءة فقط للمرايا

مشغّل `security.reject_siamed_mirror_mutation` على جداول `mdm` الخمسة: أي UPDATE/DELETE على سجل ذي مفتاح SIAMED يُرفض بـ`READ_ONLY_SIAMED_RECORD` (409) ما لم تكن معاملة الالتزام قد ضبطت `app.import_commit='on'`. المسودات المحلية (بلا مفتاح SIAMED، أو `source_system='LOCAL'` للتسجيلات) تبقى قابلة للتحرير.

## 5. المداخلات (Adapters)

- **CSV/JSON عبر API:** ‏`POST /batches/{id}/rows` يستقبل صفوفاً محققة من أي محول خارجي.
- **DBF/CSV/XLSX عبر أداة ETL** ‏(`06_Testing_Validation/Phase_6/tools/siamed_dbf_etl.py` المكيّفة): قارئ FoxPro نقي بترميز cp1256 (عربية صحيحة مثبتة)، ‏CSV ‏UTF-8-BOM، تحقق مسبق مطابق لقواعد الخادم، ضخ في نفس جداول الـstaging. وضع `--commit` معطّل عمداً فيها: الالتزام حصرياً عبر API بعد المراجعة والاعتماد.
- **موصل مستقبلي:** واجهة الدفعة والـstaging نفسها تستوعب REST/DB لاحقاً خلف نفس الخدمات دون تعديل المستهلكين؛ لا يُفعّل أي موصل خارجي دون وثائق وتفويض رسميين.

## 6. الإشعارات والجدولة

- كل أمر ناجح يكتب حدثاً معاملاتياً في `security.outbox_events` ضمن نفس المعاملة.
- ‏`OutboxPublisherService` يصرف الأحداث المعلقة إلى `integration.notifications` (للمستلم المحدد في الحمولة) ويعلمها منشورة ويسجل دورة في `integration.sync_runs`؛ يُستدعى يدوياً (`POST /integration/outbox/publish`) أو بالمجدول الاختياري (`INTEGRATION_SCHEDULER_ENABLED=true`، فترة `INTEGRATION_SCHEDULER_INTERVAL_MS`).

## 7. متغيرات البيئة ذات الصلة

| المتغير | الافتراضي | المعنى |
|---|---|---|
| `INTEGRATION_SCHEDULER_ENABLED` | false | تفعيل مجدول النشر |
| `INTEGRATION_SCHEDULER_INTERVAL_MS` | 30000 | فترة دورة النشر |

صلاحيات الوصول موثقة في OpenAPI (وسم Security، مسارات `/integration/*`)، وبواباتها الخادمية: view/upload/validate/review/approve/execute/rollback/audit كما في ترحيل Phase 6.

## 8. التبعية الخارجية المفتوحة (صراحة)

الاتصال الحي بنظام SIAMED **غير منجز وغير مُدّعى**: ينقصه (برومبت §2) توفر ملفات المصدر الحقيقية الكاملة، وثائق/تفويض الاتصال الرسمي، ونقطة اتصال تقنية للجهة المالكة. ما أُنجز هو منظومة الهجرة الملفاتية المضبوطة كاملة وقابلة للتحقق على قوالب المالك المرفقة (CSV بستة صفوف، XLSX بست ورقات، ETL DBF مجرّب على ملف اصطناعي بـcp1256).

---

<div dir="rtl" align="right">

تطوير: <a href="https://link.gettap.co/tadkrah" target="_blank" rel="noopener noreferrer">تذكرة للحلول البرمجية</a>

</div>
