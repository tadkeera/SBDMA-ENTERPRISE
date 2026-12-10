# SBDMA – Logical ERD v1.0
## مخطط العلاقات المنطقي الشامل – مسودة تأسيسية

> هذا ERD منطقي على مستوى المجالات والكيانات الرئيسية، وليس استخراجاً حرفياً من SQL Schema v2.0. يجب مواءمة أسماء الجداول والمفاتيح والكاردينالية مع ملف SQL الأصلي قبل اعتباره ERD فعلياً.

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ FACILITIES : owns
  ORGANIZATIONS ||--o{ USERS : employs
  USERS ||--o{ USER_ROLE_ASSIGNMENTS : assigned
  ROLES ||--o{ USER_ROLE_ASSIGNMENTS : grants
  FACILITIES ||--o{ USER_ROLE_ASSIGNMENTS : scopes

  COUNTRIES ||--o{ MANUFACTURERS : origin
  MANUFACTURERS ||--o{ MANUFACTURER_CERTIFICATES : holds
  MANUFACTURERS ||--o{ PRODUCTS : manufactures
  IMPORTERS ||--o{ IMPORTER_LICENSES : holds
  IMPORTERS ||--o{ SHIPMENTS : imports
  PRODUCTS ||--o{ PRODUCT_REGISTRATIONS : registered_as
  PRODUCTS ||--o{ PRODUCT_INGREDIENTS : contains
  ACTIVE_INGREDIENTS ||--o{ PRODUCT_INGREDIENTS : ingredient
  PRODUCT_REGISTRATIONS ||--o{ REGISTRATION_HISTORY : changes
  PRODUCT_REGISTRATIONS ||--o{ SIAMED_SNAPSHOTS : sourced_from

  SIAMED_IMPORT_BATCHES ||--o{ SIAMED_STAGING_ROWS : contains
  SIAMED_STAGING_ROWS }o--|| PRODUCT_REGISTRATIONS : maps_to
  SIAMED_IMPORT_BATCHES ||--o{ SIAMED_ROW_ERRORS : reports
  SOURCE_SYSTEMS ||--o{ SIAMED_IMPORT_BATCHES : supplies

  IMPORTERS ||--o{ SHIPMENTS : submits
  SHIPMENTS ||--o{ SHIPMENT_LINES : contains
  PRODUCTS ||--o{ SHIPMENT_LINES : identifies
  SHIPMENT_LINES ||--o{ LOTS : creates_or_references
  LOTS ||--o{ INVENTORY_ACCOUNTS : held_at
  FACILITIES ||--o{ INVENTORY_ACCOUNTS : stores
  INVENTORY_ACCOUNTS ||--o{ INVENTORY_LEDGER : movement_history

  SHIPMENTS ||--o{ INSPECTIONS : inspected
  INSPECTIONS ||--o{ INSPECTION_FINDINGS : records
  INSPECTION_FINDINGS ||--o{ VIOLATIONS : may_raise
  VIOLATIONS ||--o{ CAPA_CASES : requires
  CAPA_CASES ||--o{ CAPA_VERIFICATIONS : verified_by

  SHIPMENT_LINES ||--o{ SAMPLE_REQUESTS : sampled
  SAMPLE_REQUESTS ||--o{ SAMPLES : creates
  SAMPLES ||--o{ CUSTODY_EVENTS : custody
  SAMPLES ||--o{ LAB_TEST_ORDERS : tested
  LAB_TEST_ORDERS ||--o{ LAB_RESULTS : produces
  LAB_RESULTS ||--o{ LAB_RESULT_REVIEWS : reviewed

  LOTS ||--o{ HOLD_ORDERS : subject_to
  HOLD_ORDERS ||--o{ HOLD_LINES : covers
  LOTS ||--o{ TRANSPORT_PERMIT_LINES : transported
  TRANSPORT_PERMITS ||--o{ TRANSPORT_PERMIT_LINES : includes
  TRANSPORT_PERMITS ||--o{ DELIVERY_CONFIRMATIONS : confirmed_by
  DELIVERY_CONFIRMATIONS ||--o{ DELIVERY_DISCREPANCIES : may_have

  LOTS ||--o{ RECALL_LINES : recalled
  RECALL_CASES ||--o{ RECALL_LINES : includes
  RECALL_CASES ||--o{ RECALL_NOTIFICATIONS : notifies
  RECALL_LINES ||--o{ RECALL_RESPONSES : receives
  RECALL_CASES ||--o{ DESTRUCTION_ORDERS : may_authorize
  DESTRUCTION_ORDERS ||--o{ DESTRUCTION_EXECUTIONS : executed_as

  COMPLAINTS ||--o{ COMPLAINT_ACTIONS : handled_by
  DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versioned
  DOCUMENTS ||--o{ DOCUMENT_LINKS : linked
  WORKFLOW_DEFINITIONS ||--o{ WORKFLOW_INSTANCES : instantiates
  WORKFLOW_INSTANCES ||--o{ WORKFLOW_TASKS : has
  WORKFLOW_INSTANCES ||--o{ APPROVAL_DECISIONS : decided_by
  USERS ||--o{ AUDIT_EVENTS : performs
  RULE_DEFINITIONS ||--o{ RULE_VERSIONS : versioned
  RULE_VERSIONS ||--o{ RULE_EVALUATIONS : evaluated
  RULE_EVALUATIONS ||--o{ RULE_EVALUATION_RESULTS : returns
```

## حدود المجالات والملكية
| المجال | الكيانات الأساسية | مصدر الحقيقة |
|---|---|---|
| الهوية والصلاحيات | organizations, facilities, users, roles, assignments | SBDMA |
| البيانات الدوائية | products, registrations, manufacturers, importers, ingredients | التسجيل: SIAMED؛ البيانات التشغيلية: SBDMA |
| التكامل | source systems, batches, staging, mappings, row errors | SBDMA |
| الوثائق | documents, versions, links, certificates | SBDMA |
| الشحنات والمخزون | shipments, lines, lots, accounts, ledger | SBDMA |
| التحريز والعينات والمختبر | hold orders, samples, custody, tests, results | SBDMA |
| النقل والاستلام | permits, permit lines, confirmations, discrepancies | SBDMA |
| التفتيش والامتثال | inspections, findings, violations, CAPA | SBDMA |
| السحب والإتلاف | recall cases, lines, notifications, responses, destruction | SBDMA |
| الشكاوى | complaints, actions | SBDMA |
| القواعد وسير العمل | rules, versions, evaluations, workflows, tasks, approvals | SBDMA |
| التدقيق والتقارير | audit events, reporting views | SBDMA |

## ضوابط العلاقات
1. لا تستخدم cascade delete على سجلات لها أثر رقابي؛ استخدم الإلغاء/الأرشفة والإصدارات.
2. يجب أن تكون كل كمية مرتبطة بوحدة قياس وصنف وتشغيلة وموقع.
3. كل قرار يعتمد على لقطة أو مرجع ثابت لبيانات SIAMED والقواعد التي كانت نافذة وقت القرار.
4. يجب استبدال polymorphic foreign keys بعلاقات حقيقية حيثما أمكن.
5. الجداول الواردة أعلاه أسماء منطقية؛ لا تفترض تطابقها الحرفي مع أسماء جداول SQL v2.0.
