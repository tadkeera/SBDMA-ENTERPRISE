# 04 — Backend API

Two backend snapshots are preserved. They are **not** two independently
maintained applications; the second is an authorization-integration evolution of
the first.

## Snapshots

| Folder | Contents | Status |
|---|---|---|
| `SBDMA_Backend_Services_v1.0/` | Base NestJS scaffold: 19 TypeScript files, 12 feature modules, health controller | Partial scaffold |
| `SBDMA_Authorization_Integration_Backend_v1.0/` | Base scaffold plus scoped command services for inventory, holds, transport, laboratory, and inspection authorization | Partial scaffold; later snapshot |

## What actually works

- `GET /api/v1/health` is the only implemented controller.
- The NestJS application boots structurally (modules and database service are
  present), but has not been built or started in this environment because
  Node.js/npm are not installed.
- `DatabaseService` provides pooled connections and actor transactions.
- Authorization-integration snapshot adds: `AuthorizationCommandRunner`,
  `ResourceAuthorizationService`, and five domain command services.

## Critical gaps

- **No business controllers.** The contract's endpoints are not implemented.
- **No authentication middleware/adapter.** Nothing creates a trusted
  `request.actor`. The guard alone is not authentication.
- `AuthorizationModule` from the authorization-engine package is **not merged**
  into either backend snapshot and is **not imported** in `app.module.ts`.
- Scoped command services are not exposed through controllers.
- No DTOs, validation schemas, response envelopes, or error filter mapping.
- No idempotency result-replay service.
- Jest is configured for unit tests under `src/` (initial PermissionGuard
  suite added in Phase 3). `test/acceptance-matrix.md` is a backlog, not an
  executable matrix.
- `.env.example` points at `localhost:55432/sbdma` (port corrected in
  Phase 3 for the isolated local PostgreSQL instance). The database used
  for verification is `127.0.0.1:55432/sbdma_test`.

## Build prerequisites

- Node.js 22 LTS (Dockerfile uses `node:22-alpine`).
- npm.
- A reviewed identity adapter before any authenticated endpoint is exposed.
- The database migration sequence applied to the isolated test cluster.

No build or runtime claim is made in Phase 0.
