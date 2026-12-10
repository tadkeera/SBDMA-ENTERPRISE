# 03 — Core Transaction Engine

## Contents

| File | Purpose |
|---|---|
| `SBDMA_Core_Transaction_Engine_v1.0.sql` | Additive SQL module: inventory, holds, transport, laboratory, recall, approvals |
| `SBDMA_Core_Transaction_Engine_v1.0.md` | Implementation contract, semantics, and known production gates |

## What exists

- 6 engine tables.
- 16 SQL functions, including:
  - `engine.post_inventory`
  - `engine.receive_stock`
  - `engine.place_hold`
  - `engine.release_hold`
  - `engine.reserve_stock`
  - `engine.unreserve_stock`
  - `engine.decide_approval`
  - `engine.approve_lab_result`
  - `engine.apply_lab_disposition`
  - `engine.dispatch_permit_line`
  - `engine.receive_permit_line`
  - `engine.open_transfer_manifest`
  - `engine.destroy_stock`
- Append-only triggers for ledger/decision/recall records.
- Atomic inventory posting with `SELECT ... FOR UPDATE` and negative-stock
  prevention.

## Execution status

**NOT EXECUTED.** The module has not been applied to any PostgreSQL database.
No function has been runtime-tested. The test plan is in
`06_Testing_Validation/Plans/`.

## Known gaps (from the engine contract and source review)

1. `engine.idempotency_keys.result` is never populated. Replays are rejected with
   `IDEMPOTENT_REPLAY`; the original result is not returned.
2. No atomic multi-line permit approval/reservation function.
3. `engine.decide_approval` uses a global permission check and does not record
   SoD action history.
4. `engine.destroy_stock` uses a global permission check and does not record SoD
   action history.
5. Lab approval verifies that the approver is not the analyst or reviewer, but
   does not require `analyst_id <> reviewed_by`. A result can therefore be
   reviewed by its own analyst and approved by a third person.
6. No inspection state-mutation function; only
   `engine.authorize_inspection_action` exists.
7. No transit inventory account. Dispatch and destination receipt are separate
   facts, so in-transit stock is not represented as an account.
8. Recall destruction requires `destroyed_quantity <= recovered_quantity`; this
   may block destruction of quarantined stock that was never "recovered".
9. No API result envelope, command hash persistence, or replay service.
10. No final GRANT/RLS policy for the engine functions.

## Apply order

```
01 SBDMA_Database_Schema_v2.1.sql
02 SBDMA_Core_Transaction_Engine_v1.0.sql
03 SBDMA_Security_Database_Extension_v1.0.sql
04 SBDMA_Authorization_Engine_v1.0.sql
05 SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql
```

The resolver module replaces several engine functions with facility/location
scoped versions. Apply it last.
