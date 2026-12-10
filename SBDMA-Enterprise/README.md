# SBDMA-Enterprise

Enterprise system package for the Supreme Board of Drugs and Medical Appliances
(SBDMA) — central office, Aden.

## Status

**Phase 0 approved. Phase 1 design deliverables complete — implementation not started.**

- Current schema candidate: v2.1 (70 tables; additive over v2.0’s 58).
- Engine v1.0: 16 SQL functions; authorization: 20 function definitions.
- Local isolated PostgreSQL 17.2 is running on `127.0.0.1:55432`.
- `sbdma_test` exists and is empty; no schema has been applied.
- Mandatory `Professional_Software_Development_Standard_V2.0.txt` is **present,
  hash-verified, and read in full**.
- Node.js 22.24.0 and npm 10.9.9 are installed.
- Docker Desktop is **not installed — blocked**: the signed installer is fully
  downloaded and verified, but installation needs administrator elevation and
  WSL2/Hyper-V, which are disabled.
- No production system or port 5432 database was touched.

## Start here

1. `09_Reports_And_Documentation/Phase_1/PHASE_1_REPORT.md`
2. `09_Reports_And_Documentation/Phase_1/SYSTEM_ARCHITECTURE.md`
3. `09_Reports_And_Documentation/Phase_1/STANDARD_V2.0_COMPLIANCE_MATRIX.md`
4. `09_Reports_And_Documentation/Phase_1/QUALITY_GATES_PLAN.md`
5. `09_Reports_And_Documentation/Phase_0/PHASE_0_REPORT.md` (historical baseline)

## Folder map

| Folder | Contents |
|---|---|
| `00_Project_Standards/` | Standard V2.0 and its receipt |
| `01_Database/` | v2.1 schema, v2.0 baseline, migration, ERDs, review |
| `02_Architecture/` | API contract, OpenAPI, permissions, workflow/regulatory drafts |
| `03_Core_Transaction_Engine/` | Engine SQL and implementation contract |
| `04_Backend_API/` | Base NestJS scaffold and authorization-integration snapshot |
| `05_Security_Authorization/` | Security/authz SQL, packages, acceptance material |
| `06_Testing_Validation/` | Test plans and isolated test harness |
| `07_Institutional_Documents/` | Empty by design; official documents not supplied |
| `08_SIAMED/` | SIAMED status and discovery questionnaire |
| `09_Reports_And_Documentation/` | Phase 0/1 reports, source archives, DOCX extracts |

## Safety

- Do not connect to `127.0.0.1:5432`.
- Do not use production credentials.
- Do not apply the schema until Phase 2 is authorized.
- Use synthetic fixtures only.
- Preserve the original archives; do not delete or overwrite supplied work.
