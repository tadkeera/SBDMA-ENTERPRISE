# معمارية قاعدة البيانات — SBDMA-Enterprise

**المرحلة:** 1 — التحقق من المتطلبات والمعمارية
**التاريخ:** 2026-12-10
**الحالة:** مراجعة تصميمية للمخطط v2.1 — **لم يُنفّذ أي SQL**
**قاعدة الاختبار:** PostgreSQL 17.2 على `127.0.0.1:55432`، قاعدة `sbdma_test` (0 جداول مستخدم)

---

## 1. الحزمة المرجعية

| الملف | الغرض | الحجم | الحالة |
|---|---|---:|---|
| `01_Database/Schema/SBDMA_Database_Schema_v2.1.sql` | المخطط الأساسي الحالي | 51,360 بايت | لم يُنفّذ |
| `01_Database/Schema/SBDMA_Database_Schema_v2.0.sql` | خط الأساس التاريخي | 36,036 بايت | محفوظ |
| `01_Database/Migrations/SBDMA_Database_Migration_v2.0_to_v2.1.sql` | ترقية إضافية | 15,573 بايت | لم تُنفّذ |
| `03_Core_Transaction_Engine/SBDMA_Core_Transaction_Engine_v1.0.sql` | محرك المعاملات | — | لم يُنفّذ |
| `05_Security_Authorization/Database/SBDMA_Security_Database_Extension_v1.0.sql` | توسعة الأمان | — | لم تُنفّذ |
| `05_Security_Authorization/Database/SBDMA_Authorization_Engine_v1.0.sql` | التفويض وSoD | — | لم يُنفّذ |
| `05_Security_Authorization/Database/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql` | محلّل الموارد | — | لم يُنفّذ |

**ترتيب التطبيق الإلزامي:** v2.1 → توسعة الأمان → محرك التفويض → محلّل الموارد →
محرك المعاملات. أي ترتيب آخر قد يفشل بسبب الاعتماديات.

---

## 2. الأرقام الفعلية للمخطط v2.1

| المقياس | العدد |
|---|---:|
| المخططات المعرّفة | 16 (منها `reporting` بلا جداول) |
| الجداول | 70 |
| مراجع المفاتيح الأجنبية | 133 |
| الفهارس | 22 |
| قيود التفرد | 52 |
| قيود `CHECK` | 75 |
| المشغلات | 4 (تدقيق وتحديث `updated_at` وحماية النتيجة المعتمدة) |
| دوال المخطط الأساسي | 6 |
| بيانات أولية (`INSERT`) | 8 |
| سياسات RLS | **0** |
| منح `GRANT` | 1 |

**إضافات الوحدات بعد التطبيق:**

- محرك المعاملات: 6 جداول في `engine` + عمودان/فهرس على دفتر المخزون.
- توسعة الأمان: 4 جداول (`core.organizational_units`, `security.external_identities`,
  `security.sod_rules`, `audit.security_events`).
- محرك التفويض: جدول `security.authorization_action_history`.

العدد الفيزيائي المتوقع بعد تطبيق كل الوحدات: **81 جدولاً** (70 + 6 + 4 + 1).

---

## 3. توزيع الجداول على المخططات

| المخطط | العدد | الجداول | المسؤولية |
|---|---:|---|---|
| `core` | 8 | organizations, facilities, staff, app_users, roles, permissions, user_roles, role_permissions | الهوية والتنظيم والصلاحيات |
| `ref` | 7 | countries, governorates, dosage_forms, routes, units, active_ingredients, regulatory_statuses | القوائم المرجعية |
| `mdm` | 7 | manufacturers, importers, products, product_registrations, product_presentations, product_ingredients, registration_history | البيانات الرئيسية والتسجيل |
| `documents` | 5 | document_types, documents, document_versions, document_links, certificates | المستندات والشهادات |
| `integration` | 5 | source_systems, import_batches, code_mappings, staging_records, sync_runs | استيراد SIAMED |
| `regulatory` | 6 | decisions, restrictions, rule_definitions, rule_versions, rule_evaluations, rule_evaluation_results | القرارات والقواعد |
| `logistics` | 6 | locations, shipments, lots, shipment_lines, inventory_accounts, inventory_ledger | الشحن والمخزون |
| `sampling` | 3 | sample_cases, sample_transfers, custody_events | العينات والحيازة |
| `laboratory` | 3 | tests, test_orders, test_results | المختبر |
| `transport` | 4 | permits, permit_lines, receipts, receipt_lines | تصاريح النقل |
| `inspection` | 5 | inspections, inspection_team, violations, corrective_actions, findings | التفتيش والمخالفات |
| `recall` | 2 | cases, case_lots | السحب |
| `complaints` | 1 | cases | الشكاوى |
| `workflow` | 7 | tasks, approvals, definitions, states, transitions, instances, state_history | سير العمل |
| `audit` | 1 | events | التدقيق |
| `reporting` | 0 | — | مخصص للقراءة لاحقاً |

---

## 4. المخططات الأساسية والعلاقات

### 4.1 الهوية والتنظيم

```text
core.organizations 1 ─── n core.facilities
core.organizations 1 ─── n core.organizational_units (توسعة الأمان)
core.app_users 1 ─── n core.user_roles n ─── 1 core.roles
core.roles 1 ─── n core.role_permissions n ─── 1 core.permissions
core.app_users 1 ─── n security.external_identities
```

- `core.app_users.external_identity_id` يبقى للتوافق القديم ولا يُعاد تعبئته آلياً.
- نطاق الدور: منشأة أو وحدة تنظيمية أو منظمة، بحد أقصى نطاق واحد
  (`ck_user_roles_single_scope`).
- `core.staff.department` حقل وصفي قديم؛ لا يُستخدم للتفويض.

### 4.2 البيانات الرئيسية

```text
mdm.manufacturers 1 ─── n mdm.products
mdm.importers 1 ─── n mdm.product_registrations n ─── 1 mdm.products
mdm.products 1 ─── n mdm.product_presentations
mdm.products 1 ─── n mdm.product_ingredients n ─── 1 ref.active_ingredients
mdm.product_registrations 1 ─── n mdm.registration_history
```

### 4.3 الشحن والمخزون

```text
logistics.shipments 1 ─── n logistics.shipment_lines n ─── 1 mdm.products
logistics.lots n ─── 1 mdm.product_registrations / core.facilities
logistics.inventory_accounts: (lot_id, location_id, status) → on_hand/held/reserved
logistics.inventory_ledger: حركات append-only بدلتا صريحة
```

**قاعدة ذهبية:** الرصيد في `inventory_accounts` مشتق من الدفتر، والدفتر لا يُحدّث
ولا يُحذف. مشغل `trg_inventory_ledger_append_only` يمنع التعديل/الحذف.

### 4.4 المختبر والعينات

```text
sampling.sample_cases 1 ─── n sampling.sample_transfers
sampling.sample_cases 1 ─── n sampling.custody_events
sampling.sample_cases 1 ─── n laboratory.test_orders 1 ─── n laboratory.test_results
laboratory.tests 1 ─── n laboratory.test_results
```

`trg_guard_approved_lab_result` يمنع تعديل النتيجة بعد الاعتماد.

### 4.5 التفتيش والسحب والشكاوى

```text
inspection.inspections 1 ─── n inspection.inspection_team
inspection.inspections 1 ─── n inspection.findings
inspection.findings 1 ─── n inspection.violations
inspection.violations 1 ─── n inspection.corrective_actions
recall.cases 1 ─── n recall.case_lots n ─── 1 logistics.lots
complaints.cases (كيان مستقل مرتبط اختيارياً)
```

### 4.6 سير العمل والتدقيق

```text
workflow.definitions 1 ─── n workflow.states
workflow.definitions 1 ─── n workflow.transitions
workflow.instances 1 ─── n workflow.state_history
workflow.tasks / workflow.approvals (كيان عام عبر schema/table/id)
audit.events (append-only، مشغل تدقيق عام)
```

---

## 5. إضافات محرك المعاملات

| الجدول | الغرض | ملاحظة |
|---|---|---|
| `engine.idempotency_keys` | منع التكرار | العمود `result` **لا يُملأ** — إعادة التشغيل غير مكتملة |
| `engine.hold_cases` | حالات الحجز والتحرير الجزئي | `released_quantity <= quantity` |
| `engine.approval_decisions` | قرارات الاعتماد | append-only |
| `engine.recall_actions` | الاسترجاع والإتلاف | يحتاج ربطاً صارماً بالاعتماد |
| `engine.transfer_manifests` + `lines` | بيانات النقل | لا حساب عبور بعد |
| عمودا `held_delta`/`reserved_delta` + فهرس التكرار | دلالة دفترية صريحة | يعدّل جدول المخطط الأساسي |

**الدوال الست عشرة:** `current_actor`, `require_permission`, `post_inventory`,
`receive_stock`, `place_hold`, `release_hold`, `reserve_stock`, `unreserve_stock`,
`decide_approval`, `approve_lab_result`, `apply_lab_disposition`,
`dispatch_permit_line`, `receive_permit_line`, `open_transfer_manifest`,
`destroy_stock`, `reject_mutation`.

**ضوابط موجودة:** `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA engine FROM PUBLIC`،
ومشغلات append-only، وتعليقات تحذيرية بعدم منح التنفيذ المباشر.

---

## 6. قواعد البيانات والاصطلاحات

| العنصر | القاعدة |
|---|---|
| المفاتيح | `uuid` مع `gen_random_uuid()` |
| الطوابع الزمنية | `timestamptz`، UTC |
| الكميات | `numeric(18,3)`، لا أرقام عشرية عائمة |
| العملات | `numeric(18,2)` عند الحاجة المالية |
| الترميز | UTF-8 |
| الأسماء | عربية في الحقول `*_ar`، إنجليزية اختيارية `*_en` |
| الحذف | منطقي/إبطال؛ لا حذف فيزيائي للسجلات الرقابية |
| النطاق | `organization_id` / `facility_id` / `organizational_unit_id` |
| الحالة | نصية مع `CHECK` صريح، لا أعداد غامضة |

---

## 7. التوافق مع v2.0

- v2.1 **إضافي**: 70 جدولاً مقابل 58، بلا حذف أي جدول من v2.0.
- الترقية عبر `SBDMA_Database_Migration_v2.0_to_v2.1.sql` فقط.
- لا تُعدّل ملفات v2.0 أو v2.1 بعد اليوم؛ أي تغيير لاحق يكون Migration جديداً.
- يلزم اختبار الترقية على قاعدة v2.0 نظيفة، ثم مقارنة عدد الجداول والقيود والفهارس
  قبل/بعد، ثم اختبار التراجع.

**خطة التراجع:** نسخة احتياطية كاملة قبل التطبيق + سكربت إسقاط الكائنات المضافة
فقط + التحقق من بقاء v2.0 سليماً. لا تراجع «تخريبي» على الإنتاج.

---

## 8. الثغرات والقضايا المؤثرة على التصميم

| # | القضية | الأثر | الحالة |
|---:|---|---|---|
| 1 | `idempotency_keys.result` لا يُملأ | إعادة المحاولة تُرفض لا تُعيد النتيجة | مفتوح — حرج |
| 2 | لا حجز ذري متعدد الأسطر للتصريح | حجز جزئي غير متسق | مفتوح — حرج |
| 3 | لا حساب مخزون «في العبور» | فرق بين الإرسال والاستلام | مفتوح — مرتفع |
| 4 | SoD اعتماد النتيجة يقارن الفاحص والمراجع لكنه لا يشترط اختلافهما | نتيجة يمكن أن يراجعها فاحصها | مفتوح — حرج |
| 5 | `decide_approval` و`destroy_stock` بتفويض عام بلا تسجيل SoD مكتمل | اعتماد/إتلاف بلا أثر فصل مهام | مفتوح — حرج |
| 6 | قيد `destroyed_quantity <= recovered_quantity` قد يمنع إتلاف المحجوز | قرار مجال مطلوب | مفتوح |
| 7 | لا دورة حياة تفتيش كاملة | تفويض فقط بلا حالة | مفتوح |
| 8 | سياسة GRANT/RLS إنتاجية غائبة | دور التطبيق قد يصل لجداول حساسة | مفتوح — حرج |
| 9 | لا فهارس محسوبة على أنماط الاستعلام الفعلية | أداء غير مثبت | مفتوح |
| 10 | `reporting` فارغ | لا طبقة قراءة | تصميمي |

---

## 9. خطة التحقق (المرحلة 2)

1. أخذ نسخة من `sbdma_test` الفارغة وتوثيق البصمة.
2. تنفيذ v2.1 بـ `ON_ERROR_STOP=1` وتسجيل كل المخرجات.
3. تنفيذ توسعة الأمان ثم التفويض ثم المحلّل ثم المحرك بالترتيب.
4. التحقق من: 70/81 جدولاً، 133 مرجعاً، القيود، الفهارس، المشغلات، والدوال.
5. اختبار الترقية من v2.0 على قاعدة منفصلة ومقارنة العدادات.
6. اختبار التراجع على نسخة مؤقتة.
7. تشغيل 31 اختباراً حرجاً + 4 اختبارات تراجع من خطة المحرك.
8. تشغيل اختبارات التفويض والنطاق وSoD مع بيانات اصطناعية.
9. توثيق كل نتيجة في `Phase_2/` قبل أي ادعاء بالنجاح.

**لا يُنفّذ أي من ذلك في المرحلة 1.**

---

## 10. قرارات مطلوبة قبل الإنتاج

| القرار | المالك |
|---|---|
| نسخة PostgreSQL الإنتاجية والاستضافة | SBDMA IT |
| سياسة الاحتفاظ بالبيانات والتدقيق | قانوني/أمن |
| دلالات إتلاف المحجوز مقابل المسترجع | السحب/القانوني |
| ملكية المخزون في العبور وتسوية الفروقات | اللوجستيات |
| مصفوفة الأدوار والصلاحيات وحدود التفويض | الإدارة |
| اعتماد قواعد التقييم الرقابي وإصداراتها | الشؤون الرقابية |
