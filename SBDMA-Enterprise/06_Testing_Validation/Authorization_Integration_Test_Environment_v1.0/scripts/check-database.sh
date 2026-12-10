#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d sbdma_authz_test <<'SQL'
SELECT current_database() AS database_name, current_user AS connected_as,
       current_setting('server_version') AS postgres_version;
SELECT extname, extversion FROM pg_extension WHERE extname = 'pgcrypto';
SELECT table_schema, table_name
FROM information_schema.tables
WHERE (table_schema, table_name) IN
  (('security','external_identities'),('security','sod_rules'),
   ('audit','security_events'),('security','authorization_action_history'),
   ('core','organizational_units'))
ORDER BY table_schema, table_name;
SELECT n.nspname AS schema_name, p.proname AS function_name
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE (n.nspname,p.proname) IN
  (('security','require_location_permission'),('security','require_facility_permission'),
   ('engine','place_hold'),('engine','approve_lab_result'),
   ('engine','authorize_inspection_action'))
ORDER BY 1,2;
SQL
