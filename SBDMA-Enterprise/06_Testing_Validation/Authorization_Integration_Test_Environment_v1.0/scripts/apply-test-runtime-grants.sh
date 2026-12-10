#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d sbdma_authz_test < scripts/grant-test-runtime.sql
echo "Narrow test runtime grants applied. Use SET ROLE sbdma_app for direct-call tests."
