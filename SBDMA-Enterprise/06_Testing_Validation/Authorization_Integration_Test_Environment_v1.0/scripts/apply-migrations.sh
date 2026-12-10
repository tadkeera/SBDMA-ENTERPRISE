#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! docker compose ps --status running --services | grep -qx postgres; then
  echo "ERROR: PostgreSQL test container is not running. Run: docker compose up -d" >&2
  exit 1
fi
for file in migrations/*.sql; do
  echo "==> Applying $file"
  { printf 'SET ROLE sbdma_owner;\n'; cat "$file"; } | docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d sbdma_authz_test
done
echo "Migration sequence completed. This confirms execution only; acceptance tests still require isolated fixtures and explicit grants."
