# 06 — Testing and Validation

## Contents

| Path | Purpose | Status |
|---|---|---|
| `Plans/SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | 31 critical engine tests + 4 rollback/fault-injection tests | **NOT RUN** |
| `Plans/SBDMA_v2.1_Technical_Validation_Plan.md` | 12-step PostgreSQL validation plan | **NOT RUN** |
| `Authorization_Integration_Test_Environment_v1.0/` | Isolated Docker-based PostgreSQL test harness and acceptance SQL | Configuration present; never executed |

## Integrity

The test environment's `SHA256SUMS.txt` was verified:

- 6 / 6 files match.
- The five migration files match the canonical database and authorization
  lineage.
- The acceptance SQL file matches its recorded hash.

## Critical limitations

- The environment uses `postgres:16-alpine`; the local native cluster is
  PostgreSQL 17.2. The target production version is not confirmed.
- The acceptance SQL requires manually seeded fixtures (users, facilities,
  locations, laboratories, permits, results). No fixtures are supplied.
- No test has been executed. No pass result is claimed.
- The test plan's `SEC-002` expects the old global-only wrappers to fail closed;
  the resolver package changes that behavior and must be reconciled with the
  test matrix.
- Backend tests are not runnable: there is no Jest configuration, no test
  fixtures, and Node.js/npm are not installed.

## Gate

Phase 0 result: **NOT RUN / BLOCKED**. Testing can start only after the schema
and authorization SQL are applied to the isolated local cluster and synthetic
fixtures are created.
