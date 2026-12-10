#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d sbdma_authz_test <<'SQL'
DO $$
DECLARE owner_super boolean; owner_login boolean; bad_count integer;
BEGIN
  SELECT rolsuper, rolcanlogin INTO owner_super, owner_login
  FROM pg_roles WHERE rolname='sbdma_owner';
  IF owner_super IS DISTINCT FROM false OR owner_login IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'sbdma_owner must be NOLOGIN and NOSUPERUSER';
  END IF;
  SELECT count(*) INTO bad_count
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('engine','security')
    AND p.prosecdef
    AND pg_get_userbyid(p.proowner) <> 'sbdma_owner';
  IF bad_count <> 0 THEN
    RAISE EXCEPTION '% SECURITY DEFINER functions are not owned by sbdma_owner', bad_count;
  END IF;
  IF has_function_privilege('sbdma_app',
       'engine.post_inventory(uuid,uuid,text,numeric,numeric,numeric,text,text,text,uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'sbdma_app must not execute engine.post_inventory directly';
  END IF;
  IF has_table_privilege('sbdma_app','logistics.inventory_accounts','INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege('sbdma_app','logistics.inventory_ledger','INSERT,UPDATE,DELETE,TRUNCATE') THEN
    RAISE EXCEPTION 'sbdma_app has direct write privileges on inventory tables';
  END IF;
END $$;
SELECT 'PASS: owner and runtime privilege hardening checks' AS result;
SQL
