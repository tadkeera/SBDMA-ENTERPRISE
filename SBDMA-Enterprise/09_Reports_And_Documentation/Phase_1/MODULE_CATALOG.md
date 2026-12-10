# كتالوج الوحدات — SBDMA-Enterprise

**المرحلة:** 1 — التحقق من المتطلبات والمعمارية
**التاريخ:** 2026-12-10
**الحالة:** جرد تصميمي مقابل البنية الموردة — **لا وحدة أعمال مكتملة أو مختبرة**

---

## 1. طريقة التقييم

| الحالة | المعنى |
|---|---|
| **موجود** | ملف/وحدة قابلة للفحص، ولو كانت فارغة |
| **هيكلي** | وحدة NestJS مسجلة لكن بلا خدمة أو متحكم |
| **جزئي** | خدمة أو دالة موجودة، بلا متحكم/اختبار/توثيق تشغيلي |
| **مفقود** | لا يوجد أي تنفيذ في الحزمة الموردة |

«موجود» لا يعني «يعمل». لا توجد وحدة لها متحكم أعمال، ولا اختبار، ولا دليل
تنفيذ في هذه المرحلة.

---

## 2. الوحدات المسجلة في `AppModule`

`app.module.ts` يستورد 12 وحدة أعمال إضافة إلى `ConfigModule` و`DatabaseModule`.
وعدد ملفات البنية الخلفية 26 ملفاً.

| # | الوحدة | الملفات | المسؤولية | الحالة | ملاحظات |
|---:|---|---|---|---|---|
| 1 | `HealthModule` | `health.module.ts` | فحص الحياة والجاهزية | **موجود** | المتحكم الوحيد الفعلي: `GET /api/v1/health/live` و`/ready` |
| 2 | `IdentityModule` | `identity.module.ts` | الهوية والمستخدم الحالي | **هيكلي (فارغ)** | 84 بايت، بلا مزوّد أو خدمة |
| 3 | `WorkflowModule` | `workflow.module.ts` | المهام والاعتمادات | **هيكلي (فارغ)** | 84 بايت |
| 4 | `InventoryModule` | `inventory.module.ts` + `inventory-command.service.ts` | استلام المخزون ووضعه تحت الحجز | **جزئي** | استدعاء `engine.receive_stock` و`engine.place_hold` فقط |
| 5 | `HoldsModule` | `holds.module.ts` + `holds-command.service.ts` | تحرير الحجز | **جزئي** | استدعاء `engine.release_hold` فقط |
| 6 | `TransportModule` | `transport.module.ts` + `transport-command.service.ts` | الحجز والتصريح والإرسال والاستلام | **جزئي** | 5 أوامر؛ لا متحكم ولا تنسيق حالة تصريح |
| 7 | `LaboratoryModule` | `laboratory.module.ts` + `laboratory-command.service.ts` | اعتماد النتيجة وتطبيق القرار | **جزئي** | استدعاء دالتين؛ ثغرة SoD قائمة |
| 8 | `InspectionModule` | `inspection.module.ts` + `inspection-authorization.service.ts` | تفويض أوامر التفتيش | **جزئي** | غلاف تفويض فقط؛ لا دورة حياة تفتيش |
| 9 | `ComplaintsModule` | `complaints.module.ts` | الشكاوى | **هيكلي (فارغ)** | 86 بايت |
| 10 | `RecallModule` | `recall.module.ts` | السحب والإتلاف | **هيكلي (فارغ)** | 82 بايت |
| 11 | `ReportingModule` | `reporting.module.ts` | التقارير | **هيكلي (فارغ)** | 85 بايت |
| 12 | `IntegrationModule` | `integration.module.ts` | استيراد SIAMED | **هيكلي (فارغ)** | 87 بايت؛ لا يوجد موصل |

---

## 3. المكوّنات المشتركة

| المكوّن | الملف | الوظيفة | الحالة |
|---|---|---|---|
| `DatabaseModule` / `DatabaseService` | `common/database/*` | تجمع `pg` + `withActorTransaction` مع `set_config` | **موجود** — بلا اختبار |
| `AuthorizationCommandRunner` | `common/authz/authorization-command.runner.ts` | تنفيذ الأمر داخل معاملة الفاعل وتسجيل الرفض في `audit.security_events` | **موجود** — يعتمد على قاعدة غير منفذة |
| `ResourceAuthorizationService` | `common/authz/resource-authorization.service.ts` | التحقق من نطاق المورد | **موجود** — 556 بايت، بلا اختبار |
| `PermissionGuard` | `common/auth/permission.guard.ts` | حارس fail-closed للصلاحيات | **موجود** — غير موصول بمصادقة |
| `@Actor()` | `common/auth/actor.decorator.ts` | استخراج الفاعل من الطلب | **موجود** — لا شيء يضبط `request.actor` |
| `@RequirePermission()` | `common/auth/permission.decorator.ts` | إعلان الصلاحية المطلوبة | **موجود** |

**ثغرة حرجة:** `AuthorizationModule` غير موجود وغير مستورد. الحارس والخدمات
المشتركة غير مسجّلة كمزوّدات عامة، ولا توجد وسيطة مصادقة. أي متحكم جديد سيُفوَّض
فقط إذا استُخدم `PermissionGuard` صراحة، وهذا لا يكفي كضمان معماري.

---

## 4. الوحدات المفقودة المطلوبة

| الوحدة/الخدمة | لماذا مطلوبة | الأدلة المرجعية | المرحلة المقترحة |
|---|---|---|---|
| `AuthorizationModule` | تسجيل الحارس والمشغّل وخدمة الموارد عالمياً | ADR-006؛ المعيار 05/12 | 2/4 |
| `AuthenticationMiddleware` | بناء فاعل موثوق من الرمز | ADR-004 | 4 |
| `UsersModule` / `RolesModule` | إدارة المستخدمين والأدوار والصلاحيات | عقد API §3.1 | 4 |
| `MasterDataModule` | المصنّعون والمستوردون والمنتجات والتسجيلات | عقد API §3.2 | 5 |
| `ShipmentsModule` | الشحنات والتشغيلات | عقد API §3.3 | 5 |
| `SamplingModule` | العينات وسلسلة الحيازة | عقد API §3.4 | 5 |
| `DocumentsModule` | المستندات والإصدارات والشهادات | عقد API §3.8؛ المعيار 20 | 5 |
| `RegulatoryModule` | القرارات والقيود وتقييم القواعد | عقد API §3.8؛ مخطط القواعد | 5 |
| `AuditModule` | قراءة وتصدير أحداث التدقيق | المعيار 16 | 5 |
| `NotificationsModule` + Outbox | إشعارات ما بعد الالتزام | المعيار 15 | 6 |
| `ImportJobsModule` | دفعات SIAMED والتحقق والتوفيق | المعيار 14/18 | 6 |
| `ReportingModule` (تنفيذ) | تقارير وإحصاءات | المعيار 21 | 8 |
| `PwaApp` | واجهة عربية RTL | المعيار 08/32 | 5/7 |

---

## 5. مصفوفة الوحدة × الصلاحيات × المسارات

| الوحدة | صلاحيات مستخدمة في الكود | مسارات العقد المرتبطة | متحكم موجود؟ |
|---|---|---|---|
| Inventory | `inventory.receive`, `inventory.hold` | `/inventory/accounts`, `/inventory/receipts`, `/inventory/holds` | لا |
| Holds | `inventory.release_hold` | `/inventory/holds/{holdId}/partial-release` | لا |
| Transport | `transport.approve`, `transport.cancel_reservation`, `transport.dispatch`, `transport.receive` | `/transport/permits/*`, `/transport/manifests/*`, `/transport/receipts` | لا |
| Laboratory | `laboratory.result.approve`, `laboratory.disposition.apply` | `/laboratory/results/{resultId}/approve`, `/disposition` | لا |
| Inspection | صلاحية يمررها المستدعي | `/inspection/*` (في العقد) | لا |
| Identity | — | `/me`, `/me/permissions`, `/users`, `/roles` | لا |
| Workflow | — | `/me/work-queue`, `/workflow/approvals/{approvalId}/decide` | لا |
| Integration | — | مسارات SIAMED في العقد | لا |
| Health | — | `/health/live`, `/health/ready` | **نعم** |

**ملاحظة:** `transport.approve` تُستخدم لحجز المخزون في `reserveStock`. هذا يخلط
بين صلاحية الاعتماد الرقابي وصلاحية الحجز التنفيذي، ويحتاج قراراً في مصفوفة
الصلاحيات قبل التنفيذ.

---

## 6. الاعتماديات بين الوحدات

```text
Identity ──► Authorization ──► كل وحدات الأعمال
Workflow ◄── كل الأوامر (اعتمادات/مهام)
Inventory ◄── Holds, Transport, Laboratory, Recall
Transport ◄── Inventory (حجز/إرسال/استلام)
Laboratory ◄── Sampling, Inventory (تحرير حجز)
Inspection ──► Regulatory, Workflow
Recall ──► Inventory, Documents, Workflow
Integration(SIAMED) ──► MasterData (بعد التوفيق)
```

**قاعدة:** لا تستدعي وحدة قاعدة بيانات وحدة أخرى مباشرة. التنسيق عبر خدمة
تطبيقية أو حدث outbox، وكل أثر مالي/مخزوني عبر دالة محرك.

---

## 7. جودة الوحدات الحالية

| البند | النتيجة |
|---|---|
| متحكمات أعمال | **0** |
| خدمات أوامر | **5** (مخزون، حجز، نقل، مختبر، تفتيش) |
| اختبارات وحدة/تكامل | **0** |
| توثيق وحدات مستقل | **لا** (سوى تعليقات قصيرة) |
| تحقق مدخلات (DTO) | **لا يوجد** — لا DTOs |
| تطبيع أخطاء SQL | **جزئي** — في المشغّل فقط |
| Idempotency replay | **غير مكتمل** — `engine.idempotency_keys.result` لا يُملأ |
| ربط approval بالطلب | **غير موجود** |

---

## 8. قرار المرحلة

الوحدات الحالية **هيكل بداية صالح** لكنها ليست تطبيقاً. تُعتمد حدود الوحدات
كتصميم، وتُترك زيادات التنفيذ للمرحلة 2 وما بعدها وفق `IMPLEMENTATION_ROADMAP.md`.

**لا يجوز** وصف أي وحدة بأنها «مكتملة» حتى تمتلك: متحكماً، DTOs، تفويضاً موصولاً،
اختبارات، وتوثيقاً، ودليل بناء وتشغيل (المعيار 34 و36).
