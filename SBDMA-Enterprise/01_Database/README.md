# 01 — Database

## Canonical baseline

**`Schema/SBDMA_Database_Schema_v2.1.sql`** is the current schema candidate.
It is a strict additive superset of v2.0:

| Metric | v2.0 | v2.1 |
|---|---:|---:|
| Schemas | 16 | 16 |
| Tables | 58 | 70 |
| Functions | 3 | 6 |
| Triggers | — | 4 |
| Tables removed | — | 0 |
| Tables added | — | 12 |

The v2.1 file itself has 16 schemas. The security extension adds the `security`
schema and the core engine adds the `engine` schema, so a fully migrated database
has 18 schemas.

The 12 added tables cover regulatory rule versioning/evaluation, workflow
definitions/states/transitions/instances/history, inspection findings, sample
custody events, and transport receipt lines.

## Contents

| Path | Role | Status |
|---|---|---|
| `Schema/SBDMA_Database_Schema_v2.1.sql` | Current schema candidate | Not executed in Phase 0 |
| `Schema/SBDMA_Database_Schema_v2.0.sql` | Historical baseline and migration source | Superseded by v2.1 |
| `Migrations/SBDMA_Database_Migration_v2.0_to_v2.1.sql` | Additive v2.0 → v2.1 delta | Not executed; assumes exact v2.0 state |
| `ERD/SBDMA_ERD_v2.1.md` | ERD built from actual v2.1 table names | Design reference |
| `ERD/SBDMA_Logical_ERD_v1.md` | Earlier logical draft | **Draft only**; not a literal SQL extraction |
| `Reviews/SBDMA_Database_Technical_Review_v1.docx` | Technical review of v2.0 | **Outdated** relative to v2.1 |

## Rules

- Do not rebuild the schema from scratch. Complete and verify the existing
  lineage.
- Do not execute v2.1 against the running service on port 5432.
- Phase 2 must apply v2.1 to the isolated local test cluster on port 55432.
- The migration patch is not a production migration framework. It must be
  tested on a clean v2.0 database first.
- `reporting` schema exists but contains no tables yet; read models are not
  implemented.

## Known schema-level gaps

- No approved GRANT/RLS policy.
- No seed data for roles, permissions, or SoD rules.
- Polymorphic references (`entity_schema/entity_table/entity_id`) require
  service-level validation.
- Recall constraint `destroyed_quantity <= recovered_quantity` needs a domain
  decision for stock that is quarantined but not "recovered".
- Audit rows are append-only by trigger, but not immutable against a database
  superuser; off-host audit export is missing.
