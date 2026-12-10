# Initial Risk Register

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Scoring:** Likelihood (1–5) × Impact (1–5)
**Severity:** Critical 20–25 · High 12–19 · Medium 6–11 · Low 1–5

---

## 1. Risk matrix

| Score | Severity | Count |
|---:|---|---:|
| 20–25 | Critical | 13 |
| 12–19 | High | 12 |
| 6–11 | Medium | 4 |
| 1–5 | Low | 0 |
| **Total** | | **29** |

**Post-approval update (2026-12-10):** R-001 is closed because the standard was
supplied, hash-verified, and read in full. Open risks: **28** — 12 critical,
12 high, 4 medium. See `PHASE_0_APPROVAL_RECORD.md`.

---

## 2. Register

### 2.1 Governance and compliance

| ID | Risk | L | I | Score | Severity | Evidence | Mitigation | Owner |
|---|---|---:|---:|---:|---|---|---|---|
| R-001 | Mandatory Standard V2.0 is missing, so compliance cannot be verified | 5 | 5 | 25 | Critical | File absent from all archives | **Closed 2026-12-10:** file supplied, hash-verified, and read in full. See `STANDARD_V2.0_RECEIPT.md`. | Project owner |
| R-002 | Work proceeds against draft rules without legal authority | 5 | 5 | 25 | Critical | Rule catalogue has blank legal references and approval authorities | Obtain official texts and delegation matrix before regulatory implementation | Regulatory affairs |
| R-003 | No Git history or formal change control | 3 | 3 | 9 | Medium | `D:\SBDMA` is not a Git repository | Initialise repo, baseline commit, branch/change policy | Engineering lead |
| R-004 | Duplicate artifacts cause work on the wrong version | 4 | 3 | 12 | High | 207 files, 92 unique contents, 47 duplicate groups | Use canonical copies; archive originals read-only; record precedence | Engineering lead |
| R-005 | Outdated v2.0 review is mistaken for a v2.1 approval | 3 | 3 | 9 | Medium | DOCX internal title says v2.0 | Label historical; perform v2.1 review | Database lead |

### 2.2 Database and data integrity

| ID | Risk | L | I | Score | Severity | Evidence | Mitigation | Owner |
|---|---|---:|---:|---:|---|---|---|---|
| R-006 | Schema, migration, and engine are executed for the first time in an uncontrolled way | 5 | 5 | 25 | Critical | No SQL has ever run in this environment | Execute on isolated cluster with `ON_ERROR_STOP=1`; capture logs; test rollback | Database lead |
| R-007 | Migration patch fails or corrupts a non-exact v2.0 state | 3 | 4 | 12 | High | Patch assumes exact v2.0 schema; no execution evidence | Test on clean v2.0; verify object counts; add precondition checks | Database lead |
| R-008 | Duplicate stock postings or negative balances under concurrency | 4 | 5 | 20 | Critical | Engine idempotency replay and concurrency tests not run | Run INV-009/010/011 and rollback tests; fix idempotency result storage | Engine lead |
| R-009 | Idempotency contract is overstated | 4 | 4 | 16 | High | `idempotency_keys.result` never populated; replay raises exception | Persist request hash + result; test same/different payload | Backend lead |
| R-010 | In-transit stock is unaccounted for | 4 | 4 | 16 | High | No transit account; dispatch and receipt are separate facts | Add transit account and manifest reconciliation | Logistics lead |
| R-011 | Recall destruction is blocked or mis-posted | 3 | 4 | 12 | High | `destroyed_quantity <= recovered_quantity` constraint | Obtain domain decision; model quarantine/recovery separately | Recall owner |
| R-012 | Audit evidence is not immutable off-host | 4 | 5 | 20 | Critical | Trigger-only protection; DBA can alter; no export | Add protected external audit export, retention, monitoring | Security lead |
| R-013 | Backup/restore/PITR is unproven | 4 | 5 | 20 | Critical | No backup or restore test | Run restore and PITR drills in an isolated environment | Database/ops |
| R-014 | Production migration framework is absent | 4 | 5 | 20 | Critical | Only test shell scripts exist | Adopt versioned migration tool and rollback policy before production | Engineering lead |

### 2.3 Security and authorization

| ID | Risk | L | I | Score | Severity | Evidence | Mitigation | Owner |
|---|---|---:|---:|---:|---|---|---|---|
| R-015 | Forged actor identity / missing authentication | 4 | 5 | 20 | Critical | No identity middleware; guard trusts `request.actor` | Implement identity adapter before exposing endpoints | Security lead |
| R-016 | No approved roles, permissions, or SoD rules | 5 | 5 | 25 | Critical | Authz tables empty; no matrix supplied | Obtain approved matrix; seed and test in Phase 3 | SBDMA management |
| R-017 | No production GRANT/RLS policy | 5 | 5 | 25 | Critical | Only a narrow test grant script | Design least-privilege roles, RLS, and direct-DML denial | Database/security |
| R-018 | Facility-scoped users are over-permitted or denied incorrectly | 4 | 4 | 16 | High | Old global-only wrappers coexist with scoped replacements | Complete scoped wrappers for all sensitive commands; test scope matrix | Authz lead |
| R-019 | Lab result can be reviewed by its own analyst | 4 | 4 | 16 | High | `approve_lab_result` does not check `analyst_id <> reviewed_by` | Add independence constraint and test LAB-002 variant | Laboratory lead |
| R-020 | Approval and destruction bypass SoD history | 4 | 4 | 16 | High | `decide_approval` and `destroy_stock` do not record completed actions | Route through scoped authorization and record action | Authz lead |

### 2.4 Integration and external systems

| ID | Risk | L | I | Score | Severity | Evidence | Mitigation | Owner |
|---|---|---:|---:|---:|---|---|---|---|
| R-021 | SIAMED format/access is invented incorrectly | 5 | 4 | 20 | Critical | No samples, schema, or credentials; seed says `FILE_IMPORT` | Complete discovery questionnaire; obtain authorized sample | SIAMED owner |
| R-022 | SIAMED import writes to the source or corrupts data | 3 | 5 | 15 | High | No connector or read-only enforcement exists | Enforce read-only at DB/API level; test idempotent batches | Integration lead |
| R-023 | Identity provider assumptions are wrong | 4 | 4 | 16 | High | Placeholder `identity.example.invalid` URLs | Keep adapter provider-neutral; obtain discovery metadata | Security lead |

### 2.5 Delivery and operations

| ID | Risk | L | I | Score | Severity | Evidence | Mitigation | Owner |
|---|---|---:|---:|---:|---|---|---|---|
| R-024 | Backend cannot build or run | 3 | 3 | 9 | Medium | Node.js/npm missing; no build attempt | Install Node 22 LTS; build in Phase 1/3 | Engineering lead |
| R-025 | API surface is far smaller than the contract | 5 | 4 | 20 | Critical | 15 OpenAPI operations; 0 business controllers | Reconcile contract; implement controllers incrementally | Backend lead |
| R-026 | No frontend/PWA exists | 5 | 3 | 15 | High | No frontend package | Plan frontend work after API stabilization | Product owner |
| R-027 | No test fixtures or executed tests | 5 | 4 | 20 | Critical | Plans exist; all marked NOT RUN | Build synthetic fixtures; execute and record results | QA lead |
| R-028 | Supply chain is unpinned | 4 | 4 | 16 | High | No `package-lock.json`; `npm install` in Dockerfile; no SBOM | Add lockfile, pin images, generate SBOM, scan dependencies | Security lead |
| R-029 | Test and production PostgreSQL versions diverge | 3 | 3 | 9 | Medium | Local 17.2, harness 16, production unknown | Confirm production version; run compatibility matrix | Database lead |

---

## 3. Top 10 priorities

| Rank | Risk | Why it comes first |
|---:|---|---|
| 1 | R-001 missing Standard V2.0 | Blocks compliance and implementation authorization |
| 2 | R-016 no approved roles/SoD | Authorization cannot be safely enabled |
| 3 | R-017 no GRANT/RLS policy | Database exposure remains uncontrolled |
| 4 | R-006 unexecuted schema/engine | Every runtime claim is unproven |
| 5 | R-015 forged actor / no auth | Any exposed endpoint is unsafe |
| 6 | R-021 SIAMED unknown | Import cannot be designed without facts |
| 7 | R-012 audit not immutable | Regulatory evidence is weak |
| 8 | R-013 backup/PITR unproven | Recovery is unverified |
| 9 | R-027 tests not run | No quality evidence exists |
| 10 | R-025 API gap | The system is not deliverable as an API |

---

## 4. Risk handling rules

- A **Critical** risk must have a named owner and a written treatment plan before
  the affected phase starts.
- No risk is closed by documentation alone; closure requires evidence (test log,
  signed approval, or verified configuration).
- Risks R-001, R-002, R-015, R-016, R-017, and R-021 are **phase blockers**, not
  backlog items.
- Residual risk after mitigation must be re-scored, not assumed to be zero.

