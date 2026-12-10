# مطابقة عقد API — SBDMA-Enterprise

**المرحلة:** 1 — التحقق من المتطلبات والمعمارية
**التاريخ:** 2026-12-10
**الحالة:** مراجعة تصميمية — **لا توجد واجهة أعمال منفذة**
**المقارنة بين:** عقد الخدمات v1.0، OpenAPI v1.0، كتالوج الصلاحيات، البنية الخلفية

---

## 1. الملخص

| المصدر | الحجم | الحالة |
|---|---:|---|
| عقد الخدمات `SBDMA_Application_Services_API_Contract_v1.0.md` | **73 مساراً** (21 GET، 51 POST، 1 PATCH) | التصميم المرجعي |
| OpenAPI `SBDMA_API_v1.0.openapi.yaml` | **15 مساراً/عملية** | **عينة أولية** |
| كتالوج الصلاحيات | **90 رمز صلاحية** | مقترح |
| البنية الخلفية | 0 متحكم أعمال، 5 خدمات أوامر | هيكل فقط |

**النتيجة:** العقد أوسع بكثير من OpenAPI ومن التنفيذ. لا يمكن اعتبار أي منها
«مطبقاً». OpenAPI تغطي 15 من 73 مساراً (~20.5%)، والبنية الخلفية تنفذ 9 أوامر
داخل خدمات بلا متحكمات.

---

## 2. تغطية العقد حسب المجال

| القسم | المسارات | أمثلة |
|---|---:|---|
| 3.1 الهوية والوصول والمراجع | 12 | `/me`, `/users`, `/roles`, `/reference/{list}` |
| 3.2 البيانات الرئيسية وSIAMED | 7 | `/products`, `/registrations`, `/siamed/imports` |
| 3.3 الشحنات والتشغيلات والمخزون | 9 | `/shipments`, `/lots`, `/inventory/accounts` |
| 3.4 العينات والمختبر | 10 | `/samples`, `/lab/orders`, `/lab/results` |
| 3.5 التفتيش والمخالفات والإجراءات | 8 | `/inspections`, `/violations`, `/corrective-actions` |
| 3.6 تصاريح النقل والحجز والإرسال | 8 | `/transport/permits`, `/manifests`, `/receipts` |
| 3.7 السحب والاستعادة والإتلاف | 8 | `/recalls`, `/recoveries`, `/destructions` |
| 3.8 القرارات والشكاوى والمستندات وسير العمل | 11 | `/decisions`, `/complaints`, `/documents`, `/workflow` |

---

## 3. مطابقة OpenAPI الـ15

| # | العملية | المسار | يقابل في العقد | دالة المحرك/الحالة |
|---:|---|---|---|---|
| 1 | `getCurrentUser` | `GET /me` | 3.1 | لا شيء — الهوية مفقودة |
| 2 | `getMyPermissions` | `GET /me/permissions` | 3.1 | لا شيء — لا مصادقة |
| 3 | `listInventoryAccounts` | `GET /inventory/accounts` | 3.3 | لا استعلام/متحكم |
| 4 | `receiveStock` | `POST /inventory/receipts` | 3.3 | `engine.receive_stock` — خدمة موجودة بلا متحكم |
| 5 | `placeInventoryHold` | `POST /inventory/holds` | 3.3 | `engine.place_hold` — خدمة موجودة بلا متحكم |
| 6 | `partialReleaseHold` | `POST /inventory/holds/{holdId}/partial-release` | 3.3 | `engine.release_hold` — خدمة موجودة |
| 7 | `approvePermitAndReserveAllLines` | `POST /transport/permits/{permitId}/approve-and-reserve` | 3.6 | **غير مدعوم ذرياً** — الحجز حالياً بسطر واحد |
| 8 | `createTransferManifest` | `POST /transport/permits/{permitId}/manifests` | 3.6 | `engine.open_transfer_manifest` |
| 9 | `dispatchManifest` | `POST /transport/manifests/{manifestId}/dispatch` | 3.6 | **غير مدعوم** — الإرسال بسطر |
| 10 | `createTransportReceipt` | `POST /transport/receipts` | 3.6 | `engine.receive_permit_line` — بلا أسطر متعددة |
| 11 | `approveLaboratoryResult` | `POST /laboratory/results/{resultId}/approve` | 3.4 | `engine.approve_lab_result` — ثغرة SoD |
| 12 | `applyLaboratoryDisposition` | `POST /laboratory/results/{resultId}/disposition` | 3.4 | `engine.apply_lab_disposition` |
| 13 | `executeRecallDestruction` | `POST /recalls/{recallId}/destructions` | 3.7 | `engine.destroy_stock` — ناقص |
| 14 | `decideApproval` | `POST /workflow/approvals/{approvalId}/decide` | 3.8 | `engine.decide_approval` — SoD ناقص |
| 15 | `queryAuditEvents` | `GET /audit/events` | 3.8 | لا استعلام/متحكم |

**ملاحظة:** 8 من 15 عمليات تقابل دوال محرك موجودة نظرياً، لكن **لا واحدة منها
موصولة بمتحكم أو مختبرة**. العمليات 7 و9 غير مدعومة ذرياً في المحرك الحالي.

---

## 4. الصلاحيات: التغطية والاستخدام

### 4.1 الأرقام

- 90 رمزاً في الكتالوج.
- 9 رموز مستخدمة فعلياً في خدمات الأوامر:
  `inventory.receive`, `inventory.hold`, `inventory.release_hold`,
  `transport.approve`, `transport.cancel_reservation`, `transport.dispatch`,
  `transport.receive`, `laboratory.result.approve`,
  `laboratory.disposition.apply`.
- **81 رمزاً بلا أي استخدام في الكود** (لكنها مطلوبة في العقد).

### 4.2 تعارضات دلالية

| # | الملاحظة | الأثر | القرار المقترح |
|---:|---|---|---|
| 1 | `transport.approve` تُستخدم لحجز المخزون | خلط اعتماد رقابي بتنفيذ مخزون | فصل `transport.reserve` أو توثيق الدمج |
| 2 | العقد يذكر `sampling.read/create/collect/...` لكن الكتالوج يحويها؟ | يجب التحقق | تدقيق الكتالوج مقابل العقد |
| 3 | `registration.*` غير مستخدمة | التسجيل بلا تنفيذ | المرحلة 5 |
| 4 | `workflow.task.claim` بلا خدمة | مهام بلا ملكية | المرحلة 5 |
| 5 | `audit.read` بلا متحكم | تدقيق غير قابل للاستعلام | المرحلة 5 |

**تنبيه:** الكتالوج نفسه بحالة `proposed`. لا يجوز منح صلاحيات إنتاجية قبل
اعتماد مصفوفة الأدوار والتفويض.

---

## 5. مطابقة البنية الخلفية

| العنصر | العقد | OpenAPI | الكود |
|---|---|---|---|
| مصادقة | OIDC/OAuth2 + فاعل موثوق | `bearerAuth` JWT | **غائبة** |
| `PermissionGuard` | إلزامي | غير ممثل | موجود، غير موصول |
| Idempotency | إلزامي لكل أمر | ترويسة معرّفة | يُمرّر للدوال، **بلا استرجاع نتيجة** |
| تطبيع الأخطاء | رموز ثابتة | مخطط `Error` | جزئي في المشغّل |
| Pagination | إلزامي | `Collection` | غير منفذ |
| `If-Match` | للتحرير | غير ممثل | غير منفذ |
| Outbox | مطلوب | غير ممثل | غير موجود |
| متحكمات | 73 مساراً | 15 | **0** |

---

## 6. عيوب مؤكدة في الحزمة

| # | العيب | الدليل | الأثر |
|---:|---|---|---|
| 1 | اعتماد npm غير موجود | `package.json`: `"openapi-generator-cli": "^2.15.0"` والحزمة على npm بإصدار 1.0.0 فقط | `npm install` يفشل بـ`ETARGET` — **مثبت بالتنفيذ**؛ نجح في نسخة معزولة بعد استبدالها بـ`@openapitools/openapi-generator-cli` |
| 2 | OpenAPI يفترض JWT | `bearerFormat: JWT` | يخالف حياد المزوّد (ADR-004) |
| 3 | OpenAPI بلا صلاحيات لكل عملية | لا `x-permission` | لا توليد عميل/حارس موثوق |
| 4 | عمليات مجمعة بلا دعم ذري | approve-and-reserve, dispatch-manifest | خطر اتساق مخزون |
| 5 | العقد يعد بـreplay | §0.5 | المحرك لا يخزّن النتيجة |
| 6 | `swagger-cli` مهجور | إصدار 4.0.4 | دين تقني، ليس عائقاً |
| 7 | لا مخطط موحد للأخطاء بين العقد وOpenAPI | حقول مختلفة | تعارض عميل |

---

## 7. قرار التوحيد

1. **العقد `SBDMA_Application_Services_API_Contract_v1.0.md` هو المرجع التصميمي.**
2. OpenAPI الحالية **عينة أولية** ولا تُستخدم لتوليد عميل نهائي.
3. يُعاد توليد OpenAPI في المرحلة 5/6 من العقد المعتمد، مع:
   - صلاحية مطلوبة لكل عملية (`x-permission` أو Security Scheme بصلاحيات)؛
   - مخطط موحد للأخطاء؛
   - ترويسات `Idempotency-Key` و`If-Match` و`X-Request-ID`؛
   - مخططات أوامر مطابقة للـ DTOs؛
   - عدم افتراض JWT؛ تعريف `bearer` مع وصف محايد للمزوّد.
4. تُصحح تبعية `openapi-generator-cli` إلى
   `@openapitools/openapi-generator-cli` في المرحلة 2 (تغيير موثق).
5. لا تُنفذ مسارات CRUD عامة؛ كل تغيير حالة عبر أمر صريح.

---

## 8. خطة المطابقة التنفيذية

| الخطوة | المخرج | المرحلة |
|---|---|---|
| 1 | اعتماد مصفوفة الصلاحيات والأدوار | 2 |
| 2 | إضافة `x-permission` ومراجعة العقود | 5 |
| 3 | توليد OpenAPI كاملة من العقد | 5 |
| 4 | تنفيذ DTOs والتحقق | 5 |
| 5 | تنفيذ المتحكمات لكل أمر | 5/6 |
| 6 | تطبيع الأخطاء واختبارات العقد | 6 |
| 7 | توليد عميل PWA من OpenAPI | 7 |
| 8 | اختبار عقد آلي في CI | 9 |

---

## 9. معايير القبول

1. كل مسار في العقد له صلاحية معلنة ومخطط طلب/استجابة.
2. OpenAPI صالحة 100% بأداة تحقق معتمدة.
3. كل عملية أمر لها اختبار إيجابي وسلبي واختبار صلاحية.
4. لا مسار بلا مصادقة عدا `/health/live` (إن اعتمد).
5. لا تباين بين العقد وOpenAPI والاختبارات.
6. لا ادعاء بـreplay قبل تنفيذ تخزين النتيجة واختباره.

هذه المعايير **غير محققة**؛ بوابة G-10 تبقى مفتوحة حتى التنفيذ.
