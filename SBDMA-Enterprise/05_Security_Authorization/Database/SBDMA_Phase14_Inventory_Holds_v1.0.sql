-- =============================================================================
-- SBDMA Phase 14 - Inventory Transaction Engine Completion + Holds/Quarantine
-- File: SBDMA_Phase14_Inventory_Holds_v1.0.sql
-- Target: PostgreSQL 15+ / SBDMA test database (sbdma_test)
-- Apply AFTER: logistics/mdm/documents baseline migrations and Phase 12/13.
--
-- Owner direction (2026-12-12): Inventory Management + Holds and
-- Quarantine Management after closing Phase 13.
--
-- Existing engine retained (unchanged signatures, backward compatible):
--   engine.post_inventory, engine.receive_stock, engine.place_hold,
--   engine.release_hold, engine.reserve_stock, engine.unreserve_stock,
--   engine.destroy_stock and the append-only logistics.inventory_ledger.
-- place_hold/release_hold are re-created with identical signatures and
-- additionally write engine.hold_events decision history rows.
--
-- Added here:
--   * logistics.inventory_accounts.quantity_quarantined bucket (available =
--     on_hand - held - reserved - quarantined, enforced by check + service).
--   * logistics.inventory_ledger.quarantined_delta and movement types
--     ISSUE, QUARANTINE, RELEASE_QUARANTINE.
--   * engine.post_inventory_full (4-bucket poster used by new functions;
--     legacy post_inventory kept for transport/recall callers).
--   * engine.issue_stock, engine.transfer_stock, engine.adjust_stock,
--     engine.quarantine_stock, engine.release_quarantine_stock.
--   * Hold approval workflow: engine.request_hold creates PENDING_APPROVAL
--     without moving stock; engine.approve_hold moves stock to ACTIVE;
--     engine.reject_hold closes as REJECTED. hold_cases gains scope_type
--     (PRODUCT/BATCH/QUANTITY), reason_code, legal_reference, inspection /
--     laboratory links and approver/rejecter audit columns.
--     BATCH scope holds the full available quantity at the location
--     (validated at request, recomputed at approval).
--   * engine.hold_events append-only decision history.
--   * Stock reconciliation: logistics.stock_counts + stock_count_lines with
--     engine.create_stock_count / record_stock_count_line /
--     review_stock_count / apply_stock_count (apply posts ADJUSTMENT
--     variances through the ledger).
--   * logistics.locations.parent_location_id (storage locations under a
--     warehouse location) and logistics.stock_adjustments audit rows.
--   * New permissions inventory.issue/transfer/adjust/reconcile/quarantine/
--     release_quarantine and provisional role mapping (see section 10).
--
-- Idempotent: safe to re-run.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Quarantined bucket on accounts + ledger
-- ---------------------------------------------------------------------------
ALTER TABLE logistics.inventory_accounts
  ADD COLUMN IF NOT EXISTS quantity_quarantined numeric(18,3) NOT NULL DEFAULT 0;

DO $$
BEGIN
  -- Widen the allocation check to include the quarantined bucket.
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_accounts_check'
  ) THEN
    ALTER TABLE logistics.inventory_accounts DROP CONSTRAINT inventory_accounts_check;
  END IF;
  ALTER TABLE logistics.inventory_accounts
    ADD CONSTRAINT inventory_accounts_check
    CHECK ((quantity_held + quantity_reserved + quantity_quarantined) <= quantity_on_hand);

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_accounts_quantity_quarantined_check'
  ) THEN
    ALTER TABLE logistics.inventory_accounts
      ADD CONSTRAINT inventory_accounts_quantity_quarantined_check
      CHECK (quantity_quarantined >= 0);
  END IF;
END $$;

ALTER TABLE logistics.inventory_ledger
  ADD COLUMN IF NOT EXISTS quarantined_delta numeric(18,3) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_ledger_movement_type_check'
  ) THEN
    ALTER TABLE logistics.inventory_ledger DROP CONSTRAINT inventory_ledger_movement_type_check;
  END IF;
  ALTER TABLE logistics.inventory_ledger
    ADD CONSTRAINT inventory_ledger_movement_type_check
    CHECK (movement_type = ANY (ARRAY[
      'RECEIPT', 'HOLD', 'RELEASE_HOLD', 'RESERVE', 'UNRESERVE',
      'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN', 'DESTRUCTION', 'ADJUSTMENT',
      'ISSUE', 'QUARANTINE', 'RELEASE_QUARANTINE'
    ]));
END $$;

COMMENT ON COLUMN logistics.inventory_accounts.quantity_quarantined IS
  'Phase 14: quantity physically present but quarantined (neither available, held nor reserved).';
COMMENT ON COLUMN logistics.inventory_ledger.quarantined_delta IS
  'Phase 14: quarantined-bucket delta for QUARANTINE/RELEASE_QUARANTINE movements (0 for legacy movements).';

-- ---------------------------------------------------------------------------
-- 2) Warehouse hierarchy (storage locations under a warehouse)
-- ---------------------------------------------------------------------------
ALTER TABLE logistics.locations
  ADD COLUMN IF NOT EXISTS parent_location_id uuid REFERENCES logistics.locations(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'locations_parent_not_self'
  ) THEN
    ALTER TABLE logistics.locations
      ADD CONSTRAINT locations_parent_not_self
      CHECK (parent_location_id IS NULL OR parent_location_id <> id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS locations_parent_idx
  ON logistics.locations (parent_location_id);

COMMENT ON COLUMN logistics.locations.parent_location_id IS
  'Phase 14: parent warehouse/storage location for zones, rooms and shelves.';

-- ---------------------------------------------------------------------------
-- 3) Stock adjustments audit, quarantine records, stock counts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS logistics.stock_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_no text NOT NULL UNIQUE,
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  quantity_delta numeric(18,3) NOT NULL CHECK (quantity_delta <> 0),
  reason text NOT NULL,
  transaction_id uuid,
  stock_count_id uuid,
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS stock_adjustments_lot_idx
  ON logistics.stock_adjustments (lot_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stock_adjustments_location_idx
  ON logistics.stock_adjustments (location_id, created_at DESC);

COMMENT ON TABLE logistics.stock_adjustments IS
  'Phase 14: every manual/stock-count adjustment posted to the ledger.';

CREATE TABLE IF NOT EXISTS logistics.quarantine_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quarantine_no text NOT NULL UNIQUE,
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  quantity numeric(18,3) NOT NULL CHECK (quantity > 0),
  released_quantity numeric(18,3) NOT NULL DEFAULT 0 CHECK (released_quantity >= 0),
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'PARTIALLY_RELEASED', 'RELEASED')),
  reason text NOT NULL,
  legal_reference text,
  inspection_id uuid REFERENCES inspection.inspections(id),
  laboratory_result_id uuid REFERENCES laboratory.test_results(id),
  created_by uuid REFERENCES core.app_users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT quarantine_records_released_not_above_quantity
    CHECK (released_quantity <= quantity)
);

CREATE INDEX IF NOT EXISTS quarantine_records_lot_idx
  ON logistics.quarantine_records (lot_id, status);
CREATE INDEX IF NOT EXISTS quarantine_records_location_idx
  ON logistics.quarantine_records (location_id, status);

COMMENT ON TABLE logistics.quarantine_records IS
  'Phase 14: quarantine decisions with legal reference and optional inspection/lab links.';

CREATE TABLE IF NOT EXISTS logistics.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_no text NOT NULL UNIQUE,
  location_id uuid NOT NULL REFERENCES logistics.locations(id),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'COUNTED', 'REVIEWED', 'CLOSED', 'CANCELLED')),
  created_by uuid NOT NULL REFERENCES core.app_users(id),
  reviewed_by uuid REFERENCES core.app_users(id),
  reviewed_at timestamptz,
  applied_by uuid REFERENCES core.app_users(id),
  applied_at timestamptz,
  apply_reason text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS stock_counts_location_idx
  ON logistics.stock_counts (location_id, status);

COMMENT ON TABLE logistics.stock_counts IS
  'Phase 14: stocktake/reconciliation header with snapshot, review and apply states.';

CREATE TABLE IF NOT EXISTS logistics.stock_count_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_count_id uuid NOT NULL REFERENCES logistics.stock_counts(id),
  lot_id uuid NOT NULL REFERENCES logistics.lots(id),
  system_quantity numeric(18,3) NOT NULL DEFAULT 0,
  counted_quantity numeric(18,3) CHECK (counted_quantity IS NULL OR counted_quantity >= 0),
  variance_quantity numeric(18,3)
    GENERATED ALWAYS AS (counted_quantity - system_quantity) STORED,
  notes text,
  counted_by uuid REFERENCES core.app_users(id),
  applied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT stock_count_lines_unique_lot UNIQUE (stock_count_id, lot_id)
);

CREATE INDEX IF NOT EXISTS stock_count_lines_count_idx
  ON logistics.stock_count_lines (stock_count_id);

COMMENT ON TABLE logistics.stock_count_lines IS
  'Phase 14: per-lot counted quantities; variance is generated (counted - system).';

-- stock_adjustments.stock_count_id gains its FK now that counts exist.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stock_adjustments_stock_count_fk'
  ) THEN
    ALTER TABLE logistics.stock_adjustments
      ADD CONSTRAINT stock_adjustments_stock_count_fk
      FOREIGN KEY (stock_count_id) REFERENCES logistics.stock_counts(id);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4) Hold enhancements: scope, reason code, legal ref, links, approval
-- ---------------------------------------------------------------------------
ALTER TABLE engine.hold_cases
  ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'QUANTITY',
  ADD COLUMN IF NOT EXISTS reason_code text,
  ADD COLUMN IF NOT EXISTS legal_reference text,
  ADD COLUMN IF NOT EXISTS inspection_id uuid REFERENCES inspection.inspections(id),
  ADD COLUMN IF NOT EXISTS laboratory_result_id uuid REFERENCES laboratory.test_results(id),
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES core.app_users(id),
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approval_reason text,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES core.app_users(id),
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hold_cases_scope_type_check'
  ) THEN
    ALTER TABLE engine.hold_cases
      ADD CONSTRAINT hold_cases_scope_type_check
      CHECK (scope_type IN ('PRODUCT', 'BATCH', 'QUANTITY'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hold_cases_reason_code_check'
  ) THEN
    ALTER TABLE engine.hold_cases
      ADD CONSTRAINT hold_cases_reason_code_check
      CHECK (reason_code IS NULL OR reason_code IN (
        'QUALITY_SUSPECT', 'LAB_FAILURE', 'INSPECTION_FINDING',
        'REGULATORY_ORDER', 'RECALL', 'DOCUMENT_MISMATCH', 'OTHER'
      ));
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hold_cases_status_check'
  ) THEN
    ALTER TABLE engine.hold_cases DROP CONSTRAINT hold_cases_status_check;
  END IF;
  ALTER TABLE engine.hold_cases
    ADD CONSTRAINT hold_cases_status_check
    CHECK (status = ANY (ARRAY[
      'PENDING_APPROVAL', 'ACTIVE', 'PARTIALLY_RELEASED',
      'RELEASED', 'REJECTED', 'CANCELLED'
    ]));
END $$;

COMMENT ON COLUMN engine.hold_cases.scope_type IS
  'Phase 14: PRODUCT (product-level reason applied per lot/location), BATCH (full available lot quantity at location) or QUANTITY (explicit partial quantity).';
COMMENT ON COLUMN engine.hold_cases.reason_code IS
  'Phase 14: coded hold reason (see hold_cases_reason_code_check).';
COMMENT ON COLUMN engine.hold_cases.legal_reference IS
  'Phase 14: legal/regulatory reference supporting the hold decision.';

-- ---------------------------------------------------------------------------
-- 5) Hold decision history (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS engine.hold_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id uuid NOT NULL REFERENCES engine.hold_cases(id),
  event_type text NOT NULL
    CHECK (event_type IN (
      'REQUESTED', 'PLACED', 'APPROVED', 'REJECTED',
      'PARTIAL_RELEASE', 'FULL_RELEASE', 'CANCELLED'
    )),
  quantity numeric(18,3),
  reason text,
  legal_reference text,
  actor_user_id uuid REFERENCES core.app_users(id),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS hold_events_hold_idx
  ON engine.hold_events (hold_id, occurred_at);

COMMENT ON TABLE engine.hold_events IS
  'Phase 14: append-only hold decision history (request/approve/reject/release trail).';

DROP TRIGGER IF EXISTS trg_hold_events_append_only ON engine.hold_events;
CREATE TRIGGER trg_hold_events_append_only
  BEFORE UPDATE OR DELETE ON engine.hold_events
  FOR EACH ROW EXECUTE FUNCTION engine.reject_mutation();

-- ---------------------------------------------------------------------------
-- 6) updated_at + audit triggers for new mutable tables
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('logistics', 'stock_adjustments'),
      ('logistics', 'quarantine_records'),
      ('logistics', 'stock_counts'),
      ('logistics', 'stock_count_lines')
    ) AS v(schema_name, table_name)
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON %2$I.%1$I',
      r.table_name, r.schema_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON %2$I.%1$I
         FOR EACH ROW EXECUTE FUNCTION core.set_updated_at()',
      r.table_name, r.schema_name
    );
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_%1$s_audit ON %2$I.%1$I',
      r.table_name, r.schema_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_audit
         AFTER INSERT OR UPDATE OR DELETE ON %2$I.%1$I
         FOR EACH ROW EXECUTE FUNCTION audit.capture_row_change()',
      r.table_name, r.schema_name
    );
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7) Runtime grants
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA logistics TO sbdma_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA logistics TO sbdma_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA logistics TO sbdma_app;
GRANT SELECT, INSERT ON engine.hold_events TO sbdma_app;
REVOKE UPDATE, DELETE ON engine.hold_events FROM sbdma_app;
GRANT INSERT, UPDATE ON engine.idempotency_keys TO sbdma_app;
GRANT SELECT, INSERT ON ALL TABLES IN SCHEMA engine TO sbdma_app;

-- ---------------------------------------------------------------------------
-- 8) Engine: 4-bucket poster (new; legacy post_inventory retained)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.post_inventory_full(
  p_lot_id uuid, p_location_id uuid, p_movement_type text,
  p_on_hand_delta numeric, p_held_delta numeric, p_reserved_delta numeric,
  p_quarantined_delta numeric, p_reason text,
  p_reference_schema text, p_reference_table text, p_reference_id uuid,
  p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
AS $function$
DECLARE
  v_actor uuid;
  v_account logistics.inventory_accounts%ROWTYPE;
  v_existing logistics.inventory_ledger%ROWTYPE;
  v_tx uuid := gen_random_uuid();
BEGIN
  v_actor := engine.current_actor();
  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'VALID_IDEMPOTENCY_KEY_REQUIRED';
  END IF;

  SELECT * INTO v_existing
  FROM logistics.inventory_ledger
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF v_existing.lot_id = p_lot_id
       AND v_existing.location_id = p_location_id
       AND v_existing.movement_type = p_movement_type
       AND v_existing.on_hand_delta = p_on_hand_delta
       AND v_existing.held_delta = p_held_delta
       AND v_existing.reserved_delta = p_reserved_delta
       AND v_existing.quarantined_delta = p_quarantined_delta
       AND v_existing.reference_schema IS NOT DISTINCT FROM p_reference_schema
       AND v_existing.reference_table IS NOT DISTINCT FROM p_reference_table
       AND v_existing.reference_id IS NOT DISTINCT FROM p_reference_id
       AND v_existing.reason IS NOT DISTINCT FROM p_reason
    THEN
      RETURN v_existing.transaction_id;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  INSERT INTO logistics.inventory_accounts(lot_id, location_id)
    VALUES (p_lot_id, p_location_id) ON CONFLICT (lot_id, location_id) DO NOTHING;
  SELECT * INTO v_account FROM logistics.inventory_accounts
    WHERE lot_id = p_lot_id AND location_id = p_location_id FOR UPDATE;

  IF v_account.quantity_on_hand + p_on_hand_delta < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_ON_HAND';
  END IF;
  IF v_account.quantity_held + p_held_delta < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_HELD';
  END IF;
  IF v_account.quantity_reserved + p_reserved_delta < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_RESERVED';
  END IF;
  IF v_account.quantity_quarantined + p_quarantined_delta < 0 THEN
    RAISE EXCEPTION 'INSUFFICIENT_QUARANTINED';
  END IF;
  IF v_account.quantity_held + p_held_delta
     + v_account.quantity_reserved + p_reserved_delta
     + v_account.quantity_quarantined + p_quarantined_delta
     > v_account.quantity_on_hand + p_on_hand_delta THEN
    RAISE EXCEPTION 'ALLOCATED_STOCK_EXCEEDS_ON_HAND';
  END IF;

  UPDATE logistics.inventory_accounts SET
    quantity_on_hand = quantity_on_hand + p_on_hand_delta,
    quantity_held = quantity_held + p_held_delta,
    quantity_reserved = quantity_reserved + p_reserved_delta,
    quantity_quarantined = quantity_quarantined + p_quarantined_delta,
    updated_at = clock_timestamp()
  WHERE id = v_account.id;

  INSERT INTO logistics.inventory_ledger(
    transaction_id, lot_id, location_id, movement_type, quantity_delta,
    on_hand_delta, held_delta, reserved_delta, quarantined_delta,
    reference_schema, reference_table, reference_id,
    recorded_by, reason, idempotency_key)
  VALUES (v_tx, p_lot_id, p_location_id, p_movement_type,
    CASE
      WHEN p_on_hand_delta <> 0 THEN p_on_hand_delta
      WHEN p_held_delta <> 0 THEN p_held_delta
      WHEN p_reserved_delta <> 0 THEN p_reserved_delta
      ELSE p_quarantined_delta
    END,
    p_on_hand_delta, p_held_delta, p_reserved_delta, p_quarantined_delta,
    p_reference_schema, p_reference_table, p_reference_id,
    v_actor, p_reason, p_idempotency_key);
  RETURN v_tx;
END $function$;

-- Helper (internal): available quantity at a lot/location.
CREATE OR REPLACE FUNCTION engine.available_quantity(p_lot_id uuid, p_location_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
AS $function$
  SELECT COALESCE(
    (SELECT quantity_on_hand - quantity_held - quantity_reserved - quantity_quarantined
       FROM logistics.inventory_accounts
      WHERE lot_id = p_lot_id AND location_id = p_location_id),
    0
  );
$function$;

-- ---------------------------------------------------------------------------
-- 9) Engine: issue / transfer / adjust
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.issue_stock(
  p_lot_id uuid, p_location_id uuid, p_quantity numeric,
  p_reference_schema text, p_reference_table text, p_reference_id uuid,
  p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_tx uuid;
BEGIN
  v_actor := security.require_location_permission(
    'inventory.issue', p_location_id,
    p_reference_schema, p_reference_table, p_reference_id);
  v_replay := engine.begin_idempotent(
    'inventory.issue_stock', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id, 'location_id', p_location_id,
      'quantity', p_quantity,
      'reference_schema', p_reference_schema,
      'reference_table', p_reference_table,
      'reference_id', p_reference_id, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
  IF p_quantity > engine.available_quantity(p_lot_id, p_location_id) THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE';
  END IF;
  v_tx := engine.post_inventory_full(p_lot_id, p_location_id, 'ISSUE',
    -p_quantity, 0, 0, 0, p_reason,
    p_reference_schema, p_reference_table, p_reference_id, p_idempotency_key);
  PERFORM security.record_location_action('inventory.issue', p_location_id,
    COALESCE(p_reference_schema, 'logistics'),
    COALESCE(p_reference_table, 'inventory_accounts'),
    COALESCE(p_reference_id, p_lot_id),
    jsonb_build_object('transaction_id', v_tx, 'quantity', p_quantity));
  PERFORM engine.complete_idempotent('inventory.issue_stock', p_idempotency_key, v_tx);
  RETURN v_tx;
END $function$;

CREATE OR REPLACE FUNCTION engine.transfer_stock(
  p_lot_id uuid, p_from_location_id uuid, p_to_location_id uuid,
  p_quantity numeric, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_tx_out uuid; v_tx_in uuid;
BEGIN
  IF p_from_location_id = p_to_location_id THEN
    RAISE EXCEPTION 'SAME_LOCATION_TRANSFER';
  END IF;
  v_actor := security.require_location_permission(
    'inventory.transfer', p_from_location_id,
    'logistics', 'locations', p_to_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.transfer_stock', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id,
      'from_location_id', p_from_location_id,
      'to_location_id', p_to_location_id,
      'quantity', p_quantity, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
  IF p_quantity > engine.available_quantity(p_lot_id, p_from_location_id) THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE';
  END IF;
  v_tx_out := engine.post_inventory_full(p_lot_id, p_from_location_id, 'TRANSFER_OUT',
    -p_quantity, 0, 0, 0, p_reason,
    'logistics', 'locations', p_to_location_id,
    p_idempotency_key || ':out');
  v_tx_in := engine.post_inventory_full(p_lot_id, p_to_location_id, 'TRANSFER_IN',
    p_quantity, 0, 0, 0, p_reason,
    'logistics', 'locations', p_from_location_id,
    p_idempotency_key || ':in');
  PERFORM security.record_location_action('inventory.transfer', p_from_location_id,
    'logistics', 'locations', p_to_location_id,
    jsonb_build_object('transaction_out', v_tx_out, 'transaction_in', v_tx_in,
      'quantity', p_quantity));
  PERFORM engine.complete_idempotent('inventory.transfer_stock', p_idempotency_key, v_tx_out);
  RETURN v_tx_out;
END $function$;

CREATE OR REPLACE FUNCTION engine.adjust_stock(
  p_lot_id uuid, p_location_id uuid, p_quantity_delta numeric,
  p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_tx uuid; v_no text;
BEGIN
  v_actor := security.require_location_permission('inventory.adjust', p_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.adjust_stock', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id, 'location_id', p_location_id,
      'quantity_delta', p_quantity_delta, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity_delta = 0 THEN RAISE EXCEPTION 'INVALID_ADJUSTMENT_QUANTITY'; END IF;
  v_tx := engine.post_inventory_full(p_lot_id, p_location_id, 'ADJUSTMENT',
    p_quantity_delta, 0, 0, 0, p_reason,
    'logistics', 'inventory_accounts', p_lot_id, p_idempotency_key);
  v_no := 'ADJ-' || upper(substr(md5(v_tx::text), 1, 8));
  INSERT INTO logistics.stock_adjustments(
    adjustment_no, lot_id, location_id, quantity_delta, reason,
    transaction_id, created_by)
  VALUES (v_no, p_lot_id, p_location_id, p_quantity_delta, p_reason, v_tx, v_actor);
  PERFORM security.record_location_action('inventory.adjust', p_location_id,
    'logistics', 'stock_adjustments', p_lot_id,
    jsonb_build_object('transaction_id', v_tx, 'quantity_delta', p_quantity_delta));
  PERFORM engine.complete_idempotent('inventory.adjust_stock', p_idempotency_key, v_tx);
  RETURN v_tx;
END $function$;

-- ---------------------------------------------------------------------------
-- 10) Engine: quarantine / release quarantine
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.quarantine_stock(
  p_lot_id uuid, p_location_id uuid, p_quantity numeric,
  p_reason text, p_legal_reference text,
  p_inspection_id uuid, p_laboratory_result_id uuid,
  p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_record uuid; v_no text;
BEGIN
  v_actor := security.require_location_permission('inventory.quarantine', p_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.quarantine_stock', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id, 'location_id', p_location_id,
      'quantity', p_quantity, 'reason', p_reason,
      'legal_reference', p_legal_reference,
      'inspection_id', p_inspection_id,
      'laboratory_result_id', p_laboratory_result_id));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
  IF p_quantity > engine.available_quantity(p_lot_id, p_location_id) THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE';
  END IF;
  v_record := gen_random_uuid();
  v_no := 'QUA-' || upper(substr(md5(v_record::text), 1, 8));
  INSERT INTO logistics.quarantine_records(
    id, quarantine_no, lot_id, location_id, quantity, reason, legal_reference,
    inspection_id, laboratory_result_id, created_by)
  VALUES (v_record, v_no, p_lot_id, p_location_id, p_quantity, p_reason,
    p_legal_reference, p_inspection_id, p_laboratory_result_id, v_actor);
  PERFORM engine.post_inventory_full(p_lot_id, p_location_id, 'QUARANTINE',
    0, 0, 0, p_quantity, p_reason,
    'logistics', 'quarantine_records', v_record, p_idempotency_key);
  PERFORM security.record_location_action('inventory.quarantine', p_location_id,
    'logistics', 'quarantine_records', v_record,
    jsonb_build_object('quantity', p_quantity));
  PERFORM engine.complete_idempotent('inventory.quarantine_stock', p_idempotency_key, v_record);
  RETURN v_record;
END $function$;

CREATE OR REPLACE FUNCTION engine.release_quarantine_stock(
  p_quarantine_id uuid, p_quantity numeric, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE q logistics.quarantine_records%ROWTYPE; v_actor uuid; v_tx uuid; v_replay uuid;
BEGIN
  SELECT * INTO q FROM logistics.quarantine_records
   WHERE id = p_quarantine_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'QUARANTINE_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.release_quarantine', q.location_id,
    'logistics', 'quarantine_records', q.id);
  v_replay := engine.begin_idempotent(
    'inventory.release_quarantine_stock', p_idempotency_key,
    jsonb_build_object('quarantine_id', p_quarantine_id,
      'quantity', p_quantity, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF q.status = 'RELEASED' THEN RAISE EXCEPTION 'QUARANTINE_NOT_ACTIVE'; END IF;
  IF p_quantity <= 0 OR q.released_quantity + p_quantity > q.quantity THEN
    RAISE EXCEPTION 'INVALID_RELEASE_QUANTITY';
  END IF;
  v_tx := engine.post_inventory_full(q.lot_id, q.location_id, 'RELEASE_QUARANTINE',
    0, 0, 0, -p_quantity, p_reason,
    'logistics', 'quarantine_records', q.id, p_idempotency_key);
  UPDATE logistics.quarantine_records
     SET released_quantity = released_quantity + p_quantity,
         status = CASE
           WHEN released_quantity + p_quantity = quantity THEN 'RELEASED'
           ELSE 'PARTIALLY_RELEASED'
         END
   WHERE id = q.id;
  PERFORM security.record_location_action('inventory.release_quarantine', q.location_id,
    'logistics', 'quarantine_records', q.id,
    jsonb_build_object('transaction_id', v_tx, 'quantity', p_quantity));
  PERFORM engine.complete_idempotent(
    'inventory.release_quarantine_stock', p_idempotency_key, v_tx);
  RETURN v_tx;
END $function$;

-- ---------------------------------------------------------------------------
-- 11) Engine: hold approval workflow + decision history
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.request_hold(
  p_lot_id uuid, p_location_id uuid, p_quantity numeric, p_hold_no text,
  p_reason text, p_reason_code text, p_legal_reference text,
  p_inspection_id uuid, p_laboratory_result_id uuid,
  p_source_schema text, p_source_table text, p_source_id uuid,
  p_scope_type text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_hold uuid; v_available numeric;
BEGIN
  v_actor := security.require_location_permission('inventory.hold', p_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.request_hold', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id, 'location_id', p_location_id,
      'quantity', p_quantity, 'hold_no', p_hold_no, 'reason', p_reason,
      'reason_code', p_reason_code, 'legal_reference', p_legal_reference,
      'scope_type', p_scope_type));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
  v_available := engine.available_quantity(p_lot_id, p_location_id);
  IF p_scope_type = 'BATCH' AND p_quantity <> v_available THEN
    RAISE EXCEPTION 'BATCH_HOLD_QUANTITY_MISMATCH';
  END IF;
  IF p_quantity > v_available THEN
    RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE';
  END IF;
  v_hold := gen_random_uuid();
  INSERT INTO engine.hold_cases(
    id, hold_no, lot_id, location_id, quantity, hold_reason,
    reason_code, legal_reference, inspection_id, laboratory_result_id,
    scope_type, source_schema, source_table, source_id, status, created_by)
  VALUES (v_hold, p_hold_no, p_lot_id, p_location_id, p_quantity, p_reason,
    p_reason_code, p_legal_reference, p_inspection_id, p_laboratory_result_id,
    COALESCE(p_scope_type, 'QUANTITY'),
    p_source_schema, p_source_table, p_source_id, 'PENDING_APPROVAL', v_actor);
  INSERT INTO engine.hold_events(
    hold_id, event_type, quantity, reason, legal_reference, actor_user_id)
  VALUES (v_hold, 'REQUESTED', p_quantity, p_reason, p_legal_reference, v_actor);
  PERFORM security.record_location_action('inventory.hold', p_location_id,
    'engine', 'hold_cases', v_hold,
    jsonb_build_object('quantity', p_quantity, 'scope_type', p_scope_type));
  PERFORM engine.complete_idempotent('inventory.request_hold', p_idempotency_key, v_hold);
  RETURN v_hold;
END $function$;

CREATE OR REPLACE FUNCTION engine.approve_hold(
  p_hold_id uuid, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE h engine.hold_cases%ROWTYPE; v_actor uuid; v_replay uuid; v_effective numeric;
BEGIN
  SELECT * INTO h FROM engine.hold_cases WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.approve', h.location_id,
    'engine', 'hold_cases', h.id);
  v_replay := engine.begin_idempotent(
    'inventory.approve_hold', p_idempotency_key,
    jsonb_build_object('hold_id', p_hold_id, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF h.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'HOLD_NOT_PENDING_APPROVAL';
  END IF;
  IF h.scope_type = 'BATCH' THEN
    v_effective := engine.available_quantity(h.lot_id, h.location_id);
    IF v_effective <= 0 THEN RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE'; END IF;
  ELSE
    v_effective := h.quantity;
    IF v_effective > engine.available_quantity(h.lot_id, h.location_id) THEN
      RAISE EXCEPTION 'INSUFFICIENT_AVAILABLE';
    END IF;
  END IF;
  PERFORM engine.post_inventory_full(h.lot_id, h.location_id, 'HOLD',
    0, v_effective, 0, 0, h.hold_reason,
    'engine', 'hold_cases', h.id, p_idempotency_key);
  UPDATE engine.hold_cases
     SET status = 'ACTIVE', quantity = v_effective,
         approved_by = v_actor, approved_at = clock_timestamp(),
         approval_reason = p_reason
   WHERE id = h.id;
  INSERT INTO engine.hold_events(
    hold_id, event_type, quantity, reason, legal_reference, actor_user_id)
  VALUES (h.id, 'APPROVED', v_effective, p_reason, h.legal_reference, v_actor);
  PERFORM security.record_location_action('inventory.approve', h.location_id,
    'engine', 'hold_cases', h.id,
    jsonb_build_object('quantity', v_effective));
  PERFORM engine.complete_idempotent('inventory.approve_hold', p_idempotency_key, h.id);
  RETURN h.id;
END $function$;

CREATE OR REPLACE FUNCTION engine.reject_hold(
  p_hold_id uuid, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE h engine.hold_cases%ROWTYPE; v_actor uuid; v_replay uuid;
BEGIN
  SELECT * INTO h FROM engine.hold_cases WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.approve', h.location_id,
    'engine', 'hold_cases', h.id);
  v_replay := engine.begin_idempotent(
    'inventory.reject_hold', p_idempotency_key,
    jsonb_build_object('hold_id', p_hold_id, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF h.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'HOLD_NOT_PENDING_APPROVAL';
  END IF;
  UPDATE engine.hold_cases
     SET status = 'REJECTED',
         rejected_by = v_actor, rejected_at = clock_timestamp(),
         rejection_reason = p_reason
   WHERE id = h.id;
  INSERT INTO engine.hold_events(
    hold_id, event_type, quantity, reason, legal_reference, actor_user_id)
  VALUES (h.id, 'REJECTED', h.quantity, p_reason, h.legal_reference, v_actor);
  PERFORM security.record_location_action('inventory.approve', h.location_id,
    'engine', 'hold_cases', h.id,
    jsonb_build_object('rejected', true));
  PERFORM engine.complete_idempotent('inventory.reject_hold', p_idempotency_key, h.id);
  RETURN h.id;
END $function$;

-- place_hold: identical signature/behaviour, plus PLACED decision history.
CREATE OR REPLACE FUNCTION engine.place_hold(
  p_lot_id uuid, p_location_id uuid, p_quantity numeric, p_hold_no text,
  p_reason text, p_source_schema text, p_source_table text, p_source_id uuid,
  p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_hold uuid; v_replay uuid;
BEGIN
  v_actor := security.require_location_permission('inventory.hold', p_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.place_hold', p_idempotency_key,
    jsonb_build_object('lot_id', p_lot_id, 'location_id', p_location_id,
      'quantity', p_quantity, 'hold_no', p_hold_no, 'reason', p_reason,
      'source_schema', p_source_schema, 'source_table', p_source_table,
      'source_id', p_source_id));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF p_quantity <= 0 THEN RAISE EXCEPTION 'QUANTITY_MUST_BE_POSITIVE'; END IF;
  v_hold := gen_random_uuid();
  INSERT INTO engine.hold_cases(
    id, hold_no, lot_id, location_id, quantity, hold_reason,
    source_schema, source_table, source_id, created_by)
  VALUES (v_hold, p_hold_no, p_lot_id, p_location_id, p_quantity, p_reason,
    p_source_schema, p_source_table, p_source_id, v_actor);
  PERFORM engine.post_inventory(p_lot_id, p_location_id, 'HOLD',
    0, p_quantity, 0, p_reason, p_source_schema, p_source_table,
    p_source_id, p_idempotency_key);
  INSERT INTO engine.hold_events(
    hold_id, event_type, quantity, reason, actor_user_id)
  VALUES (v_hold, 'PLACED', p_quantity, p_reason, v_actor);
  PERFORM security.record_location_action('inventory.hold', p_location_id,
    'engine', 'hold_cases', v_hold,
    jsonb_build_object('quantity', p_quantity));
  PERFORM engine.complete_idempotent('inventory.place_hold', p_idempotency_key, v_hold);
  RETURN v_hold;
END $function$;

-- release_hold: identical signature/behaviour, plus decision history.
CREATE OR REPLACE FUNCTION engine.release_hold(
  p_hold_id uuid, p_quantity numeric, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE h engine.hold_cases%ROWTYPE; v_actor uuid; v_tx uuid; v_replay uuid;
  v_event text;
BEGIN
  SELECT * INTO h FROM engine.hold_cases WHERE id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'HOLD_NOT_ACTIVE'; END IF;
  v_actor := security.require_location_permission(
    'inventory.release_hold', h.location_id,
    'engine', 'hold_cases', h.id);
  v_replay := engine.begin_idempotent(
    'inventory.release_hold', p_idempotency_key,
    jsonb_build_object('hold_id', p_hold_id, 'quantity', p_quantity,
      'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF h.status IN ('RELEASED', 'CANCELLED', 'REJECTED', 'PENDING_APPROVAL') THEN
    RAISE EXCEPTION 'HOLD_NOT_ACTIVE';
  END IF;
  IF p_quantity <= 0 OR h.released_quantity + p_quantity > h.quantity THEN
    RAISE EXCEPTION 'INVALID_RELEASE_QUANTITY';
  END IF;
  v_tx := engine.post_inventory(h.lot_id, h.location_id, 'RELEASE_HOLD',
    0, -p_quantity, 0, p_reason, 'engine', 'hold_cases', h.id,
    p_idempotency_key);
  v_event := CASE WHEN h.released_quantity + p_quantity = h.quantity
    THEN 'FULL_RELEASE' ELSE 'PARTIAL_RELEASE' END;
  UPDATE engine.hold_cases
     SET released_quantity = released_quantity + p_quantity,
         status = CASE
           WHEN released_quantity + p_quantity = quantity THEN 'RELEASED'
           ELSE 'PARTIALLY_RELEASED'
         END
   WHERE id = h.id;
  INSERT INTO engine.hold_events(
    hold_id, event_type, quantity, reason, legal_reference, actor_user_id)
  VALUES (h.id, v_event, p_quantity, p_reason, h.legal_reference, v_actor);
  PERFORM security.record_location_action('inventory.release_hold', h.location_id,
    'engine', 'hold_cases', h.id,
    jsonb_build_object('transaction_id', v_tx, 'quantity', p_quantity));
  PERFORM engine.complete_idempotent('inventory.release_hold', p_idempotency_key, v_tx);
  RETURN v_tx;
END $function$;

-- ---------------------------------------------------------------------------
-- 12) Engine: stock counts (reconciliation)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION engine.create_stock_count(
  p_location_id uuid, p_count_no text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE v_actor uuid; v_replay uuid; v_count uuid;
BEGIN
  v_actor := security.require_location_permission('inventory.reconcile', p_location_id);
  v_replay := engine.begin_idempotent(
    'inventory.create_stock_count', p_idempotency_key,
    jsonb_build_object('location_id', p_location_id, 'count_no', p_count_no));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  v_count := gen_random_uuid();
  INSERT INTO logistics.stock_counts(id, count_no, location_id, created_by)
  VALUES (v_count, p_count_no, p_location_id, v_actor);
  INSERT INTO logistics.stock_count_lines(stock_count_id, lot_id, system_quantity)
  SELECT v_count, ia.lot_id, ia.quantity_on_hand
    FROM logistics.inventory_accounts ia
   WHERE ia.location_id = p_location_id AND ia.quantity_on_hand > 0;
  PERFORM security.record_location_action('inventory.reconcile', p_location_id,
    'logistics', 'stock_counts', v_count,
    jsonb_build_object('count_no', p_count_no));
  PERFORM engine.complete_idempotent(
    'inventory.create_stock_count', p_idempotency_key, v_count);
  RETURN v_count;
END $function$;

CREATE OR REPLACE FUNCTION engine.record_stock_count_line(
  p_stock_count_id uuid, p_lot_id uuid, p_counted_quantity numeric,
  p_notes text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE c logistics.stock_counts%ROWTYPE; v_actor uuid; v_replay uuid; v_line uuid;
  v_system numeric;
BEGIN
  SELECT * INTO c FROM logistics.stock_counts
   WHERE id = p_stock_count_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_COUNT_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.reconcile', c.location_id,
    'logistics', 'stock_counts', c.id);
  v_replay := engine.begin_idempotent(
    'inventory.record_stock_count_line', p_idempotency_key,
    jsonb_build_object('stock_count_id', p_stock_count_id,
      'lot_id', p_lot_id, 'counted_quantity', p_counted_quantity,
      'notes', p_notes));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF c.status NOT IN ('DRAFT', 'COUNTED') THEN
    RAISE EXCEPTION 'STOCK_COUNT_NOT_RECORDABLE';
  END IF;
  IF p_counted_quantity IS NULL OR p_counted_quantity < 0 THEN
    RAISE EXCEPTION 'INVALID_COUNT_QUANTITY';
  END IF;
  SELECT COALESCE(
    (SELECT quantity_on_hand FROM logistics.inventory_accounts
      WHERE lot_id = p_lot_id AND location_id = c.location_id), 0)
  INTO v_system;
  INSERT INTO logistics.stock_count_lines(
    stock_count_id, lot_id, system_quantity, counted_quantity, notes, counted_by)
  VALUES (p_stock_count_id, p_lot_id, v_system, p_counted_quantity, p_notes, v_actor)
  ON CONFLICT (stock_count_id, lot_id) DO UPDATE SET
    system_quantity = EXCLUDED.system_quantity,
    counted_quantity = EXCLUDED.counted_quantity,
    notes = EXCLUDED.notes,
    counted_by = EXCLUDED.counted_by
  RETURNING id INTO v_line;
  IF c.status = 'DRAFT' THEN
    UPDATE logistics.stock_counts SET status = 'COUNTED' WHERE id = c.id;
  END IF;
  PERFORM security.record_location_action('inventory.reconcile', c.location_id,
    'logistics', 'stock_counts', c.id,
    jsonb_build_object('lot_id', p_lot_id, 'counted_quantity', p_counted_quantity));
  PERFORM engine.complete_idempotent(
    'inventory.record_stock_count_line', p_idempotency_key, v_line);
  RETURN v_line;
END $function$;

CREATE OR REPLACE FUNCTION engine.review_stock_count(
  p_stock_count_id uuid, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE c logistics.stock_counts%ROWTYPE; v_actor uuid; v_replay uuid; v_uncounted int;
BEGIN
  SELECT * INTO c FROM logistics.stock_counts
   WHERE id = p_stock_count_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_COUNT_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.review', c.location_id,
    'logistics', 'stock_counts', c.id);
  v_replay := engine.begin_idempotent(
    'inventory.review_stock_count', p_idempotency_key,
    jsonb_build_object('stock_count_id', p_stock_count_id));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF c.status <> 'COUNTED' THEN
    RAISE EXCEPTION 'STOCK_COUNT_NOT_REVIEWABLE';
  END IF;
  SELECT count(*) INTO v_uncounted FROM logistics.stock_count_lines
   WHERE stock_count_id = c.id AND counted_quantity IS NULL;
  IF v_uncounted > 0 THEN
    RAISE EXCEPTION 'UNCOUNTED_LINES_EXIST';
  END IF;
  UPDATE logistics.stock_counts
     SET status = 'REVIEWED', reviewed_by = v_actor, reviewed_at = clock_timestamp()
   WHERE id = c.id;
  PERFORM security.record_location_action('inventory.review', c.location_id,
    'logistics', 'stock_counts', c.id, '{}'::jsonb);
  PERFORM engine.complete_idempotent(
    'inventory.review_stock_count', p_idempotency_key, c.id);
  RETURN c.id;
END $function$;

CREATE OR REPLACE FUNCTION engine.apply_stock_count(
  p_stock_count_id uuid, p_reason text, p_idempotency_key text
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
DECLARE c logistics.stock_counts%ROWTYPE; v_actor uuid; v_replay uuid; ln record;
  v_tx uuid; v_no text;
BEGIN
  SELECT * INTO c FROM logistics.stock_counts
   WHERE id = p_stock_count_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'STOCK_COUNT_NOT_FOUND'; END IF;
  v_actor := security.require_location_permission(
    'inventory.approve', c.location_id,
    'logistics', 'stock_counts', c.id);
  v_replay := engine.begin_idempotent(
    'inventory.apply_stock_count', p_idempotency_key,
    jsonb_build_object('stock_count_id', p_stock_count_id, 'reason', p_reason));
  IF v_replay IS NOT NULL THEN RETURN v_replay; END IF;
  IF c.status <> 'REVIEWED' THEN
    RAISE EXCEPTION 'STOCK_COUNT_NOT_APPLIABLE';
  END IF;
  FOR ln IN
    SELECT * FROM logistics.stock_count_lines
     WHERE stock_count_id = c.id AND variance_quantity <> 0
     ORDER BY lot_id
  LOOP
    v_tx := engine.post_inventory_full(ln.lot_id, c.location_id, 'ADJUSTMENT',
      ln.variance_quantity, 0, 0, 0,
      COALESCE(p_reason, 'Stock count variance'),
      'logistics', 'stock_counts', c.id,
      p_idempotency_key || ':' || ln.lot_id::text);
    v_no := 'ADJ-' || upper(substr(md5(v_tx::text), 1, 8));
    INSERT INTO logistics.stock_adjustments(
      adjustment_no, lot_id, location_id, quantity_delta, reason,
      transaction_id, stock_count_id, created_by)
    VALUES (v_no, ln.lot_id, c.location_id, ln.variance_quantity,
      COALESCE(p_reason, 'Stock count variance'), v_tx, c.id, v_actor)
    ON CONFLICT (adjustment_no) DO NOTHING;
    UPDATE logistics.stock_count_lines
       SET applied_at = clock_timestamp()
     WHERE id = ln.id;
  END LOOP;
  UPDATE logistics.stock_counts
     SET status = 'CLOSED', applied_by = v_actor,
         applied_at = clock_timestamp(), apply_reason = p_reason
   WHERE id = c.id;
  PERFORM security.record_location_action('inventory.approve', c.location_id,
    'logistics', 'stock_counts', c.id,
    jsonb_build_object('reason', p_reason));
  PERFORM engine.complete_idempotent(
    'inventory.apply_stock_count', p_idempotency_key, c.id);
  RETURN c.id;
END $function$;

-- ---------------------------------------------------------------------------
-- 13) Permissions, provisional role mapping, screens, SoD
-- ---------------------------------------------------------------------------
INSERT INTO core.permissions(permission_code, description) VALUES
  ('inventory.issue', 'Phase 14: issue available stock out of a location'),
  ('inventory.transfer', 'Phase 14: transfer available stock between locations'),
  ('inventory.adjust', 'Phase 14: post manual stock adjustments'),
  ('inventory.reconcile', 'Phase 14: create and record stock counts'),
  ('inventory.quarantine', 'Phase 14: quarantine available stock with legal reference'),
  ('inventory.release_quarantine', 'Phase 14: release quarantined stock (partial or full)')
ON CONFLICT DO NOTHING;

UPDATE core.permissions SET description = 'Phase 14: request holds (pending approval) and place system holds'
 WHERE permission_code = 'inventory.hold';
UPDATE core.permissions SET description = 'Phase 14: approve/reject requested holds and apply reviewed stock counts'
 WHERE permission_code = 'inventory.approve';

-- Provisional owner-directed mapping (Phase 14 operational assignment, same
-- basis as Phase 12/13; to be confirmed in the next matrix revision).
INSERT INTO core.role_permissions(role_id, permission_id)
SELECT r.id, p.id
  FROM (VALUES
    ('WAREHOUSE_OFFICER', 'inventory.view'),
    ('WAREHOUSE_OFFICER', 'inventory.create'),
    ('WAREHOUSE_OFFICER', 'inventory.receive'),
    ('WAREHOUSE_OFFICER', 'inventory.issue'),
    ('WAREHOUSE_OFFICER', 'inventory.transfer'),
    ('WAREHOUSE_OFFICER', 'inventory.adjust'),
    ('WAREHOUSE_OFFICER', 'inventory.hold'),
    ('WAREHOUSE_OFFICER', 'inventory.release_hold'),
    ('WAREHOUSE_OFFICER', 'inventory.quarantine'),
    ('WAREHOUSE_OFFICER', 'inventory.release_quarantine'),
    ('WAREHOUSE_OFFICER', 'inventory.reconcile'),
    ('INVENTORY_CONTROLLER', 'inventory.view'),
    ('INVENTORY_CONTROLLER', 'inventory.submit'),
    ('INVENTORY_CONTROLLER', 'inventory.update'),
    ('INVENTORY_CONTROLLER', 'inventory.review'),
    ('INVENTORY_CONTROLLER', 'inventory.approve'),
    ('INVENTORY_CONTROLLER', 'inventory.reconcile')
  ) AS v(role_code, permission_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN core.permissions p ON p.permission_code = v.permission_code
ON CONFLICT DO NOTHING;

INSERT INTO security.role_screens(role_id, screen_code)
SELECT r.id, v.screen_code
  FROM (VALUES
    ('WAREHOUSE_OFFICER', 'inventory.balances'),
    ('WAREHOUSE_OFFICER', 'inventory.movements'),
    ('WAREHOUSE_OFFICER', 'inventory.counts'),
    ('INVENTORY_CONTROLLER', 'inventory.balances'),
    ('INVENTORY_CONTROLLER', 'inventory.movements'),
    ('INVENTORY_CONTROLLER', 'inventory.counts'),
    ('INVENTORY_CONTROLLER', 'inventory.differences'),
    ('INVENTORY_CONTROLLER', 'inventory.reconciliations')
  ) AS v(role_code, screen_code)
  JOIN core.roles r ON r.role_code = v.role_code
  JOIN security.screens s ON s.screen_code = v.screen_code
ON CONFLICT DO NOTHING;

INSERT INTO security.sod_rules(
  rule_code, rule_name_ar, rule_name_en,
  first_permission_code, second_permission_code,
  applies_to_same_entity, is_blocking, is_active,
  legal_reference, rationale, effective_from
) VALUES
  (
    'SOD-INV-HOLD-APPROVE',
    'طلب التحريز واعتماده بنفس الكيان',
    'Request and approve the same hold',
    'inventory.hold', 'inventory.approve',
    true, true, true, NULL,
    'Phase 14: the hold requester may not approve their own hold request.',
    CURRENT_DATE
  ),
  (
    'SOD-INV-REVIEW-APPROVE',
    'مراجعة الجرد واعتماده بنفس الكيان',
    'Review and approve/apply the same stock count',
    'inventory.review', 'inventory.approve',
    true, true, true, NULL,
    'Phase 14: the stock-count reviewer may not apply their own reviewed count.',
    CURRENT_DATE
  ),
  (
    'SOD-INV-RECONCILE-APPROVE',
    'إنشاء الجرد وتطبيقه بنفس الكيان',
    'Create a stock count and apply it',
    'inventory.reconcile', 'inventory.approve',
    true, true, true, NULL,
    'Phase 14: the stock-count creator may not apply their own count.',
    CURRENT_DATE
  )
ON CONFLICT (rule_code) DO UPDATE SET
  rule_name_ar = EXCLUDED.rule_name_ar,
  rule_name_en = EXCLUDED.rule_name_en,
  first_permission_code = EXCLUDED.first_permission_code,
  second_permission_code = EXCLUDED.second_permission_code,
  applies_to_same_entity = EXCLUDED.applies_to_same_entity,
  is_blocking = EXCLUDED.is_blocking,
  is_active = EXCLUDED.is_active,
  rationale = EXCLUDED.rationale,
  effective_from = COALESCE(security.sod_rules.effective_from, EXCLUDED.effective_from),
  updated_at = clock_timestamp();

-- ---------------------------------------------------------------------------
-- 14) Fail-closed verification
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tables integer;
  v_perms integer;
  v_sod integer;
  v_warehouse_perms integer;
  v_controller_approve boolean;
  v_quarantined_col boolean;
BEGIN
  SELECT count(*) INTO v_tables
    FROM information_schema.tables
   WHERE table_schema = 'logistics'
     AND table_name IN (
       'stock_adjustments', 'quarantine_records',
       'stock_counts', 'stock_count_lines'
     );
  IF v_tables <> 4 THEN
    RAISE EXCEPTION 'PHASE14_LOGISTICS_TABLE_COUNT_MISMATCH (expected=4 actual=%)', v_tables;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'engine' AND table_name = 'hold_events') THEN
    RAISE EXCEPTION 'PHASE14_HOLD_EVENTS_TABLE_MISSING';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'logistics' AND table_name = 'inventory_accounts'
       AND column_name = 'quantity_quarantined'
  ) INTO v_quarantined_col;
  IF NOT v_quarantined_col THEN
    RAISE EXCEPTION 'PHASE14_QUARANTINED_COLUMN_MISSING';
  END IF;

  SELECT count(*) INTO v_perms
    FROM core.permissions
   WHERE permission_code IN (
     'inventory.view', 'inventory.create', 'inventory.update',
     'inventory.submit', 'inventory.review', 'inventory.approve',
     'inventory.delete', 'inventory.receive', 'inventory.hold',
     'inventory.release_hold', 'inventory.issue', 'inventory.transfer',
     'inventory.adjust', 'inventory.reconcile', 'inventory.quarantine',
     'inventory.release_quarantine'
   );
  IF v_perms <> 16 THEN
    RAISE EXCEPTION 'PHASE14_INVENTORY_PERMISSION_COUNT_MISMATCH (expected=16 actual=%)', v_perms;
  END IF;

  SELECT count(*) INTO v_sod
    FROM security.sod_rules
   WHERE rule_code IN (
     'SOD-INV-CREATE-APPROVE', 'SOD-INV-HOLD-APPROVE',
     'SOD-INV-REVIEW-APPROVE', 'SOD-INV-RECONCILE-APPROVE'
   )
     AND is_active AND is_blocking AND applies_to_same_entity;
  IF v_sod <> 4 THEN
    RAISE EXCEPTION 'PHASE14_INVENTORY_SOD_RULE_COUNT_MISMATCH (expected=4 actual=%)', v_sod;
  END IF;

  SELECT count(*) INTO v_warehouse_perms
    FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'WAREHOUSE_OFFICER'
     AND p.permission_code IN (
       'inventory.receive', 'inventory.issue', 'inventory.transfer',
       'inventory.adjust', 'inventory.hold', 'inventory.release_hold',
       'inventory.quarantine', 'inventory.release_quarantine',
       'inventory.reconcile'
     );
  IF v_warehouse_perms <> 9 THEN
    RAISE EXCEPTION 'PHASE14_WAREHOUSE_OFFICER_MAPPING_INCOMPLETE (actual=%)', v_warehouse_perms;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM core.role_permissions rp
    JOIN core.roles r ON r.id = rp.role_id
    JOIN core.permissions p ON p.id = rp.permission_id
   WHERE r.role_code = 'INVENTORY_CONTROLLER'
     AND p.permission_code = 'inventory.approve'
  ) INTO v_controller_approve;
  IF NOT v_controller_approve THEN
    RAISE EXCEPTION 'PHASE14_CONTROLLER_APPROVE_MAPPING_MISSING';
  END IF;

  RAISE NOTICE 'PHASE14_INVENTORY_HOLDS_READY: % logistics tables + hold_events, % inventory permissions, % active SoD rules, quarantined bucket present',
    v_tables, v_perms, v_sod;
END $$;

COMMIT;
