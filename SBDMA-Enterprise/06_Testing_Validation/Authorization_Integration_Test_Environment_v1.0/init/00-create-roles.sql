\set ON_ERROR_STOP on
-- Roles are deliberately separated. Migrations are applied by postgres (DBA role).
-- Runtime role is not a superuser, does not own schemas, and receives no grants yet.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdma_owner') THEN
    CREATE ROLE sbdma_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdma_app') THEN
    CREATE ROLE sbdma_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;
GRANT CREATE ON DATABASE sbdma_authz_test TO sbdma_owner;
-- Install trusted extension as DBA before switching migrations to the NOLOGIN owner.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
