# Environment Setup

**Phase:** 0 — Repository and Environment Discovery
**Date:** 2026-12-10
**Result:** Local isolated PostgreSQL is ready and verified. Backend toolchain is
not installed. No schema has been applied.

---

## 1. Host findings

| Item | Result |
|---|---|
| Operating system | Windows (`DESKTOP-U96HLPS`) |
| Workspace | `D:\SBDMA` |
| Git | Available — `2.47.1.windows.1` |
| PostgreSQL binaries | Installed — `C:\Program Files\PostgreSQL\17\bin` |
| `psql` version | `17.2` |
| `psql` in PATH | No (use full path) |
| Node.js | **Not installed / not in PATH** |
| npm | **Not installed / not in PATH** |
| Docker | **Not installed / not in PATH** |
| Docker Compose | **Not available** |
| Free space on D: | 130.2 GB |
| Git repository | **No** — `D:\SBDMA` is not a Git repository |

### Existing PostgreSQL services and ports

| Service / endpoint | State | Decision |
|---|---|---|
| `WASFA-PostgreSQL` on `127.0.0.1:5432` | Running (PID 3628) | **Do not use.** Ownership and data are unconfirmed; treat as production/unrelated. |
| `postgresql-x64-17` service | Stopped / disabled | Not used. |
| Port 55432 | Free before setup; now used by the isolated local cluster | Test-only. |
| Port 3000 | Free | Reserved for the future backend. |
| Port 5173 | Free | Reserved for a future frontend. |

No connection was made to port 5432. No production credentials were used.

---

## 2. Isolated local PostgreSQL cluster

### 2.1 What was created

| Property | Value |
|---|---|
| Version | PostgreSQL 17.2 (Windows x86-64) |
| Data directory | `D:\SBDMA\_local\pgdata` |
| Listen address | `127.0.0.1` only |
| Port | `55432` |
| Encoding | UTF8 |
| Locale | C |
| Authentication | `scram-sha-256` for local and host connections |
| Admin role | `postgres` |
| Password storage | `D:\SBDMA\_local\pgadmin.pass` with ACL restricted to the current Windows user |
| Log | `D:\SBDMA\_local\postgresql.log` |
| Test database | `sbdma_test` — created, empty, 0 user tables |

### 2.2 Verification performed

```
PostgreSQL 17.2 on x86_64-windows
current_database = postgres
current_user     = postgres
inet_server_port = 55432
```

Cluster status:

```
pg_ctl: server is running (PID: 7200)
```

`information_schema.tables` count in `sbdma_test`:

```
0
```

This confirms connectivity and an empty test database. It does **not** confirm
schema correctness.

### 2.3 Reproduction commands

The password is intentionally not recorded in this report. Use the existing
password file or generate a new local-only password.

```powershell
$local = 'D:\SBDMA\_local'
$bin   = 'C:\Program Files\PostgreSQL\17\bin'

# 1. Initialise (only once)
& "$bin\initdb.exe" -D "$local\pgdata" -U postgres `
  --pwfile="$local\initdb.pw" `
  --auth-host=scram-sha-256 `
  --auth-local=scram-sha-256 `
  --encoding=UTF8 --locale=C

# 2. Add local-only settings to postgresql.conf
Add-Content "$local\pgdata\postgresql.conf" @"

# SBDMA isolated local test cluster
port = 55432
listen_addresses = '127.0.0.1'
"@

# 3. Start detached (important on Windows)
Start-Process -FilePath "$bin\pg_ctl.exe" `
  -ArgumentList @('-D', "$local\pgdata", '-l', "$local\postgresql.log", 'start') `
  -WindowStyle Hidden

# 4. Connect
$env:PGPASSWORD = Get-Content "$local\pgadmin.pass" -Raw
& "$bin\psql.exe" -h 127.0.0.1 -p 55432 -U postgres -d postgres
Remove-Item Env:PGPASSWORD
```

### 2.4 Operational note

Do not start `pg_ctl` inside a captured shell pipeline and then let that command
time out. The PostgreSQL child can inherit the pipe and be killed when the
parent is terminated. Use `Start-Process` detached, as shown above.

### 2.5 Stop and restart

```powershell
& 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe' -D 'D:\SBDMA\_local\pgdata' stop
& 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe' -D 'D:\SBDMA\_local\pgdata' -l 'D:\SBDMA\_local\postgresql.log' start
```

Do not delete `pgdata` until any test data worth keeping has been reviewed.

---

## 3. Test harness versus native cluster

The supplied authorization test environment is a Docker Compose package:

- Image: `postgres:16-alpine`
- Container port: `5432`
- Host binding: `127.0.0.1:55432`
- Database: `sbdma_authz_test`
- Roles: `postgres`, `sbdma_owner` (NOLOGIN), `sbdma_app` (NOLOGIN)
- Migration order: schema v2.1 → engine → security → authz → resolver
- Integrity: SHA-256 verified 6/6

**Docker is not installed, so the harness cannot run as supplied.**

The native PostgreSQL 17.2 cluster uses the same host port 55432. Do not run both
at once. Choose one:

- **Native cluster (current):** apply the five migrations manually with `psql`.
- **Docker harness (later):** stop the native cluster first, or change the
  Compose host port to avoid a collision.

The harness's PostgreSQL 16 image is a secondary compatibility check. The local
cluster is 17.2. The production version is unconfirmed.

---

## 4. Toolchain gaps

| Tool | Required for | Recommended action |
|---|---|---|
| Node.js 22 LTS | Backend build, NestJS 11, Jest | Install and add to PATH |
| npm | Dependency install and scripts | Installed with Node.js |
| Docker Desktop / Engine | Supplied Compose test harness | Optional while native PostgreSQL is used; required to run the harness as designed |
| Git repository | Change history and review | Initialise `D:\SBDMA` as a repository in Phase 1, with a baseline commit |
| OpenAPI validator / generator | Contract validation and client generation | Install via npm after Node.js is available |

No package installation was performed in Phase 0.

---

## 5. Database safety rules

1. All local work uses `127.0.0.1:55432` and database `sbdma_test`.
2. Never connect to `127.0.0.1:5432`.
3. Never place production credentials in `.env`, source files, or reports.
4. Keep the cluster bound to loopback only.
5. Use synthetic fixtures only.
6. Apply migrations with `ON_ERROR_STOP=1` and capture logs.
7. Stop and recreate the test cluster if a migration fails mid-sequence; do not
   improvise manual repairs.
8. Do not apply any schema until Phase 2 is authorized.

---

## 6. Phase 0 environment conclusion

| Capability | Status |
|---|---|
| Isolated local PostgreSQL | **READY** — running and verified |
| Empty local test database | **READY** — `sbdma_test` |
| Database connectivity | **VERIFIED** |
| Schema execution | **NOT RUN** — Phase 2 |
| Backend build | **BLOCKED** — Node.js/npm missing |
| Docker harness | **BLOCKED** — Docker missing |
| Git history | **MISSING** — not a repository |
| Production connectivity | **PROHIBITED** — not attempted |
