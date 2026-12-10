# Architecture Decisions

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Status:** Proposed for project-owner approval

These decisions record the constraints and technical direction established during
Phase 0. They are binding for Phase 1 planning unless the project owner changes
them in writing.

---

## ADR-001 — Phase-gated delivery; no implementation before approval

**Context:** The project prompt requires controlled phases and forbids starting
full implementation before Phase 0 is reviewed.

**Decision:** Phase 0 ends with this report set. No schema, migration, engine,
API, identity, or SIAMED implementation is executed until the project owner
reviews the Phase 0 report and authorizes Phase 1/2.

**Status:** Accepted.

**Consequences:** Environment preparation and non-destructive inspection are
allowed. Schema execution, code generation, and production changes are not.

---

## ADR-002 — v2.1 is the current schema baseline; v2.0 is preserved

**Context:** v2.1 contains 70 tables versus 58 in v2.0. No v2.0 table was removed.

**Decision:** Treat `SBDMA_Database_Schema_v2.1.sql` as the current schema
candidate. Preserve `SBDMA_Database_Schema_v2.0.sql` (source name
`SBDMA_Database_Schema_v2.sql`) as the historical baseline and migration source.
Complete and verify the existing lineage; do not rebuild from scratch.

**Status:** Accepted.

**Consequences:**

- The v2.0 → v2.1 migration must be tested on a clean v2.0 database.
- Future schema changes must be additive migrations, not edits to the baseline.
- The v2.0 technical review remains historical and must not be presented as a
  v2.1 review.

---

## ADR-003 — Local database is isolated on port 55432; port 5432 is off-limits

**Context:** A PostgreSQL service named `WASFA-PostgreSQL` is running on
`127.0.0.1:5432`. Its ownership and data are not confirmed. The project constraint
requires a local test database and forbids touching production.

**Decision:** Use a dedicated PostgreSQL 17.2 cluster at
`D:\SBDMA\_local\pgdata`, listening only on `127.0.0.1:55432`. Use the empty
`sbdma_test` database for all Phase 2 work. Never connect to, modify, or rely on
the service on port 5432.

**Status:** Accepted and implemented for environment preparation.

**Consequences:**

- Connection strings must use port 55432.
- The cluster uses a dedicated local password stored outside the repository.
- The cluster is test-only; it is not a production deployment.
- Any future production connection requires explicit written authorization and
  separate credentials.

---

## ADR-004 — Independent identity adapter; no provider assumption

**Context:** No identity provider contract, issuer metadata, or discovery document
was supplied. `.env.example` uses placeholder `identity.example.invalid` URLs,
which are not a real provider.

**Decision:** Define an independent identity-adapter boundary. The adapter must
validate issuer, audience, signature, expiry, and token type, then map
`(issuer, subject)` to a local `core.app_users` record through
`security.external_identities`. Until the real provider is discovered, no
provider-specific connector is implemented and no placeholder is treated as
confirmed.

**Status:** Accepted.

**Consequences:**

- The backend must not trust `request.actor` from a client.
- No authenticated endpoint may be exposed before the adapter is implemented.
- The adapter interface must be testable with a local stub, but the production
  connector remains open.
- Local account linking, disable/unlink, and audit events must be defined.

---

## ADR-005 — SIAMED is discovery-first and read-only inbound

**Context:** No SIAMED source files, export samples, schema, credentials, or
connection were supplied. The only seed says `FILE_IMPORT`, which is a
placeholder.

**Decision:** Build no SIAMED connector until discovery is complete. The target
architecture is an inbound, read-only import pipeline:
source → staging → validation → mapping → reconciliation → controlled commit.
SBDMA must never write to SIAMED.

**Status:** Accepted.

**Consequences:**

- No invented data, format, encoding, or connection.
- Import batches must be replayable and auditable.
- Ambiguous matches go to human review.
- SIAMED registration status is not shipment/lot release eligibility.

---

## ADR-006 — Database is authoritative for authorization scope

**Context:** Facility/unit scope must not be accepted from the client. The
authorization package resolves scope from persisted rows and provides
`SECURITY DEFINER` command wrappers.

**Decision:** Resolve organization, unit, and facility scope inside the backend
transaction from database rows. Use deny-by-default authorization. Use
`SECURITY DEFINER` functions with a fixed `search_path`, and grant only the
minimum command surface to the runtime role.

**Status:** Accepted; production GRANT/RLS policy still open.

**Consequences:**

- Client-supplied `facility_id` is never trusted.
- Global-only wrappers are insufficient for facility-scoped roles.
- The runtime role must not have direct DML on ledger or sensitive tables.
- A production GRANT/RLS policy and tests are required before exposure.

---

## ADR-007 — Commands use an idempotency envelope, but replay is not complete

**Context:** The engine has `engine.idempotency_keys` with a `result` column that
is never populated. Current duplicate handling rejects replay.

**Decision:** Keep the command-envelope design. Before advertising idempotent
replay, persist the canonical request hash and the original result in the same
transaction. Same key + same hash must return the stored result; same key +
different hash must return a conflict.

**Status:** Accepted as a required correction; not implemented.

**Consequences:**

- API retries are currently safe only in the sense that duplicates are rejected.
- The API contract must not promise exact replay until the correction is tested.

---

## ADR-008 — No destructive changes to supplied artifacts

**Context:** The project contains multiple versions and duplicate packages. Some
may be the only copy of prior work.

**Decision:** Preserve all original files and archives byte-for-byte. Place
canonical copies in this structure. Do not delete, overwrite, or "clean up"
originals. Resolve conflicts by documented precedence, not by deletion.

**Status:** Accepted and followed.

**Consequences:**

- `D:\SBDMA\_staging` remains as the extraction workspace.
- `_Source_Archives` holds the original ZIPs.
- Superseded artifacts are labeled, not removed.

---

## ADR-009 — Canonical artifact precedence

**Decision:** When duplicates or versions conflict, use this precedence:

1. v2.1 execution package for schema, migration, and ERD.
2. Core engine package for engine SQL, contract, and test plan.
3. Authorization-resolver package for the latest scoped SQL and backend
   services.
4. Test-environment package for migration order and integrity evidence.
5. Foundation/implementation packages for the DOCX drafts.

The v2.0 technical review is historical. The logical ERD v1 is a draft, not a
literal schema description.

**Status:** Accepted.

---

## ADR-010 — Synthetic data only

**Context:** The system handles regulated products, inspections, laboratories,
and personal data.

**Decision:** All local tests use synthetic organizations, users, facilities,
products, lots, and documents. No production personal data, real regulatory
records, or live SIAMED extracts are used in the test database.

**Status:** Accepted.

**Consequences:**

- Test fixtures must be generated and labeled synthetic.
- Production data requires a separate approved environment and data-processing
  agreement.

---

## ADR-011 — Runtime baseline: PostgreSQL 17 local, Node.js 22 LTS

**Context:** The Dockerfile uses `node:22-alpine`; the backend targets NestJS 11.
The engine documents require PostgreSQL 15+. The local host has PostgreSQL 17.2.
The test harness uses PostgreSQL 16-alpine.

**Decision:** Use PostgreSQL 17.2 for local verification and Node.js 22 LTS for
the backend build. Treat the production PostgreSQL version as unconfirmed until
the institution provides its standard.

**Status:** Accepted for local work; production version open.

**Consequences:**

- SQL must be verified on the version chosen for production, not only locally.
- The test harness's PostgreSQL 16 image is a secondary check, not the sole
  compatibility proof.

---

## ADR-012 — Secrets and environment files stay outside version control

**Decision:** No real passwords, tokens, connection strings, or provider metadata
are committed. Local secrets live under `D:\SBDMA\_local` with restricted ACLs.
`.env.example` remains a template with placeholders.

**Status:** Accepted.

---

## ADR-013 — Missing Standard V2.0 is a blocker, not a documentation gap

**Decision:** Do not fabricate, paraphrase, or substitute the missing
`Professional_Software_Development_Standard_V2.0.txt`. Record it as a blocking
governance gap and mark all quality gates unverified.

**Status:** Accepted.

**Consequences:** Full compliance cannot be claimed. Phase 0 is complete with a
blocker.

---

## Open decisions requiring institutional input

| ID | Decision | Owner |
|---|---|---|
| OD-01 | Production PostgreSQL version and hosting model | SBDMA IT |
| OD-02 | Identity provider, protocol, issuer, and account-linking policy | SBDMA IT / security |
| OD-03 | SIAMED source technology, access method, format, and refresh cadence | SIAMED owner |
| OD-04 | Approved role/permission matrix and delegation of authority | SBDMA management |
| OD-05 | SoD rules and override authority | SBDMA management / legal |
| OD-06 | Recall destruction semantics for quarantined vs recovered stock | Recall/legal owners |
| OD-07 | In-transit inventory ownership and discrepancy rules | Logistics |
| OD-08 | Audit retention, export target, and immutability requirements | Security / legal |
| OD-09 | Data-protection and retention rules | Legal / privacy |
| OD-10 | Frontend/PWA scope and offline requirements | Product owner |
| OD-11 | Production migration and rollback policy | IT / database engineering |
| OD-12 | Official legal texts and rule approval workflow | Regulatory affairs |
