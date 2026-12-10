# Backend implementation backlog

| Priority | Work package | Definition of done |
|---|---|---|
| P0 | Runtime/configuration | startup validation, secrets outside repo, structured logs, request IDs |
| P0 | OIDC authentication | issuer/audience/signature/expiry validation, identity mapping |
| P0 | Authorization | permissions from DB, facility-aware checks, deny-by-default |
| P0 | Workflow | explicit state machine, stage permissions, segregation of duties |
| P1 | Idempotency | same key + same hash returns stored result; same key + different hash conflicts |
| P1 | Inventory/Hold | locked ledger posting; no direct balance writes; invariant tests |
| P1 | Transport | atomic manifest dispatch, partial receipt and discrepancy reconciliation |
| P1 | Laboratory | sample/lot/hold linkage and approved disposition |
| P2 | Inspection/Complaints/Recall | case lifecycles, evidence, decisions and audit trail |
| P2 | Reporting | read models, role/facility filtering, export controls |
| P2 | SIAMED import | source profiling, staging, mapping, reconciliation, read-only |
| P3 | PWA client | generated client from pinned OpenAPI contract |
| P3 | Hardening | load, concurrency, penetration, backup/restore tests |
