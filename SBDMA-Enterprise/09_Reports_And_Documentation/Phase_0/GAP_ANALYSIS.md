# Gap Analysis

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Scope:** Gaps between the supplied design/code and a demonstrably working,
compliant SBDMA-Enterprise system.

Severity: **Critical** = blocks authorization or safe operation; **High** = blocks
a phase gate; **Medium** = required before production; **Low** = quality or
maintainability.

---

## 1. Summary

| Domain | Gaps | Critical | High | Medium | Low |
|---|---:|---:|---:|---:|---:|
| Governance and standards | 4 | 2 | 1 | 1 | 0 |
| Database | 10 | 5 | 3 | 2 | 0 |
| Core engine | 9 | 3 | 5 | 1 | 0 |
| Identity and authorization | 7 | 4 | 3 | 0 | 0 |
| Backend and API | 8 | 1 | 5 | 2 | 0 |
| SIAMED | 6 | 3 | 2 | 1 | 0 |
| Workflow and institutional | 5 | 3 | 1 | 1 | 0 |
| Testing and quality | 7 | 4 | 3 | 0 | 0 |
| Delivery and operations | 6 | 0 | 3 | 3 | 0 |
| **Total** | **62** | **25** | **26** | **11** | **0** |

**Post-approval update (2026-12-10):** GAP-001 is closed because the standard was
supplied, hash-verified, and read in full. Open gaps: **61** — 24 critical,
26 high, 11 medium. GAP-004 remains open until the Phase 1 applicability matrix is
approved. See `PHASE_0_APPROVAL_RECORD.md`.

The total is deliberately conservative. A gap is not closed by writing a design
document; it requires verified implementation evidence.

---

## 2. Governance and standards

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-001 | Mandatory Standard V2.0 unavailable | File absent from all sources | Compliance cannot be verified | Critical | **Closed 2026-12-10:** exact file supplied, hash-verified, and read in full. See `STANDARD_V2.0_RECEIPT.md`. | 0 blocker |
| GAP-002 | No Git repository or change history | `D:\SBDMA` is not a repo | No traceability or rollback | High | Initialise repo, baseline commit, branch policy | 1 |
| GAP-003 | No approved institutional documents | `07_Institutional_Documents` empty | Rules cannot be legally grounded | Critical | Obtain laws, delegation, SOPs, retention policy | 1 |
| GAP-004 | No documented applicability decisions for the 41 standards | Standard missing | Cannot state compliance or non-applicability | Medium | Create a 41-row applicability matrix after receiving the standard | 1 |

---

## 3. Database

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-005 | v2.1 schema has no execution evidence | No execution log | Unknown syntax/order/constraint failures | Critical | Apply to clean local DB with `ON_ERROR_STOP=1`; capture log | 2 |
| GAP-006 | v2.0 → v2.1 migration has no execution evidence | Patch untested | Migration may fail or corrupt data | Critical | Test on clean v2.0; compare object counts | 2 |
| GAP-007 | No rollback script or migration framework | Only a test shell script | Cannot recover from a failed deployment | Critical | Adopt versioned migration tool and tested rollback | 2 |
| GAP-008 | No approved GRANT/RLS policy | Test-only grant script | Direct DML or over-permission possible | Critical | Design roles, RLS, and least-privilege grants | 2/3 |
| GAP-009 | No role/permission/SoD seed data | Tables empty | Authorization cannot function | Critical | Obtain matrix; seed via reviewed migration | 3 |
| GAP-010 | Audit not immutable off-host | Trigger only; DBA can alter | Regulatory evidence can be tampered with | High | Protected export, retention, integrity monitoring | 3/9 |
| GAP-011 | No backup/restore/PITR evidence | No drills | Recovery unproven | High | Run restore and PITR tests in isolation | 2/9 |
| GAP-012 | `reporting` schema has no tables | 0 tables | No read models | Medium | Build reporting models | 8 |
| GAP-013 | Polymorphic references lack FK enforcement | Schema comments | Orphan/invalid links possible | Medium | Service-level validation plus integrity tests | 4/5 |
| GAP-014 | Recall quantity constraint may be wrong | `destroyed_quantity <= recovered_quantity` | Valid destruction may be blocked | High | Obtain domain decision; adjust constraint/workflow | 4 |

---

## 4. Core transaction engine

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-015 | No runtime execution of engine functions | No test run | All behavior unproven | Critical | Execute 31 critical + 4 rollback tests | 4 |
| GAP-016 | Idempotency result replay missing | `result` column unused | Retries cannot return original result | High | Persist request hash + result; test same/different payload | 4 |
| GAP-017 | No atomic multi-line permit reservation | Engine contract §8 | Partial reservations possible | Critical | Add permit-level transactional function | 4 |
| GAP-018 | No transit inventory account | Dispatch/receipt separate | In-transit stock untracked | High | Add transit account and manifest reconciliation | 4 |
| GAP-019 | Approval decision does not record SoD action | `decide_approval` source | SoD history incomplete | High | Use scoped authz; record completed action | 4 |
| GAP-020 | Destruction does not record SoD action | `destroy_stock` source | SoD history incomplete | High | Use scoped authz; record completed action | 4 |
| GAP-021 | Lab review independence not enforced | No `analyst_id <> reviewed_by` check | Self-review possible | High | Add check and test | 4 |
| GAP-022 | No inspection state-mutation lifecycle | Only authorization primitive | Inspection workflow cannot progress | Critical | Define and implement lifecycle commands | 4/5 |
| GAP-023 | Lab result versioning/superseding incomplete | Contract notes | Corrections are not fully modeled | Medium | Add version/supersession workflow | 4 |

---

## 5. Identity and authorization

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-024 | No identity provider adapter | Empty identity module | No trustworthy authentication | Critical | Build provider-neutral adapter and one approved connector | 3 |
| GAP-025 | No trusted actor middleware | Guard trusts `request.actor` | Actor spoofing if exposed | Critical | Create actor only after token validation | 3 |
| GAP-026 | Authz module not wired into backend | `app.module.ts` omits it | Guard has no execution evidence | Critical | Merge package and import module | 3 |
| GAP-027 | No approved role/permission matrix | No source | Cannot grant least privilege | Critical | Obtain and approve matrix | 1/3 |
| GAP-028 | No approved SoD rules | `security.sod_rules` empty | SoD engine has no policy | High | Obtain rules with legal references | 1/3 |
| GAP-029 | Not all sensitive commands use scoped authz | Old global wrappers remain | Facility-scope bypass | High | Complete scoped wrappers for every command | 3/4 |
| GAP-030 | No production identity/session audit | Table exists; no runtime | Login/link/unlink not evidenced | High | Emit and test security events | 3 |

---

## 6. Backend and API

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-031 | No business controllers | Only health controller | API does not exist | Critical | Implement controllers incrementally | 3–5 |
| GAP-032 | API contract not fully reflected in OpenAPI | 15 operations vs broad contract | Client generation incomplete | High | Reconcile and complete OpenAPI | 1 |
| GAP-033 | No DTO/validation/response envelope | No controllers/DTOs | Inconsistent API behavior | High | Define DTOs, envelope, error filter | 3 |
| GAP-034 | No idempotency middleware | Engine only | API retries unsafe | High | Implement command envelope and conflict handling | 4 |
| GAP-035 | No executable backend tests | No Jest config/fixtures | Backend quality unproven | High | Add Jest, e2e config, fixtures | 3/9 |
| GAP-036 | Backend cannot build locally | Node/npm missing | No compile evidence | Medium | Install Node 22 LTS; build | 1 |
| GAP-037 | `.env.example` points to port 5432 | File content | Risk of wrong database | Medium | Use 55432/sbdma_test locally | 2 |
| GAP-038 | No frontend/PWA | No package | No user interface | High | Build after API stabilization | 7 |

---

## 7. SIAMED

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-039 | No source discovery | No samples/schema/credentials | Cannot design import | Critical | Complete questionnaire; obtain authorized sample | 6 |
| GAP-040 | No parser or encoding handling | No code | Import impossible | Critical | Profile format/encoding; build parser | 6 |
| GAP-041 | No field mapping or reference matching | No mapping code | Data cannot be reconciled | High | Build mapping and review workflow | 6 |
| GAP-042 | No batch validation/deduplication | Staging tables only | Bad data may enter core | High | Implement validation, quarantine, dedup | 6 |
| GAP-043 | No read-only enforcement proof | No connector | Accidental writes possible | Critical | Enforce and test read-only access | 6 |
| GAP-044 | `FILE_IMPORT` mode unconfirmed | Seed row only | Wrong integration architecture | Medium | Confirm with SIAMED owner | 6 |

---

## 8. Workflow and institutional

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-045 | No workflow runtime | Tables only | State transitions not enforced | Critical | Implement state machine and task service | 4/5 |
| GAP-046 | No approved legal references | Drafts mark them missing | Rules cannot be activated | Critical | Obtain and approve legal texts | 1/5 |
| GAP-047 | No delegation/approval authority matrix | Not supplied | Approvals may be invalid | Critical | Obtain signed matrix | 1 |
| GAP-048 | No notifications/background jobs | No implementation | Operational delays and missed SLAs | Medium | Add job runner and notification service | 8 |
| GAP-049 | No document management implementation | Tables only | Evidence/certificates not operational | High | Implement document lifecycle and verification | 5 |

---

## 9. Testing and quality

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-050 | No engine test execution | Plan says NOT RUN | Core behavior unproven | Critical | Execute full matrix with fixtures | 4 |
| GAP-051 | No authorization test execution | Acceptance script unrun | Scope/SoD unproven | Critical | Seed fixtures; execute 14 tests | 3 |
| GAP-052 | No concurrency/failure-injection results | Rollback tests unrun | Data corruption risk | Critical | Run concurrent sessions and fault injection | 4/9 |
| GAP-053 | No security tests | No results | Exposure risk | Critical | Authz, RLS, direct-DML, token tests | 9 |
| GAP-054 | No performance/load tests | No results | Unknown scalability | High | Define workload and run load tests | 9 |
| GAP-055 | No penetration test | No results | Unknown vulnerabilities | High | Independent penetration test | 9 |
| GAP-056 | No backup/restore test evidence | No results | Recovery unproven | High | Run documented drills | 2/9 |

---

## 10. Delivery and operations

| ID | Gap | Evidence | Impact | Severity | Required action | Phase |
|---|---|---|---|---|---|---|
| GAP-057 | No CI/CD pipeline | No config | Manual, error-prone delivery | High | Add pipeline with gates | 10 |
| GAP-058 | No observability/monitoring | No implementation | Failures invisible | High | Add logs, metrics, traces, alerts | 9 |
| GAP-059 | No production deployment plan | No document | Unsafe rollout | High | Write and rehearse deployment/rollback | 10 |
| GAP-060 | No supply-chain controls | No lockfile/SBOM/image pinning | Dependency risk | Medium | Add lockfile, SBOM, scans, pinned images | 9 |
| GAP-061 | No data-retention/privacy implementation | No policy or code | Legal/privacy exposure | Medium | Implement approved retention and deletion rules | 9/10 |
| GAP-062 | No operational runbooks | None | Incident response weak | Medium | Write runbooks and escalation paths | 10 |

---

## 11. Critical path to the next gate

The shortest safe path is:

1. **Supply Standard V2.0** (GAP-001) and approve Phase 0.
2. **Phase 1:** approve role matrix, SoD policy, legal references, and module
   boundaries (GAP-003, GAP-027, GAP-028, GAP-046, GAP-047).
3. **Phase 2:** execute schema and migration on the isolated cluster; design
   grants/RLS; test backup/restore (GAP-005–GAP-011).
4. **Phase 3:** implement identity adapter and wire authorization; seed policy;
   execute authorization tests (GAP-024–GAP-030, GAP-051).
5. **Phase 4:** fix engine gaps, then execute the full engine test matrix
   (GAP-015–GAP-023, GAP-050, GAP-052).

SIAMED (GAP-039–GAP-044) runs in parallel only after the source owner provides
discovery evidence.

---

## 12. What is *not* a gap

The following are present and should not be recreated:

- The v2.1 schema lineage and additive migration intent.
- The engine command design and SQL candidate.
- The scoped authorization and SoD schema design.
- The API contract, permission catalogue, and ERD.
- The isolated test harness and its verified hashes.
- The local PostgreSQL environment.

The task is to **verify, correct, wire, and complete** these artifacts—not to
replace them.

