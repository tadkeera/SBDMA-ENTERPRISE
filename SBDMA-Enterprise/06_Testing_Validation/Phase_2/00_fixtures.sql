-- =============================================================================
-- SBDMA Phase 2 - Synthetic fixtures for the isolated test database
-- Target: sbdma_test on 127.0.0.1:55432 only
-- All identities, organizations, products and documents are synthetic.
-- =============================================================================
\set ON_ERROR_STOP on
BEGIN;

CREATE SCHEMA IF NOT EXISTS phase2;
DROP TABLE IF EXISTS phase2.results;
DROP TABLE IF EXISTS phase2.ids;
CREATE TABLE phase2.ids (
  k text PRIMARY KEY,
  v uuid NOT NULL
);
CREATE TABLE phase2.results (
  test_id text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('PASS','FAIL')),
  details text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE OR REPLACE FUNCTION phase2.id(p_key text)
RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT v FROM phase2.ids WHERE k = p_key;
$$;

CREATE OR REPLACE FUNCTION phase2.actor(p_key text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('app.user_id', phase2.id(p_key)::text, true);
END;
$$;

CREATE OR REPLACE FUNCTION phase2.assert(p_condition boolean, p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT COALESCE(p_condition, false) THEN
    RAISE EXCEPTION 'ASSERT_FAILED: %', p_message;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION phase2.record_pass(p_test text, p_details text DEFAULT '')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase2.results(test_id,status,details)
  VALUES (p_test,'PASS',p_details)
  ON CONFLICT (test_id) DO UPDATE
    SET status=EXCLUDED.status, details=EXCLUDED.details, recorded_at=clock_timestamp();
END;
$$;

CREATE OR REPLACE FUNCTION phase2.record_fail(p_test text, p_details text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase2.results(test_id,status,details)
  VALUES (p_test,'FAIL',p_details)
  ON CONFLICT (test_id) DO UPDATE
    SET status=EXCLUDED.status, details=EXCLUDED.details, recorded_at=clock_timestamp();
END;
$$;

CREATE OR REPLACE FUNCTION phase2.expect_error(p_sql text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_matched boolean := false;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM LIKE p_expected || '%' THEN
      v_matched := true;
    ELSE
      RAISE EXCEPTION 'UNEXPECTED_ERROR: expected [%], got [%]', p_expected, SQLERRM;
    END IF;
  END;
  IF NOT v_matched THEN
    RAISE EXCEPTION 'EXPECTED_ERROR_NOT_RAISED: %', p_expected;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION phase2.call_uuid(p_sql text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v uuid;
BEGIN
  EXECUTE p_sql INTO v;
  RETURN v;
END;
$$;

-- -----------------------------------------------------------------------------
-- Reference, organization and facilities
-- -----------------------------------------------------------------------------
INSERT INTO ref.units(unit_code, symbol, name_ar, name_en)
VALUES ('BOX','BOX','علبة','Box')
ON CONFLICT (unit_code) DO NOTHING;

WITH ins AS (
  INSERT INTO core.organizations(organization_code,name_ar,organization_type)
  VALUES ('ORG-SBDMA-TEST','هيئة اختبار صناعية','SBDMA') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'org1',id FROM ins;

WITH ins AS (
  INSERT INTO core.organizations(organization_code,name_ar,organization_type)
  VALUES ('ORG-LAB-TEST','منظمة مختبر اختبار','LABORATORY') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'org2',id FROM ins;

WITH ins AS (
  INSERT INTO core.organizational_units(organization_id,parent_unit_id,unit_code,name_ar,unit_type)
  SELECT phase2.id('org1'),NULL,'UNIT-A','وحدة أ','DIVISION' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'unit_a',id FROM ins;

WITH ins AS (
  INSERT INTO core.organizational_units(organization_id,parent_unit_id,unit_code,name_ar,unit_type)
  SELECT phase2.id('org1'),phase2.id('unit_a'),'UNIT-A-CHILD','وحدة أ الفرعية','SECTION' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'unit_a_child',id FROM ins;

WITH ins AS (
  INSERT INTO core.organizational_units(organization_id,parent_unit_id,unit_code,name_ar,unit_type)
  SELECT phase2.id('org1'),NULL,'UNIT-B','وحدة ب','DIVISION' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'unit_b',id FROM ins;

WITH ins AS (
  INSERT INTO core.facilities(organization_id,facility_code,name_ar,facility_type,organizational_unit_id)
  SELECT phase2.id('org1'),'FAC-A','فرع أ','BRANCH',phase2.id('unit_a_child') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'fac_a',id FROM ins;

WITH ins AS (
  INSERT INTO core.facilities(organization_id,facility_code,name_ar,facility_type,organizational_unit_id)
  SELECT phase2.id('org1'),'FAC-B','فرع ب','BRANCH',phase2.id('unit_b') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'fac_b',id FROM ins;

WITH ins AS (
  INSERT INTO core.facilities(organization_id,facility_code,name_ar,facility_type,organizational_unit_id)
  SELECT phase2.id('org1'),'LAB-A','مختبر أ','LAB',phase2.id('unit_a_child') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'lab_a',id FROM ins;

WITH ins AS (
  INSERT INTO core.facilities(organization_id,facility_code,name_ar,facility_type,organizational_unit_id)
  SELECT phase2.id('org1'),'LAB-B','مختبر ب','LAB',phase2.id('unit_b') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'lab_b',id FROM ins;

WITH ins AS (
  INSERT INTO core.facilities(organization_id,facility_code,name_ar,facility_type)
  SELECT phase2.id('org2'),'FAC-ORG2','منشأة المنظمة الثانية','WAREHOUSE' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'fac_org2',id FROM ins;

WITH ins AS (
  INSERT INTO logistics.locations(facility_id,location_code,name_ar,location_type)
  SELECT phase2.id('fac_a'),'LOC-A','مخزن أ','WAREHOUSE' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'loc_a',id FROM ins;

WITH ins AS (
  INSERT INTO logistics.locations(facility_id,location_code,name_ar,location_type)
  SELECT phase2.id('fac_b'),'LOC-B','مخزن ب','WAREHOUSE' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'loc_b',id FROM ins;

WITH ins AS (
  INSERT INTO logistics.locations(facility_id,location_code,name_ar,location_type)
  SELECT phase2.id('fac_b'),'LOC-DEST','وجهة النقل','WAREHOUSE' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'loc_dest',id FROM ins;

WITH ins AS (
  INSERT INTO logistics.locations(facility_id,location_code,name_ar,location_type)
  SELECT phase2.id('fac_org2'),'LOC-ORG2','مخزن المنظمة الثانية','WAREHOUSE' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'loc_org2',id FROM ins;

-- -----------------------------------------------------------------------------
-- Importer, product, presentation and lots
-- -----------------------------------------------------------------------------
WITH ins AS (
  INSERT INTO mdm.importers(name_ar,name_en,local_license_no)
  VALUES ('مستورد اختبار صناعي','Synthetic Test Importer','TEST-LIC-001') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'importer1',id FROM ins;

WITH ins AS (
  INSERT INTO mdm.products(trade_name,generic_display_name,mah_name)
  VALUES ('دواء اختبار صناعي','Synthetic Test Product','Synthetic MAH') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'product1',id FROM ins;

WITH ins AS (
  INSERT INTO mdm.product_presentations(product_id,pack_unit_code)
  SELECT phase2.id('product1'),'BOX' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'presentation1',id FROM ins;

DO $$
DECLARE
  r record;
  v_lot uuid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('lot_inv','LOT-INV-001'),
      ('lot_trn','LOT-TRN-001'),
      ('lot_lab','LOT-LAB-001'),
      ('lot_lab_b','LOT-LAB-B-001'),
      ('lot_rec','LOT-REC-001'),
      ('lot_conc','LOT-CONC-001'),
      ('lot_idem','LOT-IDEM-001'),
      ('lot_reg','LOT-REG-001'),
      ('lot_kill','LOT-KILL-001'),
      ('lot_scope','LOT-SCOPE-001')
    ) AS t(k,lot_no)
  LOOP
    INSERT INTO logistics.lots(presentation_id,lot_number,expiry_date)
    VALUES (phase2.id('presentation1'),r.lot_no,current_date + 365)
    RETURNING id INTO v_lot;
    INSERT INTO phase2.ids(k,v) VALUES (r.k,v_lot);
  END LOOP;
END $$;

WITH ins AS (
  INSERT INTO logistics.shipments(shipment_no,importer_id,status)
  SELECT 'SHIP-TEST-001',phase2.id('importer1'),'REGISTERED' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'shipment1',id FROM ins;

WITH ins AS (
  INSERT INTO logistics.shipments(shipment_no,importer_id,status)
  SELECT 'SHIP-TEST-002',phase2.id('importer1'),'REGISTERED' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'shipment2',id FROM ins;

-- -----------------------------------------------------------------------------
-- Permissions, roles and synthetic users
-- -----------------------------------------------------------------------------
INSERT INTO core.permissions(permission_code,description) VALUES
  ('inventory.receive','Receive stock'),
  ('inventory.hold','Place stock hold'),
  ('inventory.release_hold','Release stock hold'),
  ('transport.approve','Approve transport reservation'),
  ('transport.cancel_reservation','Cancel transport reservation'),
  ('transport.dispatch','Dispatch permit line'),
  ('transport.receive','Receive permit line'),
  ('laboratory.result.approve','Approve laboratory result'),
  ('laboratory.disposition.apply','Apply laboratory disposition'),
  ('recall.destroy.execute','Execute destruction'),
  ('workflow.approvals.decide','Decide workflow approval'),
  ('inspection.close','Close inspection'),
  ('test.sod.first','Synthetic SoD first permission'),
  ('test.sod.second','Synthetic SoD second permission')
ON CONFLICT (permission_code) DO NOTHING;

INSERT INTO core.roles(role_code,role_name_ar,role_name_en) VALUES
  ('r_global_inv','مخزون عالمي','Global inventory'),
  ('r_global_trn','نقل عالمي','Global transport'),
  ('r_global_lab','مختبر عالمي','Global laboratory'),
  ('r_global_recall','إتلاف عالمي','Global recall'),
  ('r_global_workflow','اعتماد عالمي','Global workflow'),
  ('r_fac_a_inv','مخزون فرع أ','Facility A inventory'),
  ('r_lab_a','مختبر أ','Laboratory A'),
  ('r_unit_a_insp','تفتيش وحدة أ','Unit A inspection'),
  ('r_org_sbdma','مخزون المنظمة','Organization inventory'),
  ('r_sod','اختبار فصل المهام','Synthetic SoD')
ON CONFLICT (role_code) DO NOTHING;

INSERT INTO core.role_permissions(role_id,permission_id)
SELECT r.id,p.id
FROM (VALUES
  ('r_global_inv','inventory.receive'),
  ('r_global_inv','inventory.hold'),
  ('r_global_inv','inventory.release_hold'),
  ('r_global_trn','transport.approve'),
  ('r_global_trn','transport.cancel_reservation'),
  ('r_global_trn','transport.dispatch'),
  ('r_global_trn','transport.receive'),
  ('r_global_lab','laboratory.result.approve'),
  ('r_global_lab','laboratory.disposition.apply'),
  ('r_global_recall','recall.destroy.execute'),
  ('r_global_workflow','workflow.approvals.decide'),
  ('r_fac_a_inv','inventory.receive'),
  ('r_fac_a_inv','inventory.hold'),
  ('r_fac_a_inv','inventory.release_hold'),
  ('r_lab_a','laboratory.result.approve'),
  ('r_lab_a','laboratory.disposition.apply'),
  ('r_unit_a_insp','inspection.close'),
  ('r_org_sbdma','inventory.hold'),
  ('r_sod','test.sod.first'),
  ('r_sod','test.sod.second')
) AS m(role_code,permission_code)
JOIN core.roles r ON r.role_code=m.role_code
JOIN core.permissions p ON p.permission_code=m.permission_code
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  r record;
  v_staff uuid;
  v_user uuid;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('u_receiver','مستلم مخزون',true),
      ('u_holder','أمين مخزون',true),
      ('u_transport','مسؤول نقل',true),
      ('u_lab_analyst','محلل مختبر',true),
      ('u_lab_reviewer','مراجع مختبر',true),
      ('u_lab_approver','معتمد مختبر',true),
      ('u_lab_self','معتمد ومحلل',true),
      ('u_lab_a','معتمد مختبر أ',true),
      ('u_requester','مقدم طلب',true),
      ('u_approver','معتمد سير عمل',true),
      ('u_other_approver','معتمد آخر',true),
      ('u_destroy_approver','معتمد إتلاف',true),
      ('u_destroyer','منفذ إتلاف',true),
      ('u_scope_holder','أمين مخزون فرع أ',true),
      ('u_unit_a','مفتش وحدة أ',true),
      ('u_org','أمين مخزون المنظمة',true),
      ('u_inactive','مستخدم معطل',false),
      ('u_revoked','مستخدم بدور ملغى',true),
      ('u_no_perm','مستخدم بلا صلاحية',true),
      ('u_sod','مستخدم اختبار SoD',true)
    ) AS t(k,full_name,is_active)
  LOOP
    INSERT INTO core.staff(employee_no,full_name_ar,job_title,department)
    VALUES ('EMP-'||r.k,r.full_name,'Synthetic job','Synthetic department')
    RETURNING id INTO v_staff;
    INSERT INTO core.app_users(staff_id,username,display_name,is_active)
    VALUES (v_staff,r.k,r.full_name,r.is_active)
    RETURNING id INTO v_user;
    INSERT INTO phase2.ids(k,v) VALUES (r.k,v_user);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION phase2.grant_role(
  p_user_key text,
  p_role_code text,
  p_facility uuid DEFAULT NULL,
  p_unit uuid DEFAULT NULL,
  p_org uuid DEFAULT NULL,
  p_revoke boolean DEFAULT false
) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO core.user_roles(
    user_id,role_id,facility_id,organizational_unit_id,organization_id,revoked_at
  )
  SELECT phase2.id(p_user_key),r.id,p_facility,p_unit,p_org,
         CASE WHEN p_revoke THEN clock_timestamp() ELSE NULL END
  FROM core.roles r WHERE r.role_code=p_role_code;
END;
$$;

SELECT phase2.grant_role('u_receiver','r_global_inv');
SELECT phase2.grant_role('u_holder','r_global_inv');
SELECT phase2.grant_role('u_transport','r_global_trn');
SELECT phase2.grant_role('u_lab_approver','r_global_lab');
SELECT phase2.grant_role('u_lab_self','r_global_lab');
SELECT phase2.grant_role('u_lab_a','r_lab_a',phase2.id('lab_a'));
SELECT phase2.grant_role('u_approver','r_global_workflow');
SELECT phase2.grant_role('u_other_approver','r_global_workflow');
SELECT phase2.grant_role('u_destroy_approver','r_global_workflow');
SELECT phase2.grant_role('u_destroy_approver','r_global_recall');
SELECT phase2.grant_role('u_destroyer','r_global_recall');
SELECT phase2.grant_role('u_scope_holder','r_fac_a_inv',phase2.id('fac_a'));
SELECT phase2.grant_role('u_unit_a','r_unit_a_insp',NULL,phase2.id('unit_a'));
SELECT phase2.grant_role('u_org','r_org_sbdma',NULL,NULL,phase2.id('org1'));
SELECT phase2.grant_role('u_inactive','r_global_inv');
SELECT phase2.grant_role('u_revoked','r_global_inv',NULL,NULL,NULL,true);
SELECT phase2.grant_role('u_sod','r_sod');

-- -----------------------------------------------------------------------------
-- Transport fixtures
-- -----------------------------------------------------------------------------
WITH ins AS (
  INSERT INTO transport.permits(permit_no,importer_id,source_location_id,destination_location_id,status)
  SELECT 'PERMIT-INV-001',phase2.id('importer1'),phase2.id('loc_a'),phase2.id('loc_dest'),'APPROVED'
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'permit_inv',id FROM ins;
WITH ins AS (
  INSERT INTO transport.permit_lines(permit_id,lot_id,requested_quantity)
  SELECT phase2.id('permit_inv'),phase2.id('lot_inv'),200 RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'line_inv',id FROM ins;

WITH ins AS (
  INSERT INTO transport.permits(permit_no,importer_id,source_location_id,destination_location_id,status)
  SELECT 'PERMIT-TRN-001',phase2.id('importer1'),phase2.id('loc_a'),phase2.id('loc_dest'),'APPROVED'
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'permit_trn1',id FROM ins;
WITH ins AS (
  INSERT INTO transport.permit_lines(permit_id,lot_id,requested_quantity)
  SELECT phase2.id('permit_trn1'),phase2.id('lot_trn'),100 RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'line_trn1',id FROM ins;

WITH ins AS (
  INSERT INTO transport.permits(permit_no,importer_id,source_location_id,destination_location_id,status)
  SELECT 'PERMIT-TRN-002',phase2.id('importer1'),phase2.id('loc_a'),phase2.id('loc_dest'),'APPROVED'
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'permit_trn2',id FROM ins;
WITH ins AS (
  INSERT INTO transport.permit_lines(permit_id,lot_id,requested_quantity)
  SELECT phase2.id('permit_trn2'),phase2.id('lot_trn'),50 RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'line_trn2',id FROM ins;

WITH ins AS (
  INSERT INTO transport.receipts(permit_id,receipt_no)
  SELECT phase2.id('permit_trn1'),'RECEIPT-TRN-001' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'receipt_trn1',id FROM ins;
WITH ins AS (
  INSERT INTO transport.receipts(permit_id,receipt_no)
  SELECT phase2.id('permit_trn2'),'RECEIPT-TRN-002' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'receipt_trn2',id FROM ins;

WITH ins AS (
  INSERT INTO transport.permits(permit_no,importer_id,source_location_id,destination_location_id,status)
  SELECT 'PERMIT-CONC-001',phase2.id('importer1'),phase2.id('loc_a'),phase2.id('loc_dest'),'APPROVED'
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'permit_conc',id FROM ins;
WITH ins AS (
  INSERT INTO transport.permit_lines(permit_id,lot_id,requested_quantity)
  SELECT phase2.id('permit_conc'),phase2.id('lot_conc'),200 RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'line_conc',id FROM ins;

-- -----------------------------------------------------------------------------
-- Laboratory fixtures
-- -----------------------------------------------------------------------------
WITH ins AS (
  INSERT INTO laboratory.tests(test_code,test_name_ar,method_reference)
  VALUES ('TEST-001','فحص صناعي','Synthetic method') RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'test1',id FROM ins;

CREATE OR REPLACE FUNCTION phase2.create_lab_result(
  p_key text,
  p_lot_key text,
  p_lab_key text,
  p_analyst_key text,
  p_reviewer_key text
) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_sample uuid;
  v_order uuid;
  v_result uuid;
  v_test uuid;
BEGIN
  SELECT v INTO v_test FROM phase2.ids WHERE k='test1';
  INSERT INTO sampling.sample_cases(sample_case_no,lot_id,status)
  VALUES ('SC-'||p_key,phase2.id(p_lot_key),'SAMPLED') RETURNING id INTO v_sample;
  INSERT INTO laboratory.test_orders(order_no,sample_case_id,laboratory_facility_id,status)
  VALUES ('TO-'||p_key,v_sample,phase2.id(p_lab_key),'RECEIVED') RETURNING id INTO v_order;
  INSERT INTO laboratory.test_results(test_order_id,test_id,analyst_id,reviewed_by)
  VALUES (v_order,v_test,phase2.id(p_analyst_key),phase2.id(p_reviewer_key))
  RETURNING id INTO v_result;
  INSERT INTO phase2.ids(k,v) VALUES (p_key,v_result);
  RETURN v_result;
END;
$$;

SELECT phase2.create_lab_result('result_pass','lot_lab','lab_a','u_lab_analyst','u_lab_reviewer');
SELECT phase2.create_lab_result('result_fail','lot_lab','lab_a','u_lab_analyst','u_lab_reviewer');
SELECT phase2.create_lab_result('result_no_analyst','lot_lab','lab_a',NULL,'u_lab_reviewer');
SELECT phase2.create_lab_result('result_no_reviewer','lot_lab','lab_a','u_lab_analyst',NULL);
SELECT phase2.create_lab_result('result_self','lot_lab','lab_a','u_lab_self','u_lab_reviewer');
SELECT phase2.create_lab_result('result_same_person','lot_lab','lab_a','u_lab_analyst','u_lab_analyst');
SELECT phase2.create_lab_result('result_lab_b','lot_lab_b','lab_b','u_lab_analyst','u_lab_reviewer');
SELECT phase2.create_lab_result('result_scope_ok','lot_lab','lab_a','u_lab_analyst','u_lab_reviewer');

-- -----------------------------------------------------------------------------
-- Recall, evidence and workflow fixtures
-- -----------------------------------------------------------------------------
WITH ins AS (
  INSERT INTO recall.cases(recall_no,recall_type,reason,status)
  VALUES ('RECALL-TEST-001','DESTRUCTION','Synthetic recall for engine tests','APPROVED')
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'recall_rec',id FROM ins;
INSERT INTO recall.case_lots(recall_case_id,lot_id,target_quantity)
VALUES (phase2.id('recall_rec'),phase2.id('lot_rec'),100);

WITH ins AS (
  INSERT INTO recall.cases(recall_no,recall_type,reason,status)
  VALUES ('RECALL-TEST-002','DESTRUCTION','Synthetic recall for over-quantity test','APPROVED')
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'recall_inv',id FROM ins;
INSERT INTO recall.case_lots(recall_case_id,lot_id,target_quantity)
VALUES (phase2.id('recall_inv'),phase2.id('lot_inv'),100);

WITH ins AS (
  INSERT INTO documents.documents(title,issuer,confidentiality,created_by)
  VALUES ('محضر إتلاف صناعي','Synthetic issuer','INTERNAL',phase2.id('u_destroyer'))
  RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'evidence_rec',id FROM ins;

WITH ins AS (
  INSERT INTO workflow.approvals(
    entity_schema,entity_table,entity_id,approval_stage,requested_by,assigned_to,decision
  ) VALUES (
    'recall','cases',phase2.id('recall_rec'),'FINAL',
    phase2.id('u_requester'),phase2.id('u_destroy_approver'),'PENDING'
  ) RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'approval_rec',id FROM ins;

WITH ins AS (
  INSERT INTO workflow.approvals(
    entity_schema,entity_table,entity_id,approval_stage,requested_by,assigned_to,decision
  ) VALUES (
    'recall','cases',phase2.id('recall_inv'),'FINAL',
    phase2.id('u_requester'),phase2.id('u_destroy_approver'),'PENDING'
  ) RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'approval_inv',id FROM ins;

WITH ins AS (
  INSERT INTO workflow.approvals(
    entity_schema,entity_table,entity_id,approval_stage,requested_by,assigned_to,decision
  ) VALUES (
    'transport','permits',phase2.id('permit_inv'),'FINAL',
    phase2.id('u_requester'),phase2.id('u_approver'),'PENDING'
  ) RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'approval_assigned',id FROM ins;

WITH ins AS (
  INSERT INTO workflow.approvals(
    entity_schema,entity_table,entity_id,approval_stage,requested_by,assigned_to,decision
  ) VALUES (
    'transport','permits',phase2.id('permit_trn1'),'FINAL',
    phase2.id('u_approver'),phase2.id('u_approver'),'PENDING'
  ) RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'approval_maker',id FROM ins;

WITH ins AS (
  INSERT INTO inspection.inspections(inspection_no,facility_id,inspection_type,status)
  SELECT 'INSP-TEST-A',phase2.id('fac_a'),'ROUTINE','PLANNED' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'inspection_a',id FROM ins;

WITH ins AS (
  INSERT INTO inspection.inspections(inspection_no,facility_id,inspection_type,status)
  SELECT 'INSP-TEST-B',phase2.id('fac_b'),'ROUTINE','PLANNED' RETURNING id
) INSERT INTO phase2.ids(k,v) SELECT 'inspection_b',id FROM ins;

-- Approve the two recall cases as an independent approver, then keep the
-- resulting decision ids for the destruction tests.
DO $$
DECLARE
  v_decision uuid;
BEGIN
  PERFORM phase2.actor('u_destroy_approver');
  v_decision := engine.decide_approval(
    phase2.id('approval_rec'),'APPROVED','Synthetic fixture approval',
    'workflow.approvals.decide','fixture-approve-recall-rec-001');
  INSERT INTO phase2.ids(k,v) VALUES ('decision_rec',v_decision);
  v_decision := engine.decide_approval(
    phase2.id('approval_inv'),'APPROVED','Synthetic fixture approval',
    'workflow.approvals.decide','fixture-approve-recall-inv-001');
  INSERT INTO phase2.ids(k,v) VALUES ('decision_inv',v_decision);
END $$;

COMMIT;

\echo 'FIXTURES READY'
SELECT count(*) AS ids FROM phase2.ids;
SELECT test_id,status,details FROM phase2.results ORDER BY test_id;
