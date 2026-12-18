#!/usr/bin/env bash
# Post-deploy smoke test: curls the deployed API (health + simulate) and
# checks the response shape. Usage:
#   API_URL=<ApiUrl stack output> scripts/deploy-smoke.sh
#   scripts/deploy-smoke.sh <ApiUrl>
set -euo pipefail
cd "$(dirname "$0")/.."
API_URL="${1:-${API_URL:-}}"
if [ -z "$API_URL" ]; then
  echo "Usage: API_URL=<ApiUrl stack output> scripts/deploy-smoke.sh" >&2
  exit 2
fi
echo "== GET $API_URL/health"
curl -fsS "$API_URL/health"; echo
node scripts/deploy-smoke.mjs "$API_URL"
