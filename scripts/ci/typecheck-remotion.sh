#!/usr/bin/env bash
set -euo pipefail

# Remotion has its own lockfile. Only install it for a relevant change or an unknown base.
if [[ "${BASE_SHA:-}" =~ ^[0-9a-f]{40}$ ]] &&
  git diff --quiet "$BASE_SHA" HEAD -- remotion/ package.json .bun-version .node-version \
    scripts/ci/typecheck-remotion.sh scripts/ci/install.sh .github/workflows/ci.yml; then
  echo "Remotion and compiler inputs unchanged"
  exit 0
fi
cd remotion
bash ../scripts/ci/install.sh
node node_modules/typescript/bin/tsc --version
bun run typecheck
