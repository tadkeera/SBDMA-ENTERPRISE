# SBDMA Core Transaction Engine — Technical Test Plan v1.0

**Execution status:** NOT RUN. PostgreSQL/psql was not available in the authoring environment. This is a test plan, not a test report.

## Test setup
- PostgreSQL 15+ isolated staging instance.
- Apply the exact v2.1 schema, then `SBDMA_Core_Transaction_Engine_v1.0.sql`.
- Create synthetic users, roles, permissions, locations, lots, permits, holds, laboratory orders/results and recall cases. Do not use production personal or regulatory data.
- Set identity only from a trusted server session using `SET LOCAL app.user_id` and `SET LOCAL app.request_id`.
- Run tests in at least two concurrent database sessions where indicated.

## Critical test matrix

| ID | Scenario | Expected result |
|---|---|---|
| INV-001 | Receive 100 units | On hand 100; held/reserved 0; one ledger row |
| INV-002 | Hold 30 from 100 | On hand 100; held 30; available 70 |
| INV-003 | Release 10 from hold | Held 20; hold case partially released |
| INV-004 | Release remaining 20 | Held 0; hold case released |
| INV-005 | Reserve 60 while held 20 of 100 | Allowed; available becomes 20 |
| INV-006 | Reserve more than available | Rejected; account and ledger unchanged |
| INV-007 | Dispatch 25 of 60 reserved | Source on hand 75; reserved 35 |
| INV-008 | Destruction greater than on hand | Rejected; no partial writes |
| INV-009 | Concurrent reserve requests each 60 from 100 | At most 100 reserved; loser receives insufficient-stock error |
| INV-010 | Two requests use same idempotency key concurrently | Exactly one ledger posting; other request rejected/replayed safely |
| INV-011 | Reuse idempotency key for another movement | Rejected; no second posting |
| TRN-001 | Reserve exceeds permit requested quantity | Rejected; no stock reservation |
| TRN-002 | Unreserve dispatched quantity | Rejected |
| TRN-003 | Dispatch exceeds reserved quantity | Rejected |
| TRN-004 | Receive more than dispatched quantity | Rejected |
| TRN-005 | Receive at wrong destination | Rejected |
| TRN-006 | Receipt ID does not belong to permit | Rejected |
| LAB-001 | Approve result without analyst or reviewer | Rejected |
| LAB-002 | Analyst attempts to approve own result | Rejected |
| LAB-003 | PASS result on matching lot | Partial/full hold release permitted within held balance |
| LAB-004 | FAIL or INCONCLUSIVE result attempts release | Rejected |
| LAB-005 | Edit/delete approved result | Rejected by immutability trigger |
| REC-001 | Destruction without approved decision | Rejected |
| REC-002 | Destruction without evidence document | Rejected |
| REC-003 | Destruction quantity exceeds available stock | Rejected; recall action not inserted |
| APR-001 | User lacks required permission | Rejected |
| APR-002 | User inactive or role revoked | Rejected |
| APR-003 | Decision made by user other than assigned approver | Rejected |
| AUD-001 | Update/delete ledger, approval decision or recall action | Rejected |
| SEC-001 | API role attempts direct DML on inventory tables | Must be denied by deployment GRANT policy |
| SEC-002 | Facility-only role calls current v1.0 wrappers | Denied; wrappers currently fail closed to global roles only |

## Rollback / fault-injection tests
1. Force a failure after inventory account update but before ledger insertion; verify account update rolls back.
2. Force a failure after stock posting but before permit-line update; verify both roll back.
3. Force a failure after stock-out but before recall action insertion; verify stock-out rolls back.
4. Kill a client connection before COMMIT; verify no partial transaction remains.

## Release criteria
- All critical tests pass on a clean staging database.
- No duplicate postings under concurrency or retry.
- No negative balances or held/reserved over-allocation.
- Direct DML denied to application roles.
- Facility scope, maker-checker, external audit export and backup restoration validated.
- Written sign-off from database engineering, information security, process owners, laboratory, logistics, inspection and legal/regulatory authority.
