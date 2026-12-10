# SBDMA – ERD v2.1 (مطابق لبنية SQL v2.1)

> المخطط التالي مبني على أسماء الجداول الفعلية في `SBDMA_Database_Schema_v2.1.sql`. يوضح العلاقات ذات المفاتيح الأجنبية الرئيسية؛ علاقات polymorphic مثل `entity_schema/entity_table/entity_id` لا يمكن فرضها بمفتاح أجنبي تقليدي، وتظل بحاجة إلى تحقق على مستوى الخدمة.

```mermaid
erDiagram
 core_organizations ||--o{ core_facilities : organization
 core_staff ||--o{ core_app_users : staff
 core_app_users ||--o{ core_user_roles : assigned
 core_roles ||--o{ core_user_roles : role
 core_facilities o|--o{ core_user_roles : scope
 core_roles ||--o{ core_role_permissions : grants
 core_permissions ||--o{ core_role_permissions : permission

 ref_countries ||--o{ mdm_manufacturers : origin
 ref_governorates ||--o{ mdm_importers : registered_in
 mdm_products ||--o{ mdm_product_registrations : registrations
 mdm_manufacturers o|--o{ mdm_product_registrations : manufactures
 mdm_importers o|--o{ mdm_product_registrations : agent
 mdm_products ||--o{ mdm_product_presentations : presentations
 mdm_product_registrations o|--o{ mdm_product_presentations : registration
 ref_dosage_forms o|--o{ mdm_product_presentations : dosage
 ref_routes o|--o{ mdm_product_presentations : route
 mdm_product_presentations ||--o{ mdm_product_ingredients : ingredients
 ref_active_ingredients ||--o{ mdm_product_ingredients : ingredient
 mdm_product_registrations ||--o{ mdm_registration_history : history

 integration_source_systems ||--o{ integration_import_batches : source
 integration_import_batches ||--o{ integration_staging_records : rows
 integration_source_systems ||--o{ integration_code_mappings : mappings
 integration_source_systems ||--o{ integration_sync_runs : syncs

 documents_documents ||--o{ documents_document_versions : versions
 documents_documents o|--o{ documents_certificates : certificate_file
 mdm_manufacturers o|--o{ documents_certificates : manufacturer
 mdm_importers o|--o{ documents_certificates : importer

 mdm_importers ||--o{ logistics_shipments : imports
 logistics_shipments ||--o{ logistics_shipment_lines : lines
 mdm_product_presentations ||--o{ logistics_lots : lot_product
 mdm_product_registrations o|--o{ logistics_lots : lot_registration
 logistics_lots ||--o{ logistics_shipment_lines : shipment_lot
 logistics_lots ||--o{ logistics_inventory_accounts : balance
 logistics_locations ||--o{ logistics_inventory_accounts : location
 logistics_lots ||--o{ logistics_inventory_ledger : movements
 logistics_locations ||--o{ logistics_inventory_ledger : movement_location

 logistics_shipments o|--o{ sampling_sample_cases : samples
 logistics_lots ||--o{ sampling_sample_cases : sampled_lot
 sampling_sample_cases ||--o{ sampling_sample_transfers : transfers
 sampling_sample_cases ||--o{ sampling_custody_events : custody
 sampling_sample_cases ||--o{ laboratory_test_orders : test_orders
 laboratory_test_orders ||--o{ laboratory_test_results : results
 laboratory_tests ||--o{ laboratory_test_results : test

 mdm_importers ||--o{ transport_permits : permit_owner
 logistics_locations ||--o{ transport_permits : source_location
 transport_permits ||--o{ transport_permit_lines : lines
 logistics_lots ||--o{ transport_permit_lines : transported_lot
 transport_permits ||--o{ transport_receipts : receipts
 transport_receipts ||--o{ transport_receipt_lines : receipt_lines
 transport_permit_lines ||--o{ transport_receipt_lines : received_line

 mdm_importers o|--o{ inspection_inspections : inspected_importer
 core_facilities o|--o{ inspection_inspections : inspected_facility
 inspection_inspections ||--o{ inspection_inspection_team : team
 core_staff ||--o{ inspection_inspection_team : member
 inspection_inspections ||--o{ inspection_findings : findings
 inspection_inspections o|--o{ inspection_violations : violations
 inspection_violations ||--o{ inspection_corrective_actions : corrective_actions

 regulatory_decisions o|--o{ regulatory_restrictions : authorizes
 regulatory_decisions o|--o{ recall_cases : decision
 recall_cases ||--o{ recall_case_lots : scope
 logistics_lots ||--o{ recall_case_lots : recalled_lot

 mdm_importers o|--o{ complaints_cases : related_importer
 mdm_products o|--o{ complaints_cases : related_product

 regulatory_rule_definitions ||--o{ regulatory_rule_versions : versions
 regulatory_rule_versions ||--o{ regulatory_rule_evaluation_results : evaluated_rule
 regulatory_rule_evaluations ||--o{ regulatory_rule_evaluation_results : results
 workflow_definitions ||--o{ workflow_states : states
 workflow_definitions ||--o{ workflow_transitions : transitions
 workflow_states ||--o{ workflow_transitions : from_state
 workflow_states ||--o{ workflow_transitions : to_state
 workflow_definitions ||--o{ workflow_instances : instances
 workflow_instances ||--o{ workflow_state_history : history
 workflow_states ||--o{ workflow_instances : current_state

 core_app_users o|--o{ audit_events : actor
```

## ملاحظات مطابقة مهمة
- `core.user_roles` في v2.1 أصبح له `id` مستقل، مع فهرس فريد جزئي يعالج الإسناد العام (`facility_id IS NULL`) والإسناد المقيد بمنشأة.
- علاقات `documents.document_links`, `regulatory.restrictions`, `workflow.tasks`, `workflow.approvals`, `workflow.instances` التي تستخدم مراجع متعددة الأشكال ليست FK فعلية إلى الكيانات المستهدفة.
- `logistics.inventory_ledger` لا يحدّث الأرصدة بذاته. يجب منع الكتابة المباشرة للأرصدة وتوفير خدمة/إجراءات ذرية تستخدم قفل الصفوف وتكتب الحساب والدفتر في معاملة واحدة.
- `transport.receipt_lines` يضيف تفصيلاً لاستلام كل بند تصريح، بينما تبقى قواعد الكميات الجزئية والتسويات بحاجة إلى إجراءات ذرية واختبارات.
- `laboratory.guard_approved_result()` يمنع تعديل/حذف نتيجة لها `approved_at`؛ التصحيح يكون بإصدار لاحق مرتبط بسجل قرار تصحيحي.
- سجل القواعد يحتفظ ببيانات المرجع القانوني، لكن صحة المرجع وتفويض المعتمد لا تثبت إلا بمستندات رسمية من الهيئة.
