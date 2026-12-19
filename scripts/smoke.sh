#!/usr/bin/env bash
# Smoke test: engine + backend tests, typecheck, frontend production build.
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run typecheck
npm run build
echo "SMOKE OK — tests, typecheck and frontend build all passed."
