# Current Implementation Status

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Overall result:** **NOT READY FOR IMPLEMENTATION** — discovery complete, governance blocker open

---

## 1. Status dashboard

| Layer | Status | Summary |
|---|---|---|
| Governance and standards | **BLOCKED** | Mandatory Standard V2.0 missing |
| Database schema | **NOT VERIFIED** | v2.1 candidate exists; no execution evidence |
| Schema migration | **NOT VERIFIED** | v2.0 → v2.1 patch exists; no execution evidence |
| Core transaction engine | **NOT VERIFIED** | 16 SQL functions exist; no execution evidence |
| Security / authorization | **NOT VERIFIED / INCOMPLETE** | SQL candidates exist; no approved policy, no runtime proof |
| Backend | **NOT READY** | NestJS scaffold; only health endpoint; authz not wired |
| API | **NOT READY** | 15 OpenAPI operations; zero business controllers |
| SIAMED | **BLOCKED** | No source discovery, samples, or connector |
| Institutional rules | **BLOCKED** | Drafts only; no legal references or approvals |
| Testing | **NOT RUN** | Plans and harness exist; no execution |
| Local environment | **PARTIAL** | Isolated PostgreSQL ready; Node/Docker/Git repo missing |
| Delivery / PWA | **NOT STARTED** | No frontend package |

No quality gate is passed.

---

## 2. What is ready

### 2.1 Ready as verified inputs

1. **Artifact inventory and lineage.** 207 extracted files reduced to 92 unique
   contents; duplicates and version conflicts identified.
2. **Canonical database baseline.** `SBDMA_Database_Schema_v2.1.sql` is a strict
   additive superset of v2.0: 70 vs 58 tables, 12 added, 0 removed.
3. **Migration candidate.** `SBDMA_Database_Migration_v2.0_to_v2.1.sql` exists
   and is consistent with the additive claim, but is unexecuted.
4. **Engine and authorization candidates.** SQL modules exist for inventory,
   holds, transport, laboratory, recall, approvals, scoped authorization, and
   SoD history.
5. **Test harness configuration.** Five ordered migrations and an acceptance SQL
   script exist; SHA-256 verification passed 6/6.
6. **Isolated local database.** PostgreSQL 17.2 is running on
   `127.0.0.1:55432`; `sbdma_test` exists and is empty. The production-like
   service on port 5432 was not touched.
7. **Design baseline.** API contract, OpenAPI subset, 90-code permission
   catalogue, ERD, workflow blueprint, regulatory blueprint, and rule catalogue
   are available as design inputs.

### 2.2 Ready for Phase 1 review

- Module boundaries can be reviewed against the API contract and schema.
- The database schema can be executed on the isolated cluster and inspected.
- The engine/authz functions can be executed and tested with synthetic fixtures.
- The permission catalogue can be reconciled with the API contract.
- The SIAMED discovery questionnaire can be sent to the source owner.

---

## 3. What needs correction

These are defects or conflicts in the supplied artifacts, not new features.

| ID | Issue | Evidence | Required correction |
|---|---|---|---|
| COR-01 | Lab approval does not require independent review | `approve_lab_result` checks approver ≠ analyst and approver ≠ reviewer, but not `analyst_id <> reviewed_by` | Add explicit independence check and test |
| COR-02 | Idempotency replay does not return the original result | `engine.idempotency_keys.result` is never written; replay raises `IDEMPOTENT_REPLAY` | Persist request hash + result envelope; return original result or conflict |
| COR-03 | Approval decisions use global-only permission | `engine.decide_approval` calls `require_permission(text)` and does not record SoD history | Use scoped authorization and record completed action |
| COR-04 | Destruction uses global-only permission | `engine.destroy_stock` calls `require_permission('recall.destroy.execute')` and does not record SoD history | Use scoped authorization and record completed action |
| COR-05 | No atomic multi-line permit reservation | Engine contract §8 | Add transactional permit-level function |
| COR-06 | No transit inventory account | Dispatch and receipt are separate facts | Add transit location/account and manifest reconciliation |
| COR-07 | Recall destruction constraint may block valid destruction | `CHECK (destroyed_quantity <= recovered_quantity)` | Obtain domain decision; adjust constraint/workflow |
| COR-08 | No inspection state mutation | Only `authorize_inspection_action` exists | Define and implement inspection lifecycle commands |
| COR-09 | Authz module not wired into backend | `app.module.ts` does not import `AuthorizationModule`; resolver backend lacks the module files | Merge authz package and import module |
| COR-10 | Backend has no trusted actor source | No authentication middleware/adapter | Implement identity adapter before exposing endpoints |
| COR-11 | Backend `.env.example` points to port 5432 | `DATABASE_URL=...localhost:5432/sbdma` | Point to `127.0.0.1:55432/sbdma_test` in local config |
| COR-12 | API coverage is incomplete | 15 OpenAPI operations vs a much larger contract | Reconcile contract/OpenAPI/controllers |
| COR-13 | Technical review is outdated | DOCX internal title says v2.0 | Re-review v2.1 or mark as historical |
| COR-14 | `test/acceptance-matrix.md` is a backlog | File begins "Backend implementation backlog" | Rename or replace with executable matrix |
| COR-15 | Engine test `SEC-002` conflicts with resolver package | Test expects global-only wrappers to fail closed; resolver replaces them | Update test expectations after resolver integration |
| COR-16 | No seed roles, permissions, or SoD rules | Tables are empty | Obtain approved matrix and seed in Phase 3 |
| COR-17 | No GRANT/RLS production policy | Test-only grant script | Design least-privilege runtime roles in Phase 2/3 |
| COR-18 | Audit is not immutable off-host | DB trigger only; DBA can alter | Add protected export and retention |
| COR-19 | `reporting` schema is empty | 0 tables | Build read models in later phase |
| COR-20 | Duplicate artifacts create version drift risk | 207 files / 92 contents | Use canonical copies; keep archives read-only |

---

## 4. What remains unimplemented

### 4.1 Identity and access

- External identity provider adapter and middleware.
- Issuer/audience/signature/expiry validation.
- Local account linking workflow.
- Trusted actor construction for `request.actor`.
- Approved role/permission matrix and seed data.
- Approved SoD rules and override workflow.
- Production GRANT/RLS policy.
- Identity/session audit events in a running system.

### 4.2 Business API

- All business controllers and DTOs.
- Request/response command envelope.
- Error-code filter compliant with the contract.
- Pagination, filtering, and sorting.
- Idempotency conflict/replay endpoint behavior.
- OpenAPI completion and client generation.

### 4.3 Workflow and domain modules

- Central workflow state machine and transitions.
- Inspection lifecycle (beyond authorization).
- Complaints lifecycle.
- Recall recovery/reconciliation and witnessed destruction.
- Laboratory result versioning and multi-test disposition.
- Document management and certificate verification.
- Regulatory decision execution.
- Notifications, background jobs, and reporting read models.

### 4.4 SIAMED

- Source discovery and written authorization.
- Sample export and field dictionary.
- Parser and encoding handling.
- Staging validation and deduplication.
- Mapping and reconciliation.
- Batch commit/rollback and audit.
- Read-only enforcement proof.

### 4.5 Operations and delivery

- Frontend/PWA.
- Production migration framework.
- Backup/restore/PITR drills.
- Observability, monitoring, and alerting.
- Load, concurrency, penetration, and failure-injection tests.
- Git repository and change history.
- CI/CD and supply-chain controls.

---

## 5. Layer detail

### 5.1 Database

**Exists:** 16 schemas, 70 tables, 6 functions, 4 triggers, 25 indexes.
**Verified:** table count and additive relationship only.
**Not verified:** SQL execution, constraint behavior, trigger behavior,
migration idempotency, performance, concurrency, grants.
**Local state:** `sbdma_test` is empty; no schema has been applied.

### 5.2 Core engine

**Exists:** 6 tables, 16 functions, 3 triggers.
**Verified:** source review only.
**Not verified:** any runtime behavior, including negative-stock prevention,
hold release, reservation, dispatch, receipt, lab disposition, destruction,
approval, idempotency, and audit triggers.

### 5.3 Authorization

**Exists:** 4 security tables, 1 authz table, 20 authz/resolver functions
combined, NestJS guard/service/runner components.
**Verified:** source review and package status statements.
**Not verified:** permission resolution, scope resolution, SoD blocking, denial
audit, grant hardening.
**Missing:** policy data and identity adapter.

### 5.4 Backend

**Exists:** 26 TypeScript files in the later snapshot, 12 modules, database
service, 5 scoped command services, health controller.
**Verified:** file inventory and module imports.
**Not verified:** build, startup, database connectivity, request handling.
**Missing:** business controllers, auth middleware, DTOs, tests.

### 5.5 API

**Exists:** contract, 15-operation OpenAPI subset, 90 permission codes.
**Verified:** counts and path list.
**Not verified:** schema validity against a validator, client generation,
runtime behavior.
**Missing:** implementation of the contract surface.

### 5.6 SIAMED

**Exists:** 5 staging/mapping tables and an empty NestJS module.
**Verified:** schema and seed row.
**Not verified:** whether `FILE_IMPORT` is the real integration mode.
**Missing:** everything source-specific.

### 5.7 Testing

**Exists:** test plans and an isolated harness.
**Verified:** SHA-256 integrity of the harness.
**Not verified:** any test result.
**Missing:** fixtures, execution logs, pass/fail evidence, backend test config.

---

## 6. Phase 0 conclusion

The supplied project is a **well-developed design and SQL candidate set**, not a
running system. The strongest assets are the additive v2.1 schema, the engine
and authorization SQL contracts, and the isolated test harness. The weakest
areas are identity, backend/API implementation, SIAMED, approved policy data,
and executed test evidence.

Implementation must not start until:

1. the mandatory Standard V2.0 is supplied and read;
2. this Phase 0 report is reviewed and approved;
3. the local schema/engine/authz execution plan is approved for Phase 2.

