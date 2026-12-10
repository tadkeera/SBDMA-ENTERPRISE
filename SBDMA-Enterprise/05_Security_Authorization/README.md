# 05 — Security and Authorization

This folder separates the SQL authorization layer from the NestJS integration
components.

## Database layer

Apply in this order:

1. `Database/SBDMA_Security_Database_Extension_v1.0.sql`
   - Adds organizational units, external identity mapping, SoD rules, and
     security audit events.
2. `Database/SBDMA_Authorization_Engine_v1.0.sql`
   - Adds scoped permission checks and the completed-action history used by SoD.
3. `Database/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0.sql`
   - Adds DB-derived facility/location resolvers.
   - Replaces inventory, holds, transport, laboratory, and transfer-manifest
     command functions with scoped versions.
   - Adds `engine.authorize_inspection_action` as an authorization primitive.

## NestJS integration

- `Packages/SBDMA_Authorization_Engine_v1.0/`
  - `AuthorizationGuard`, `AuthorizationService`, `RequirePermission` decorator,
    types, module, and integration notes.
- `Packages/SBDMA_Authorization_Resource_Resolver_Transaction_Integration_v1.0/`
  - Implementation status, Arabic README, acceptance plan, and SQL acceptance
    harness.

## Status

| Item | Status |
|---|---|
| Permission lookup, active account/staff check, org/unit/facility scope | Implemented in SQL; not executed |
| SoD schema and blocking check | Implemented in SQL; no approved rules seeded |
| Global-scope NestJS guard | Implemented in package; not wired into app |
| Domain resource resolvers | Implemented for facility/location; not executed |
| Transaction command integration | Scoped wrappers exist; not exposed via controllers |
| Approved role/permission/SoD policy | **Missing** |
| Identity provider adapter | **Missing** |
| GRANT/RLS production policy | **Missing** |
| PostgreSQL integration tests | **NOT RUN** |

## Security rules

- Never trust `facility_id` or any scope value from the client. Resolve it from
  the target row inside the backend transaction.
- Do not expose an authenticated endpoint until the identity adapter creates a
  verified actor.
- Do not describe this layer as production-ready. The package's own status file
  explicitly forbids that claim.
