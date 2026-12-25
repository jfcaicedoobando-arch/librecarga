#!/usr/bin/env bash
set -euo pipefail
# Check all deployable Edge adapters
(
set -euo pipefail
bash scripts/check-edge-entrypoints.sh
# Typecheck the fiscal tools without running them or granting sandbox access.
DENO_NO_PACKAGE_JSON=1 deno check --node-modules-dir=none scripts/qa/*.ts scripts/sandbox/*.ts
)

# Deno tests (con typecheck, excluye smoke)
(
set -euo pipefail
export DENO_NO_PACKAGE_JSON='1'
set -uo pipefail
readarray -t tests < <(find supabase/functions -name '*_test.ts' ! -name 'smoke_test.ts')
if [ "${#tests[@]}" -eq 0 ]; then
  echo "::error::No se encontró ningún test Deno (patrón *_test.ts)."
  exit 1
fi
deno test \
  --sanitize-ops \
  --sanitize-resources \
  --node-modules-dir=none \
  --allow-env \
  --allow-net \
  --allow-read \
  "${tests[@]}"
)
