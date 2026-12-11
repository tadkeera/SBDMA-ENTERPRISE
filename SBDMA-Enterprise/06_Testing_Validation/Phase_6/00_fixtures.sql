-- Phase 6 harness helpers (disposable phase6 schema holds only the harness).
BEGIN;

CREATE SCHEMA IF NOT EXISTS phase6;
CREATE TABLE IF NOT EXISTS phase6.results (
  test_id text PRIMARY KEY,
  status text NOT NULL,
  details text NOT NULL
);

CREATE OR REPLACE FUNCTION phase6.record_pass(p_test text, p_details text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase6.results VALUES (p_test, 'PASS', p_details)
  ON CONFLICT (test_id) DO UPDATE SET status = 'PASS', details = EXCLUDED.details;
END $$;

CREATE OR REPLACE FUNCTION phase6.record_fail(p_test text, p_details text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO phase6.results VALUES (p_test, 'FAIL', p_details)
  ON CONFLICT (test_id) DO UPDATE SET status = 'FAIL', details = EXCLUDED.details;
END $$;

COMMIT;
