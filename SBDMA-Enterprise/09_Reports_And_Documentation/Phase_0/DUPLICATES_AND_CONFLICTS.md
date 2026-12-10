# Duplicates and Conflicts

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Result:** 207 extracted files · 92 unique contents · 47 duplicate-content groups

No duplicate file was deleted. One canonical copy of each artifact was placed in
`SBDMA-Enterprise`; all originals remain in `D:\SBDMA\_staging\extracted` and the
original archives remain in `_Source_Archives`.

---

## 1. Duplicate-content groups

The largest groups are listed below. "Copies" counts every extracted file with
the same SHA-256 hash, including package-internal copies with different paths.

| Artifact | Copies | Canonical source used |
|---|---:|---|
| `SBDMA_Database_Schema_v2.1.sql` | 10 | `_sbz/SBDMA_Execution_Package_v2.1/` |
| `SBDMA_Core_Transaction_Engine_v1.0.sql` | 7 | `_sbz/SBDMA_Core_Transaction_Engine_v1.0_Package/` |
| `SBDMA_Workflow_Blueprint_v1.docx` | 7 | `_sbz/SBDMA_Execution_Package_v2.1/` |
| `SBDMA_API_v1.0.openapi.yaml` | 6 | `_sbz/SBDMA_Application_Services_API_v1.0_Package/` |
| `SBDMA_API_Permissions_Catalog_v1.0.json` | 6 | same package |
| `SBDMA_Application_Services_API_Contract_v1.0.md` | 6 | same package |
| `SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | 6 | engine package |
| `SBDMA_Regulatory_Rules_Catalog_v1.docx` | 6 | execution package |
| `SBDMA_ERD_v2.1.md` | 3 | execution package |
| `SBDMA_Logical_ERD_v1.md` | 3 | implementation specifications |
| `SBDMA_Database_Technical_Review_v1.docx` | 3 | foundation documents |
| `SBDMA_Regulatory_Engine_Blueprint_v1.docx` | 3 | foundation documents |
| `SBDMA_v2.1_Technical_Validation_Plan.md` | 3 | execution package |
| `SBDMA_Database_Migration_v2.0_to_v2.1.sql` | 3 | execution package |
| `main.ts`, `app.module.ts`, `database.*`, auth guards | 3 each | backend/resolver packages |

The remaining duplicate groups are package-internal copies of the same backend
source files, README files, and configuration templates.

### 1.1 Exact duplicates with misleading names

| File | Relationship | Risk |
|---|---|---|
| `SBDMA_Database_Schema_v2.1-1.sql` | Byte-identical to `SBDMA_Database_Schema_v2.1.sql` | Looks like a second version but is not |
| `SBDMA_Workflow_Blueprint_v1-1.docx` | Byte-identical to `v1.docx` | Version suffix is meaningless |
| `SBDMA_Workflow_Blueprint_v1-2.docx` | Byte-identical to `v1.docx` | Version suffix is meaningless |
| `SBDMA_Regulatory_Rules_Catalog_v1-1.docx` | Byte-identical to `v1.docx` | Version suffix is meaningless |
| `SBDMA.zip` vs `SBDMA FILE.zip` | Related archives; `SBDMA.zip` is a nested/derived package | Do not treat as a newer release |

---

## 2. Version and naming conflicts

### 2.1 Technical review: filename v1, internal title v2.0

- Filename: `SBDMA_Database_Technical_Review_v1.docx`
- Internal title: **"SBDMA Database Technical Review v2.0"**
- Issue: 1.0
- Scope: reviews **v2.0**, not v2.1.

**Decision:** Treat as a historical v2.0 review. Do not use it as approval of
v2.1. A v2.1 review is still required.

### 2.2 Two different ERDs

| File | What it is | Status |
|---|---|---|
| `SBDMA_Logical_ERD_v1.md` | Domain-level draft; explicitly not a literal SQL extraction; entity names differ from the schema | Draft only |
| `SBDMA_ERD_v2.1.md` | Mermaid ERD built from actual v2.1 table names | Design reference |

**Decision:** Use `SBDMA_ERD_v2.1.md` for schema relationships. Keep the logical
ERD as historical design input.

### 2.3 v2.0 versus v2.1 schema

- v2.0: 58 tables.
- v2.1: 70 tables.
- v2.1 adds 12 tables and removes none.
- Migration patch exists but has never been executed.

**Decision:** v2.1 is the current schema candidate. v2.0 is the migration source,
not the baseline for new work.

### 2.4 `test/acceptance-matrix.md` is not an acceptance matrix

The file begins:

> `# Backend implementation backlog`

It contains priorities, definitions of done, and minimum test scenarios. It is a
backlog, not an executable matrix or a test result.

**Decision:** Treat it as a backlog. A real acceptance matrix must be created in
Phase 1/6.

### 2.5 Authorization status versus backend wiring

- The authorization package's own status file says the guard is implemented and
  the NestJS service is an integration component.
- The later backend snapshot contains scoped command services but **does not
  import `AuthorizationModule`** and has no authentication middleware.

**Decision:** "Implemented in package" does not mean "wired into the running
application." Treat the backend as unauthenticated and unauthorized until the
module and adapter are installed and tested.

### 2.6 Test harness database version

- Harness: `postgres:16-alpine`.
- Local native cluster: PostgreSQL 17.2.
- Production: unconfirmed.
- Engine documentation: PostgreSQL 15+.

**Decision:** The harness is a configuration artifact, not proof of production
compatibility. Confirm the production version before release testing.

### 2.7 Migration patch assumptions

The patch assumes an exact v2.0 state. It is not idempotent in the presence of
manual changes. It is intended for a clean migration test, not for ad-hoc
production repair.

**Decision:** Test on a clean v2.0 database first. Capture object counts before and
after. Do not run it on a database whose state is unknown.

### 2.8 API contract versus OpenAPI

| Artifact | Coverage |
|---|---|
| Application Services API Contract | Broad domain and endpoint design |
| OpenAPI YAML | 15 paths / 15 operations |
| Backend controllers | 1 health endpoint |

**Decision:** The contract is the design authority. The OpenAPI file is a partial
machine-readable subset. Do not claim API completeness from the OpenAPI file.

### 2.9 Permission catalogue versus database seed

- Catalogue: 90 candidate permission codes.
- Database: no seeded roles, permissions, role-permission mappings, or SoD rules.

**Decision:** The catalogue is input data for Phase 3, not an active policy.

---

## 3. Canonical precedence

When two copies or versions conflict, use this order:

1. **Schema/migration/ERD:** `SBDMA_Execution_Package_v2.1`
2. **Engine SQL/contract/test plan:** `SBDMA_Core_Transaction_Engine_v1.0_Package`
3. **Scoped authorization SQL/backend:** `SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0`
4. **Authorization engine package:** `SBDMA_Authorization_Engine_v1.0`
5. **Test environment:** `SBDMA_Authorization_Integration_Test_Environment_v1.0`
6. **API contract/OpenAPI/permissions:** `SBDMA_Application_Services_API_v1.0_Package`
7. **DOCX drafts:** `SBDMA_Execution_Package_v2.1` and foundation packages

Because the copies selected are byte-identical to their alternatives, the choice
of source package does not change the content. The precedence rule prevents
future drift.

---

## 4. Handling policy

- **Do not delete** duplicate or superseded files.
- **Do not rename** source archives.
- Label superseded artifacts in README files, not by editing the artifacts.
- Any future de-duplication must be a separate, approved change with a manifest
  and a verified canonical hash.
- When a new version arrives, add it; do not overwrite the prior version.

---

## 5. Conclusion

The duplication is packaging duplication, not evidence of 207 distinct
deliverables. The real artifact set is small and coherent. The material conflicts
are:

1. v2.0 review versus v2.1 schema;
2. draft logical ERD versus physical ERD;
3. package-level authorization implementation versus unwired backend;
4. broad API contract versus partial OpenAPI;
5. candidate permission catalogue versus empty policy tables.

These conflicts are documented and do not require deleting any supplied work.

