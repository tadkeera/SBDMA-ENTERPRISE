#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "WARNING: this permanently deletes the local test database volume and all test data."
read -r -p "Type DELETE-LOCAL-TEST-DATA to continue: " answer
[[ "$answer" == "DELETE-LOCAL-TEST-DATA" ]] || { echo "Cancelled."; exit 1; }
docker compose down -v
