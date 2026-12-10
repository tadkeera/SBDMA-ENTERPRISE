# 08 — SIAMED Integration

## Status: DISCOVERY REQUIRED — NO IMPORT LAYER YET

The project instruction is explicit: build a SIAMED **import layer**; do not
invent data, a data format, or a connection that does not exist.

No SIAMED source files, database exports, API specifications, credentials, or
sample records were supplied. Therefore no parser, mapper, connector, or ETL job
has been written.

## What exists in the supplied artifacts

### Database staging schema (v2.1)

Five tables in the `integration` schema:

| Table | Purpose |
|---|---|
| `integration.source_systems` | Registered source systems and integration mode |
| `integration.import_batches` | Import batch lifecycle and counts |
| `integration.code_mappings` | Source-to-SBDMA code mapping |
| `integration.staging_records` | Raw/normalized staged rows and validation state |
| `integration.sync_runs` | Synchronization run history |

### Seed row

`integration.source_systems` seeds:

```
source_code = 'SIAMED'
source_name = 'SIAMED Registration System'
integration_mode = 'FILE_IMPORT'
```

**This seed is a placeholder, not confirmed discovery.** The schema comments
explicitly say not to assume DBF/FoxPro/Windows-1256 or any specific format
before source inspection.

### Backend

`src/modules/integration/integration.module.ts` is an empty NestJS module. It
has no controller, service, parser, or database access.

### Documents

The API contract and database comments describe the intended staging/mapping
pattern. They do not define a real SIAMED interface.

## Binding design intent (from supplied documents)

- Integration is **inbound and read-only** in this version.
- SBDMA must never write to the SIAMED source.
- Import must be staged, validated, mapped, reconciled, and auditable.
- Duplicate source identifiers and ambiguous matches must go to review, not be
  silently merged.
- SIAMED registration data is not a substitute for shipment/lot release
  eligibility.

## Gate

No SIAMED implementation code may be written until the discovery questionnaire
is answered and at least one authorized sample extract is available.

See `SIAMED_DISCOVERY_QUESTIONNAIRE.md`.
