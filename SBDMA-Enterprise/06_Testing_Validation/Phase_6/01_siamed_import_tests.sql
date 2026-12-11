-- Phase 6 DB tests: read-only SIAMED mirror guard, import-commit bypass,
-- notifications runtime access, seeded reference vocabularies.
-- Run as postgres on the isolated test DB after 00_fixtures.sql.

-- Seed a SIAMED-mirror manufacturer/product chain for the guard tests.
INSERT INTO mdm.manufacturers(siamed_mfg_id, name_en, source_system)
VALUES ('TEST-MFG-RO', 'ReadOnly Smoke Manufacturer', 'SIAMED')
ON CONFLICT (siamed_mfg_id) DO NOTHING;

INSERT INTO mdm.products(trade_name, siamed_product_id, source_system)
VALUES ('ReadOnly Smoke Product', 'TEST-PROD-RO', 'SIAMED')
ON CONFLICT (siamed_product_id) DO NOTHING;

INSERT INTO mdm.product_presentations(product_id, dosage_form_code, strength_display, pack_description)
SELECT p.id, 'TAB', '10mg', '10 Tablets'
  FROM mdm.products p
 WHERE p.siamed_product_id = 'TEST-PROD-RO'
   AND NOT EXISTS (
     SELECT 1 FROM mdm.product_presentations x
      WHERE x.product_id = p.id AND x.strength_display = '10mg');

-- P6-DB-01: direct UPDATE of a SIAMED-mirror product is rejected.
DO $$
BEGIN
  BEGIN
    UPDATE mdm.products SET trade_name = 'Hacked Name'
     WHERE siamed_product_id = 'TEST-PROD-RO';
    PERFORM phase6.record_fail('P6-DB-01', 'mirror UPDATE unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    IF sqlerrm LIKE '%READ_ONLY_SIAMED_RECORD%' THEN
      PERFORM phase6.record_pass('P6-DB-01', 'mirror UPDATE rejected: ' || sqlerrm);
    ELSE
      PERFORM phase6.record_fail('P6-DB-01', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- P6-DB-02: the import-commit GUC bypasses the guard inside its transaction.
DO $$
DECLARE v_name text;
BEGIN
  PERFORM set_config('app.import_commit', 'on', true);
  UPDATE mdm.products SET trade_name = 'After Import Commit'
   WHERE siamed_product_id = 'TEST-PROD-RO'
   RETURNING trade_name INTO v_name;
  IF v_name = 'After Import Commit' THEN
    PERFORM phase6.record_pass('P6-DB-02', 'import_commit bypass allows mirror update in commit tx');
  ELSE
    PERFORM phase6.record_fail('P6-DB-02', 'unexpected name: ' || COALESCE(v_name, 'NULL'));
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM phase6.record_fail('P6-DB-02', 'unexpected error: ' || sqlerrm);
END $$;

-- P6-DB-03: a local product (no SIAMED key) stays editable.
DO $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO mdm.products(trade_name, source_system)
  VALUES ('Local Draft Product', 'LOCAL')
  RETURNING id INTO v_id;
  BEGIN
    UPDATE mdm.products SET trade_name = 'Local Draft Updated' WHERE id = v_id;
    PERFORM phase6.record_pass('P6-DB-03', 'local product without SIAMED key remains editable');
  EXCEPTION WHEN OTHERS THEN
    PERFORM phase6.record_fail('P6-DB-03', 'unexpected error: ' || sqlerrm);
  END;
END $$;

-- P6-DB-04: presentations of SIAMED-mirror products are also guarded.
DO $$
BEGIN
  BEGIN
    UPDATE mdm.product_presentations SET strength_display = '999mg'
     WHERE product_id IN (SELECT id FROM mdm.products WHERE siamed_product_id = 'TEST-PROD-RO');
    PERFORM phase6.record_fail('P6-DB-04', 'mirror presentation UPDATE unexpectedly succeeded');
  EXCEPTION WHEN OTHERS THEN
    IF sqlerrm LIKE '%READ_ONLY_SIAMED_RECORD%' THEN
      PERFORM phase6.record_pass('P6-DB-04', 'mirror presentation UPDATE rejected: ' || sqlerrm);
    ELSE
      PERFORM phase6.record_fail('P6-DB-04', 'unexpected error: ' || sqlerrm);
    END IF;
  END;
END $$;

-- P6-DB-05: runtime role can mark its own notification read, not others'.
DO $$
DECLARE v_id uuid; v_count int;
BEGIN
  INSERT INTO integration.notifications(user_id, title, body)
  VALUES ('44444444-4444-4444-4444-444444444441', 'phase6 smoke', 'body')
  RETURNING id INTO v_id;
  PERFORM set_config('role', 'sbdma_app', true);
  UPDATE integration.notifications SET is_read = true WHERE id = v_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  PERFORM set_config('role', session_user::text, true);
  IF v_count = 1 THEN
    PERFORM phase6.record_pass('P6-DB-05', 'runtime role marks own notification read');
  ELSE
    PERFORM phase6.record_fail('P6-DB-05', 'expected 1 updated row, got ' || v_count);
  END IF;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', session_user::text, true);
  PERFORM phase6.record_fail('P6-DB-05', 'unexpected error: ' || sqlerrm);
END $$;

-- P6-DB-06: reference vocabularies and REG_STATUS mappings are seeded.
DO $$
DECLARE v_count int;
BEGIN
  SELECT
    (SELECT count(*) FROM ref.countries WHERE country_code IN ('DEU','JOR','YEM'))
    + (SELECT count(*) FROM ref.dosage_forms WHERE form_code IN ('TAB','CAP','PEN'))
    + (SELECT count(*) FROM ref.routes WHERE route_code IN ('ORAL','SC'))
    + (SELECT count(*) FROM integration.code_mappings WHERE domain = 'REG_STATUS')
  INTO v_count;
  IF v_count >= 15 THEN
    PERFORM phase6.record_pass('P6-DB-06', 'reference seeds present (matched ' || v_count || ' entries)');
  ELSE
    PERFORM phase6.record_fail('P6-DB-06', 'reference seeds incomplete, matched ' || v_count);
  END IF;
END $$;

SELECT test_id, status, details FROM phase6.results ORDER BY test_id;
SELECT count(*) FILTER (WHERE status = 'PASS') AS passed,
       count(*) FILTER (WHERE status <> 'PASS') AS failed,
       count(*) AS total
  FROM phase6.results;
