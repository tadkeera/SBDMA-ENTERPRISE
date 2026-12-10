# SBDMA Core Business Logic & Transaction Engine v1.0
## Implementation contract — PostgreSQL 15+ / On-premises

**Status:** foundational implementation candidate; not production-approved and not yet executed against PostgreSQL.  
**Depends on:** `SBDMA_Database_Schema_v2.1.sql`.  
**Purpose:** provide one authoritative transaction layer for every department UI, API, integration and background job.

## 1. Non-negotiable architecture rules

1. User interfaces never write directly to operational tables. They call authenticated application-service endpoints that invoke approved database functions.
2. Every command runs in one database transaction. A failed validation, permission check, stock check or write rolls back the entire command.
3. Every command carries a unique idempotency key (minimum 8 characters in this candidate). A retry must never post a second stock movement.
4. Inventory rows are locked with `SELECT ... FOR UPDATE`; stock accounts and ledger entries are updated in the same transaction.
5. `quantity_on_hand`, `quantity_held` and `quantity_reserved` are independent state dimensions. The invariant is:
   `0 <= held + reserved <= on_hand`.
6. Units are not silently converted. All quantities in one account are in the unit of its lot/presentation. Conversions require a separately approved conversion table and explicit conversion logic.
7. Approved decisions and laboratory results are not overwritten. Corrections use a superseding decision/result with a reason and reference to the original.
8. Server-side identity is authoritative. The trusted API sets `SET LOCAL app.user_id` and `SET LOCAL app.request_id`; browser-supplied identity values are never trusted.
9. No regulatory outcome is inferred from a lab result alone unless the authorized workflow and required approvals are satisfied.
10. Administrative database access is not an application permission. Production must restrict direct DML and protect audit exports outside the database.

## 2. Inventory semantics

| Operation | On hand | Held | Reserved | Meaning |
|---|---:|---:|---:|---|
| Receipt | +Q | 0 | 0 | Physical stock enters a location |
| Hold | 0 | +Q | 0 | Stock remains physically present but is unavailable |
| Partial/full release of hold | 0 | -Q | 0 | Removes hold restriction; does not create stock |
| Reserve | 0 | 0 | +Q | Allocates available stock to an approved permit |
| Unreserve | 0 | 0 | -Q | Releases unused reservation |
| Dispatch | -Q | 0 | -Q | Leaves source location and consumes reservation |
| Receipt at destination | +Q | 0 | 0 | Physically received at destination |
| Destruction | -Q | 0 | 0 | Approved physical disposal |
| Adjustment | not exposed in v1.0 | not exposed | not exposed | Requires a separately controlled count/reconciliation workflow |

**Available to allocate** = `on_hand - held - reserved`.  
A transfer dispatch and destination receipt are separate facts: the source is reduced at dispatch; destination stock is added only after confirmed receipt. Transit stock must be represented in a future in-transit account/location design before production use. This candidate does not silently treat dispatched goods as received.

## 3. Engine modules and command contracts

### 3.1 Inventory and negative-stock prevention
- `engine.receive_stock`: receive verified quantities into a named location.
- `engine.post_inventory`: internal primitive; never grant directly to application roles.
- All stock-changing operations lock the unique `(lot_id, location_id)` account and validate all three balances before updating.
- The ledger stores explicit `on_hand_delta`, `held_delta`, and `reserved_delta`. These are authoritative; legacy `quantity_delta` remains for compatibility.
- Unique ledger idempotency key prevents a repeated posting. A replay is rejected with `IDEMPOTENT_REPLAY`; the API should retrieve the original transaction by key and return its original response rather than resubmit.

### 3.2 Hold and partial/full release
- `engine.place_hold` creates a hold case and increases held quantity atomically.
- `engine.release_hold` locks the hold case, verifies remaining held quantity, decreases held quantity and updates hold status to `PARTIALLY_RELEASED` or `RELEASED`.
- Multiple hold cases may exist for one lot/location; held balance is the aggregate. The release function cannot release more than the remaining quantity of its own hold case.
- A hold must have a reason and source reference. The UI must display the authority, reason, quantity, status, and complete release history.

### 3.3 Transport reservation
- `engine.reserve_stock` reserves against a permit line and verifies requested quantity is not exceeded.
- The reservation is only permitted to the actor with `transport.approve`.
- `engine.unreserve_stock` can release only the undispatched portion.
- Approval of a permit and reservation should be one service transaction: lock permit, validate every line, reserve all lines, then transition permit status. The supplied SQL exposes line-level reservation; the orchestration wrapper for multi-line approval is a required next hardening item.

### 3.4 Dispatch, delivery and receipt
- `engine.dispatch_permit_line` reduces source on-hand and reservation in one transaction.
- `engine.receive_permit_line` adds only the physically confirmed quantity at the authorized destination; partial receipt is supported.
- Receipt quantity cannot exceed dispatched quantity.
- Discrepancies, damage, shortage, excess and rejected quantities must be recorded as separate receipt-line observations. They must never be silently adjusted into inventory.
- `engine.transfer_manifests` and lines provide a shipment/manifest grouping; final manifest orchestration, carrier identity, seals, vehicle, temperature evidence and exception handling remain to be implemented.

### 3.5 Laboratory decision and stock disposition
- `engine.approve_lab_result` requires analysis and independent review; analyst/reviewer cannot approve their own result.
- Approved result is locked by the existing v2.1 protection trigger.
- `engine.apply_lab_disposition` releases the matching lot hold only for `PASS`. `FAIL` and `INCONCLUSIVE` do not release stock.
- A PASS result is not a general market authorization. It only satisfies the laboratory condition; all other regulatory restrictions, permit controls and authorized release decisions remain applicable.
- A superseding-result process, retesting protocol, specification versioning and multi-test aggregation policy are mandatory before live use.

### 3.6 Recall, recovery and destruction
- Recall action is linked to an approved recall case and a specific lot/location.
- `engine.destroy_stock` requires a separately recorded approval and evidence document, then posts the stock-out and records the destruction action in one transaction.
- Recovery, returns, quarantine of recovered quantities, destruction certificates, witness identities, chain of custody, and reconciliation of target/recovered/destroyed/remaining quantities require the next module extension.
- No recall or destruction action may delete historical stock movements.

### 3.7 Approvals, permissions and decision trail
- `engine.require_permission` checks active user, active role assignment and permission mapping.
- `engine.decide_approval` locks a pending approval, checks assignment, requires a reason and appends an immutable decision record.
- Permission codes are seeded/configured by the authority; examples used by this candidate:
  `inventory.receive`, `inventory.hold`, `inventory.release_hold`,
  `transport.approve`, `transport.cancel_reservation`, `transport.dispatch`,
  `transport.receive`, `laboratory.result.approve`,
  `recall.destroy.execute`.
- Facility-scoped permission evaluation is not yet enabled in the exposed wrappers. Until the facility-context resolver and scope tests are implemented, only global role assignments should be used for these commands.
- Maker-checker separation, delegation, acting-on-behalf-of, conflict-of-interest checks, approval thresholds and official delegation instruments must be configured by the authority.

## 4. API command envelope (recommended)

Every command should accept a consistent envelope:
```json
{
  "command_id": "client-generated-uuid",
  "idempotency_key": "stable-unique-operation-key",
  "actor_context": "derived by trusted server, never accepted from client",
  "request_id": "server-generated-correlation-id",
  "payload": {},
  "evidence_document_ids": []
}
```
The API validates authentication, maps the actor to the database session, sets transaction-local context, calls one engine command, commits, and returns:
```json
{
  "success": true,
  "transaction_id": "uuid",
  "entity_id": "uuid",
  "status": "COMMITTED",
  "request_id": "uuid"
}
```
On retry, the API returns the original committed result by idempotency key. It must not execute the command again.

## 5. UI integration boundary

- Each department receives task-specific screens, but all screens use the same command services.
- UI may read balances and display calculated availability, but the database rechecks availability under lock at commit time.
- Buttons such as **اعتماد، تحريز، إفراج جزئي، إفراج كلي، حجز، صرف للنقل، استلام، إتلاف** invoke named commands; they do not update status columns directly.
- A failed command returns a stable error code; UI translates it to Arabic and preserves the user's unsent form data.
- All actions show actor, timestamp, reason, reference, before/after state and linked documents.

## 6. Required permissions matrix (to be approved)

| Command | Permission code | Suggested separation |
|---|---|---|
| Receive stock | `inventory.receive` | Warehouse receiver |
| Place hold | `inventory.hold` | Inspector / authorized controller |
| Release hold | `inventory.release_hold` | Authorized release officer; not same actor as hold where required |
| Reserve permit stock | `transport.approve` | Permit approver |
| Cancel unused reservation | `transport.cancel_reservation` | Permit controller |
| Dispatch | `transport.dispatch` | Dispatch officer |
| Confirm receipt | `transport.receive` | Destination receiver |
| Approve lab result | `laboratory.result.approve` | Independent authorized reviewer |
| Execute destruction | `recall.destroy.execute` | Authorized destruction team after approval |
| Decide workflow approval | stage-specific permission | Assigned independent approver |

This matrix is a technical proposal, not a statement of Yemeni legal authority. The authority must provide the current organizational delegation, legal references, signatory levels and retention rules.

## 7. Acceptance tests before integration

1. Two concurrent receipts to the same lot/location produce the exact sum and no lost update.
2. Two concurrent reservations cannot reserve more than available stock.
3. Attempting any operation that makes on-hand, held or reserved negative fails and leaves both account and ledger unchanged.
4. `held + reserved > on_hand` is rejected.
5. Replaying the same idempotency key cannot post twice.
6. Reusing an idempotency key with a different payload is rejected as a conflict.
7. Partial hold release updates only the specified hold; full release closes it; over-release fails.
8. Permit reservation cannot exceed requested quantity; unreserve cannot exceed undispatched reservation.
9. Dispatch cannot exceed reserved quantity; source on-hand decreases atomically.
10. Partial receipt cannot exceed cumulative dispatch; destination receives only confirmed quantity.
11. Receipt at a location other than the permit destination fails.
12. Lab result cannot be approved without analyst and independent reviewer; analyst/reviewer self-approval fails.
13. PASS may release only the matching lot's hold; FAIL and INCONCLUSIVE cannot release it.
14. Approved lab result cannot be edited or deleted.
15. Destruction without approval or evidence fails; failure rolls back stock and recall-action writes.
16. A user without the relevant permission cannot execute the command.
17. An inactive user or revoked role cannot execute the command.
18. Every committed command has an actor, request correlation ID, reason and auditable transaction.
19. Failure injection after account update but before ledger insert rolls back both.
20. Database application role cannot directly INSERT/UPDATE/DELETE inventory accounts or ledger in production.

## 8. Outstanding production gates

- Execute and review the complete v2.1 schema and this module on PostgreSQL 15+; no execution claim is made by this document.
- Resolve idempotent replay response storage so API can return the original result; the SQL candidate safely rejects replay but does not yet persist a uniform command-result envelope.
- Add a single atomic multi-line permit approval/reservation function.
- Add transit location/account and full manifest/receipt discrepancy workflow.
- Add facility-aware permission checks and row-level security / GRANT policy.
- Add full recall recovery/reconciliation and witnessed destruction workflow.
- Add superseding lab result and multi-test disposition rules.
- Add immutable external audit export, backup/restore drills and monitoring.
- Confirm legal references, retention, approval authority, and operational SOPs with the competent SBDMA departments.
- Run automated concurrency, rollback, privilege and business-rule tests on a clean staging database.

## 9. Deployment sequence

1. Restore a recent backup into isolated staging.
2. Apply v2.1 schema and verify schema version.
3. Apply this engine module.
4. Seed permission codes and roles only after the signed authority matrix is received.
5. Run acceptance tests, including concurrent sessions and failure injection.
6. Review execution plans, locks, deadlock behavior and performance under realistic volumes.
7. Verify restricted database grants and external audit export.
8. Obtain business-owner, laboratory, logistics, inspection, IT-security and legal sign-off.
9. Only then connect the PWA/API to the engine in a controlled pilot.
