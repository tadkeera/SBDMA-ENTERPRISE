# Project Inventory — SBDMA-Enterprise

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Status:** Complete for supplied artifacts; one mandatory artifact missing
**Author:** OpenCode Phase 0 assessment

---

## 1. Scope and method

Every supplied archive was extracted to a non-destructive staging area. All SQL,
Markdown, TypeScript, JSON, YAML, shell, DOCX, and environment files were
inspected. File contents were hashed with SHA-256 to identify duplicates. No
source file was modified or deleted.

| Measure | Result |
|---|---|
| Original supplied archive | `SBDMA FILE.zip` (813,319 bytes) |
| Nested archives | 10 additional ZIP packages |
| Files in extraction tree | 207 |
| Unique content hashes | 92 |
| Duplicate-content groups | 47 |
| DOCX documents | 4 |
| DOCX text extracts | 4 |
| Document artifacts registered in §4 | 19 |
| Canonical SQL modules copied | 7 |
| Backend snapshots | 2 |
| Test environment package | 1 |
| Original archives preserved | 11 |

The full extracted tree remains at `D:\SBDMA\_staging\extracted`; the original
archives remain at `D:\SBDMA\` and in
`09_Reports_And_Documentation/_Source_Archives/`.

---

## 2. Classification key

| Classification | Meaning in this report |
|---|---|
| **Existing and implemented** | The artifact exists and is internally complete **as the thing it claims to be** (for example, a design document or a verified configuration). This does not mean production-ready software. |
| **Requires verification** | Code or configuration exists, but has not been executed, tested, or validated in this environment. |
| **Partially implemented** | Some real implementation exists, but major required behavior is absent or not wired. |
| **Designed but not implemented** | The design or draft exists; no executable implementation exists. |
| **Missing** | No artifact was supplied or created. |

---

## 3. Component register

### 3.1 Governance and standards

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-01 | Mandatory engineering standard | `Professional_Software_Development_Standard_V2.0.txt` (41 standards) | `00_Project_Standards/` | Mandatory reference for all phases | — | **Existing and implemented** (governance document) | 81,767 bytes; SHA-256 `57555A15…32132`; supplied 2026-12-10 and read in full. |
| C-02 | Project execution prompt | `MASTER PROJECT.txt` | `00_Project_Standards/` | Mission, constraints, phases, deliverables | C-01 for compliance | **Existing and implemented** (document) | 35,296 bytes; read in full. |
| C-03 | Arabic instruction addendum | `MASTER_PROJECT_ADDENDUM_AR.txt` | `00_Project_Standards/` | Restates the four non-negotiable constraints | C-02 | **Existing and implemented** (document) | 2,695 bytes; duplicate instruction set. |
| C-04 | Missing-standard notice | `MISSING_STANDARD_V2.0_NOTICE.md` | `00_Project_Standards/` | Records the blocking gap without fabricating content | C-01, C-02 | **Existing and implemented** (Phase 0 record) | Created 2026-12-10. |

### 3.2 Database

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-05 | Current schema candidate | `SBDMA_Database_Schema_v2.1.sql` | `01_Database/Schema/` | 16 schemas, 70 tables, 6 functions, 4 triggers | — | **Requires verification** | 51,360 bytes; identical in 10 duplicate copies; not executed. |
| C-06 | Prior schema baseline | `SBDMA_Database_Schema_v2.0.sql` | `01_Database/Schema/` | Historical baseline and migration source | — | **Requires verification** | 58 tables; superseded by v2.1 but preserved. |
| C-07 | Migration patch | `SBDMA_Database_Migration_v2.0_to_v2.1.sql` | `01_Database/Migrations/` | Additive v2.0 → v2.1 delta | C-06, C-05 | **Requires verification** | 323 lines; adds 12 tables, removes 0; not executed. |
| C-08 | Physical ERD | `SBDMA_ERD_v2.1.md` | `01_Database/ERD/` | ERD based on actual v2.1 table names | C-05 | **Existing and implemented** (document) | Explicitly distinguishes polymorphic relations. |
| C-09 | Logical ERD draft | `SBDMA_Logical_ERD_v1.md` | `01_Database/ERD/` | Earlier domain-level ERD | — | **Partially implemented** | Warns it is not a literal SQL extraction; entity names differ. |
| C-10 | Database technical review | `SBDMA_Database_Technical_Review_v1.docx` | `01_Database/Reviews/` | Review of v2.0 schema | C-06 | **Existing and implemented** (document) | Internal title says "v2.0"; **outdated relative to v2.1**. |
| C-11 | Schema reference seed | Governorates + SIAMED source row | C-05 lines ~889–898 | Minimal initial seed | C-05 | **Partially implemented** | 9 governorates; 1 source-system row; no roles/permissions/SoD seeds. |

### 3.3 Core transaction engine

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-12 | Engine SQL | `SBDMA_Core_Transaction_Engine_v1.0.sql` | `03_Core_Transaction_Engine/` | Inventory, holds, transport, lab, recall, approval commands | C-05, C-11 | **Requires verification** | 6 tables, 16 functions, 3 triggers; not executed. |
| C-13 | Engine contract | `SBDMA_Core_Transaction_Engine_v1.0.md` | `03_Core_Transaction_Engine/` | Semantics, command contracts, production gates | C-12 | **Existing and implemented** (document) | Lists outstanding gates explicitly. |
| C-14 | Engine test plan | `SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | `06_Testing_Validation/Plans/` | 31 critical tests + 4 rollback tests | C-12 | **Existing and implemented** (plan) / **NOT RUN** | Test plan, not a test report. |

### 3.4 Security and authorization

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-15 | Security database extension | `SBDMA_Security_Database_Extension_v1.0.sql` | `05_Security_Authorization/Database/` | Org units, external identities, SoD rules, security events | C-05 | **Requires verification** | 4 tables; not executed. |
| C-16 | Authorization engine SQL | `SBDMA_Authorization_Engine_v1.0.sql` | `05_Security_Authorization/Database/` | Scoped permission checks and completed-action history | C-15, C-11 | **Requires verification** | 1 table, 5 functions; not executed. |
| C-17 | Resource resolver SQL | `SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql` | `05_Security_Authorization/Database/` | DB-derived facility/location scope; replaces engine wrappers | C-12, C-16 | **Requires verification** | 15 functions; 12 `SECURITY DEFINER` markers; 14 `GRANT` and 5 `REVOKE` statements; not executed. |
| C-18 | Authorization NestJS components | `SBDMA_Authorization_Engine_v1.0` package | `05_Security_Authorization/Packages/` | Guard, service, decorator, types, module | C-16 | **Partially implemented** | Components exist; module not wired into backend. |
| C-19 | Scoped command services | Authorization-integration backend | `04_Backend_API/SBDMA_Authorization_Integration_Backend_v1.0/` | Inventory, holds, transport, lab, inspection commands | C-17, C-18 | **Partially implemented** | Services exist; no controllers; no runtime proof. |
| C-20 | External identity mapping | `security.external_identities` | C-15 | Issuer + subject mapping to local users | C-15 | **Partially implemented** | Table exists; no adapter/middleware. |
| C-21 | Role/permission/SoD policy data | — | — | Approved roles, grants, SoD rules | C-16 | **Missing** | Tables are empty; no approved matrix supplied. |
| C-22 | GRANT/RLS production policy | — | — | Least-privilege runtime access | C-17 | **Designed but not implemented** | Only a narrow test grant script exists; no production policy. |
| C-23 | External audit export | — | — | Immutable off-host audit evidence | C-15 | **Designed but not implemented** | Identified as a gate; no implementation. |

### 3.5 Backend and API

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-24 | Base backend scaffold | `SBDMA_Backend_Services_v1.0` | `04_Backend_API/` | NestJS modules, database service, health controller | C-05 | **Partially implemented** | 19 TS files; only `HealthController`; not built. |
| C-25 | Authorization backend snapshot | `SBDMA_Authorization_Integration_Backend_v1.0` | `04_Backend_API/` | Base scaffold + scoped command services | C-24, C-19 | **Partially implemented** | 26 TS files; only health controller; authz module not imported. |
| C-26 | Application/API contract | `SBDMA_Application_Services_API_Contract_v1.0.md` | `02_Architecture/API/` | Canonical service and endpoint design | C-13 | **Existing and implemented** (document) | 378 lines; broader than OpenAPI. |
| C-27 | OpenAPI specification | `SBDMA_API_v1.0.openapi.yaml` | `02_Architecture/API/` | Machine-readable subset | C-26 | **Partially implemented** | 15 paths / 15 operations; no controllers implement them. |
| C-28 | Permission catalogue | `SBDMA_API_Permissions_Catalog_v1.0.json` | `02_Architecture/API/` | 90 candidate permission codes | C-26 | **Existing and implemented** (candidate data) | 90 entries; not approved or seeded. |
| C-29 | PWA/frontend | — | — | User interface | C-27 | **Missing** | No frontend package supplied. |
| C-30 | Reporting read models | `reporting` schema only | C-05 | Operational reporting | C-05 | **Designed but not implemented** | Schema exists; 0 tables. |
| C-31 | Notifications/background jobs/observability | — | — | Operational support | C-24 | **Missing** | No implementation. |

### 3.6 Workflow, regulatory, and institutional design

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-32 | Workflow blueprint | `SBDMA_Workflow_Blueprint_v1.docx` | `02_Architecture/Workflow/` | Draft states, roles, approvals | C-33 | **Designed but not implemented** (draft) | 7 identical copies; no workflow engine runtime. |
| C-33 | Regulatory engine blueprint | `SBDMA_Regulatory_Engine_Blueprint_v1.docx` | `02_Architecture/Regulatory/` | Draft regulatory-engine design | C-01, C-34 | **Designed but not implemented** (draft) | No approved legal basis. |
| C-34 | Regulatory rules catalogue | `SBDMA_Regulatory_Rules_Catalog_v1.docx` | `02_Architecture/Regulatory/` | Draft rule catalogue | C-33 | **Designed but not implemented** (draft) | Legal references and approval authorities marked "required". |
| C-35 | Workflow engine runtime | — | — | State-machine execution, tasks, approvals | C-32, C-05 | **Missing** | Tables exist; no orchestration service/controller. |
| C-36 | Institutional documents | — | `07_Institutional_Documents/` | Laws, delegation, SOPs, retention | C-01 | **Missing** | No official documents supplied. |

### 3.7 SIAMED, testing, and environment

| ID | Component | Artifact / version | Location | Purpose | Depends on | Classification | Evidence |
|---|---|---|---|---|---|---|---|
| C-37 | SIAMED staging schema | `integration.*` tables | C-05 | Batch, mapping, staging, sync | C-05 | **Partially implemented** | 5 tables; no source-specific mapper. |
| C-38 | SIAMED importer/connector | — | `08_SIAMED/` | Read-only import layer | C-37, C-39 | **Missing** | Empty NestJS module; no samples or credentials. |
| C-39 | SIAMED discovery evidence | — | `08_SIAMED/` | Source format, access, samples | C-01 | **Missing** | Questionnaire prepared; no answers. |
| C-40 | Test environment harness | `SBDMA_Authorization_Integration_Test_Environment_v1.0` | `06_Testing_Validation/` | Isolated PostgreSQL + migrations + acceptance SQL | C-05, C-12, C-15, C-16, C-17 | **Existing and implemented** (configuration) / **NOT RUN** | SHA-256: 6/6 files match; no execution evidence. |
| C-41 | Local isolated database | PostgreSQL 17.2 cluster | `D:\SBDMA\_local\pgdata` | Local test-only database | — | **Existing and implemented** | Port 55432; `sbdma_test` created empty; connectivity verified. |
| C-42 | Toolchain | Node.js/npm, Docker | — | Build and container validation | — | **Missing** | Not installed/in PATH. Git and PostgreSQL 17.2 are available. |
| C-43 | Git repository | — | `D:\SBDMA` | Version control and change history | — | **Missing** | Directory is not a Git repository. |
| C-44 | Production migration framework | Shell scripts only | C-40 | Repeatable, versioned migrations | C-07 | **Missing** | `apply-migrations.sh` is a test helper, not a migration framework. |
| C-45 | Backup/restore/PITR validation | — | — | Recovery evidence | C-41 | **Missing** | Not tested. |

---

## 4. Document inventory

| Document | Internal version/title | Format | Canonical location | Status |
|---|---|---|---|---|
| `MASTER PROJECT.txt` | Project execution prompt | TXT | `00_Project_Standards/` | Authoritative prompt |
| Arabic instruction file | Addendum with four constraints | TXT | `00_Project_Standards/MASTER_PROJECT_ADDENDUM_AR.txt` | Duplicate instruction set |
| `SBDMA_Database_Technical_Review_v1.docx` | Title says "SBDMA Database Technical Review v2.0"; issue 1.0 | DOCX | `01_Database/Reviews/` | Reviews v2.0; outdated |
| `SBDMA_Logical_ERD_v1.md` | Logical ERD v1.0 — foundational draft | MD | `01_Database/ERD/` | Draft; not literal SQL |
| `SBDMA_ERD_v2.1.md` | ERD v2.1 — matches SQL v2.1 | MD | `01_Database/ERD/` | Design reference |
| `SBDMA_Workflow_Blueprint_v1.docx` | v1.0 — executive draft | DOCX | `02_Architecture/Workflow/` | Draft |
| `SBDMA_Regulatory_Engine_Blueprint_v1.docx` | v1.0 — foundational draft | DOCX | `02_Architecture/Regulatory/` | Draft |
| `SBDMA_Regulatory_Rules_Catalog_v1.docx` | v1.0 — executive draft | DOCX | `02_Architecture/Regulatory/` | Draft; no legal references |
| `SBDMA_Application_Services_API_Contract_v1.0.md` | v1.0 | MD | `02_Architecture/API/` | Design baseline |
| `SBDMA_API_v1.0.openapi.yaml` | v1.0 | YAML | `02_Architecture/API/` | Partial contract |
| `SBDMA_API_Permissions_Catalog_v1.0.json` | v1.0 | JSON | `02_Architecture/API/` | Candidate catalogue |
| `SBDMA_Core_Transaction_Engine_v1.0.md` | v1.0 | MD | `03_Core_Transaction_Engine/` | Implementation contract |
| `SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | v1.0 | MD | `06_Testing_Validation/Plans/` | Plan, not executed |
| `SBDMA_v2.1_Technical_Validation_Plan.md` | v2.1 | MD | `06_Testing_Validation/Plans/` | Plan, not executed |
| `SBDMA_Authorization_Engine_v1.0` docs | v1.0 | MD/TXT | `05_Security_Authorization/Packages/` | Implementation status |
| `SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0` docs | v1.0 | MD | `05_Security_Authorization/Packages/` | Implementation status |
| `README_AR.md` (test environment) | v1.0 | MD | `06_Testing_Validation/Authorization_Integration_Test_Environment_v1.0/` | Test instructions |
| `README_AR.md` (backend) | v1.0 | MD | `04_Backend_API/SBDMA_Backend_Services_v1.0/docs/` | Setup notes |
| `IMPLEMENTATION_BACKLOG.md` | v1.0 | MD | `04_Backend_API/SBDMA_Backend_Services_v1.0/docs/` | Backlog |

The four DOCX text extracts are in
`09_Reports_And_Documentation/DOCX_Text_Extracts/`. They are search aids; the
DOCX files are authoritative.

---

## 5. SQL inventory

### 5.1 Schema v2.1

| Object type | Count | Notes |
|---|---:|---|
| Schemas | 16 | Includes empty `reporting` schema |
| Tables | 70 | 58 inherited + 12 added |
| Functions | 6 | Helpers, triggers, audit capture |
| Triggers | 4 | Including audit and immutability |
| Indexes | 25 | 22 regular + 3 unique |
| Check constraints | 75 | Domain and quantity checks |
| `ALTER TABLE` statements | 7 | Mostly v2.1 additions |

Tables per schema:

| Schema | Tables |
|---|---:|
| `core` | 8 |
| `ref` | 7 |
| `mdm` | 7 |
| `documents` | 5 |
| `integration` | 5 |
| `regulatory` | 6 |
| `logistics` | 6 |
| `sampling` | 3 |
| `laboratory` | 3 |
| `transport` | 4 |
| `inspection` | 5 |
| `recall` | 2 |
| `complaints` | 1 |
| `workflow` | 7 |
| `audit` | 1 |
| `reporting` | 0 |

### 5.2 v2.0 → v2.1 additive tables

1. `regulatory.rule_definitions`
2. `regulatory.rule_versions`
3. `regulatory.rule_evaluations`
4. `regulatory.rule_evaluation_results`
5. `workflow.definitions`
6. `workflow.states`
7. `workflow.transitions`
8. `workflow.instances`
9. `workflow.state_history`
10. `inspection.findings`
11. `sampling.custody_events`
12. `transport.receipt_lines`

No v2.0 table was removed.

### 5.3 Engine module

| Object type | Count |
|---|---:|
| Tables | 6 |
| Functions | 16 |
| Triggers | 3 |
| Unique indexes | 1 |

### 5.4 Security and authorization modules

| Module | Tables | Functions |
|---|---:|---:|
| Security database extension | 4 | 0 |
| Authorization engine | 1 | 5 |
| Resource resolver / transaction integration | 0 | 15 |

---

## 6. Backend inventory

### 6.1 Base scaffold — 19 TypeScript files

| Area | Files |
|---|---|
| Bootstrap | `src/main.ts`, `src/app.module.ts` |
| Database | `src/common/database/database.module.ts`, `database.service.ts` |
| Auth placeholders | `src/common/auth/actor.decorator.ts`, `permission.decorator.ts`, `permission.guard.ts` |
| Feature modules | `health`, `identity`, `workflow`, `inventory`, `holds`, `transport`, `laboratory`, `inspection`, `complaints`, `recall`, `reporting`, `integration` |
| Controller | `health.module.ts` only |

### 6.2 Authorization-integration snapshot — 26 TypeScript files

Adds:

- `src/common/authz/authorization-command.runner.ts`
- `src/common/authz/resource-authorization.service.ts`
- `src/modules/inventory/inventory-command.service.ts`
- `src/modules/holds/holds-command.service.ts`
- `src/modules/transport/transport-command.service.ts`
- `src/modules/laboratory/laboratory-command.service.ts`
- `src/modules/inspection/inspection-authorization.service.ts`

Still no business controller. `AuthorizationModule` is not imported.

### 6.3 Backend package files

Both snapshots include `package.json`, `tsconfig.json`, `nest-cli.json`,
`Dockerfile`, `docker-compose.yml`, `.env.example`, `.gitignore`, `contracts/`,
`database/`, `docs/`, and `test/acceptance-matrix.md`.

`test/acceptance-matrix.md` is actually a backlog with minimum test scenarios,
not an executable acceptance matrix.

---

## 7. API inventory

| Artifact | Measure | Value |
|---|---|---:|
| OpenAPI YAML | Paths | 15 |
| OpenAPI YAML | Operations | 15 |
| Permission catalogue | Permission codes | 90 |
| API contract | Lines | 378 |
| Implemented business controllers | Count | 0 |
| Implemented endpoints | Count | 1 (`GET /health`) |

The 15 OpenAPI paths cover identity, inventory, holds, transport, laboratory,
recall, workflow approvals, and audit events. The contract describes a much
larger surface, including master data, SIAMED, documents, inspection,
complaints, and reporting.

---

## 8. Test inventory

| Source | Tests / steps | Status |
|---|---:|---|
| Core engine test plan | 31 critical + 4 rollback | NOT RUN |
| v2.1 technical validation plan | 12 steps | NOT RUN |
| Authorization engine README | 14 acceptance tests | NOT RUN |
| Resolver acceptance SQL | Fixture-dependent script | NOT RUN |
| Test environment SHA-256 | 6 files | 6/6 verified |

---

## 9. Archive inventory

Preserved in `09_Reports_And_Documentation/_Source_Archives/`:

1. `SBDMA FILE.zip`
2. `SBDMA.zip`
3. `SBDMA_Execution_Package_v2.1.zip`
4. `SBDMA_Foundation_Documents_v1.zip`
5. `SBDMA_Implementation_Specifications_v1.zip`
6. `SBDMA_Application_Services_API_v1.0_Package.zip`
7. `SBDMA_Backend_Services_v1.0_Package.zip`
8. `SBDMA_Core_Transaction_Engine_v1.0_Package.zip`
9. `SBDMA_Authorization_Engine_v1.0.zip`
10. `SBDMA_Authorization_Integration_Test_Environment_v1.0.zip`
11. `SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.zip`

---

## 10. Missing artifacts

| Missing artifact | Why it matters | Blocking? |
|---|---|---|
| `Professional_Software_Development_Standard_V2.0.txt` | Mandatory 41-standard compliance | **Yes** |
| Identity provider contract / discovery | Adapter cannot be implemented safely | Yes, for identity |
| SIAMED sample export, schema, access | Import layer cannot be designed | Yes, for SIAMED |
| Approved role/permission matrix | Authorization cannot be seeded | Yes, for security |
| Approved SoD rules | SoD engine has no policy | Yes, for security |
| Institutional legal texts / delegation matrix | Regulatory rules cannot be finalized | Yes, for regulatory |
| Official SOPs and retention policy | Workflow and audit design incomplete | Yes, for operations |
| Backend controller layer | No business API exists | Yes, for API |
| PWA/frontend | No user interface | Yes, for delivery |
| Node.js/npm | Backend cannot be built | Environment blocker |
| Git repository | No change history | Governance blocker |
| Production migration framework | Repeatable deployment not possible | Yes, before production |
| Backup/PITR test evidence | Recovery unproven | Yes, before production |

---

## 11. Duplicate summary

The extraction tree contains 207 files but only 92 unique contents. The largest
duplicate groups are:

| Content | Copies |
|---|---:|
| `SBDMA_Database_Schema_v2.1.sql` | 10 |
| `SBDMA_Core_Transaction_Engine_v1.0.sql` | 7 |
| `SBDMA_Workflow_Blueprint_v1.docx` | 7 |
| `SBDMA_API_v1.0.openapi.yaml` | 6 |
| `SBDMA_API_Permissions_Catalog_v1.0.json` | 6 |
| `SBDMA_Application_Services_API_Contract_v1.0.md` | 6 |
| `SBDMA_Core_Transaction_Engine_Test_Plan_v1.0.md` | 6 |
| `SBDMA_Regulatory_Rules_Catalog_v1.docx` | 6 |
| `SBDMA_ERD_v2.1.md` | 3 |
| `SBDMA_Logical_ERD_v1.md` | 3 |
| `SBDMA_Database_Technical_Review_v1.docx` | 3 |
| `SBDMA_Regulatory_Engine_Blueprint_v1.docx` | 3 |
| `SBDMA_v2.1_Technical_Validation_Plan.md` | 3 |
| `SBDMA_Database_Migration_v2.0_to_v2.1.sql` | 3 |
| Backend shared files (`main.ts`, `app.module.ts`, guards, database service) | 3 each |

The rest of the 47 groups are package-internal copies of identical source files.
No duplicate copy was deleted; one canonical copy of each artifact was placed in
this structure and the originals were preserved.

See `DUPLICATES_AND_CONFLICTS.md` for precedence decisions.

---

## 12. Appendix A — full v2.1 table list

```
core.organizations
core.facilities
core.staff
core.app_users
core.roles
core.permissions
core.user_roles
core.role_permissions
ref.countries
ref.governorates
ref.dosage_forms
ref.routes
ref.units
ref.active_ingredients
ref.regulatory_statuses
mdm.manufacturers
mdm.importers
mdm.products
mdm.product_registrations
mdm.product_presentations
mdm.product_ingredients
mdm.registration_history
documents.document_types
documents.documents
documents.document_versions
documents.document_links
documents.certificates
integration.source_systems
integration.import_batches
integration.code_mappings
integration.staging_records
integration.sync_runs
regulatory.decisions
regulatory.restrictions
logistics.locations
logistics.shipments
logistics.lots
logistics.shipment_lines
logistics.inventory_accounts
logistics.inventory_ledger
sampling.sample_cases
sampling.sample_transfers
laboratory.tests
laboratory.test_orders
laboratory.test_results
transport.permits
transport.permit_lines
transport.receipts
inspection.inspections
inspection.inspection_team
inspection.violations
inspection.corrective_actions
recall.cases
recall.case_lots
complaints.cases
workflow.tasks
workflow.approvals
audit.events
regulatory.rule_definitions
regulatory.rule_versions
regulatory.rule_evaluations
regulatory.rule_evaluation_results
workflow.definitions
workflow.states
workflow.transitions
workflow.instances
workflow.state_history
inspection.findings
sampling.custody_events
transport.receipt_lines
```

## 13. Appendix B — full backend TypeScript inventory (26 files, latest snapshot)

```
src/app.module.ts
src/main.ts
src/common/auth/actor.decorator.ts
src/common/auth/permission.decorator.ts
src/common/auth/permission.guard.ts
src/common/authz/authorization-command.runner.ts
src/common/authz/resource-authorization.service.ts
src/common/database/database.module.ts
src/common/database/database.service.ts
src/modules/complaints/complaints.module.ts
src/modules/health/health.module.ts
src/modules/holds/holds.module.ts
src/modules/holds/holds-command.service.ts
src/modules/identity/identity.module.ts
src/modules/inspection/inspection.module.ts
src/modules/inspection/inspection-authorization.service.ts
src/modules/integration/integration.module.ts
src/modules/inventory/inventory.module.ts
src/modules/inventory/inventory-command.service.ts
src/modules/laboratory/laboratory.module.ts
src/modules/laboratory/laboratory-command.service.ts
src/modules/recall/recall.module.ts
src/modules/reporting/reporting.module.ts
src/modules/transport/transport.module.ts
src/modules/transport/transport-command.service.ts
src/modules/workflow/workflow.module.ts
```

## 14. Appendix C — SQL function inventory

### Schema v2.1 (6 function definitions, 5 unique names)

```
core.set_updated_at
core.make_regulatory_uid
audit.capture_row_change   (defined twice; later definition replaces earlier)
laboratory.guard_approved_result
audit.current_actor_id
```

### Core transaction engine (16 functions)

```
engine.current_actor
engine.require_permission
engine.post_inventory
engine.receive_stock
engine.place_hold
engine.release_hold
engine.reserve_stock
engine.unreserve_stock
engine.decide_approval
engine.approve_lab_result
engine.apply_lab_disposition
engine.dispatch_permit_line
engine.receive_permit_line
engine.open_transfer_manifest
engine.destroy_stock
engine.reject_mutation
```

### Authorization engine (5 functions)

```
security.current_actor
security.require_permission(text, organization_id, ...)
security.record_authorized_action(...)
engine.require_permission(text)                 -- legacy global-scope overload
engine.require_permission(text, organization_id, ...)  -- scoped overload
```

### Resource resolver / transaction integration (15 functions)

```
security.require_facility_permission
security.require_location_permission
security.record_facility_action
security.record_location_action
engine.authorize_inspection_action
engine.receive_stock
engine.place_hold
engine.release_hold
engine.reserve_stock
engine.unreserve_stock
engine.dispatch_permit_line
engine.receive_permit_line
engine.open_transfer_manifest
engine.approve_lab_result
engine.apply_lab_disposition
```

The function names above are extracted from the SQL source. The source files are
authoritative for exact signatures.

## 15. Inventory conclusion

Across the 45 registered components (post-approval state, after Standard V2.0
was supplied and C-01 moved from Missing to Existing):

- **12** are present as complete documents or verified configurations.
- **7** exist as code/configuration but require execution or runtime
  verification.
- **9** are partially implemented.
- **6** are designed but not implemented.
- **11** are missing.

The inventory is complete for everything supplied. The project cannot be
declared fully assessed until the mandatory Standard V2.0 is supplied and the
database/engine/authz candidates are executed on the isolated local cluster.

