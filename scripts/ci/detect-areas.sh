#!/usr/bin/env bash
# Detector de áreas cambiadas para CI (extraído de ci.yml para poder probarlo).
#
# - pull_request: base.sha vs HEAD.
# - push a main:  github.event.before vs github.sha.
# - diff calculado correctamente sin rutas: todas las áreas quedan inactivas.
# - dispatch / evento desconocido / base ausente / error: TODO (conservador).
#
# Leer con NUL para preservar espacios, acentos y saltos de línea.
set -uo pipefail

out="${GITHUB_OUTPUT:-/dev/stdout}"

full_run() {
  echo "$1: se ejecuta TODO."
  {
    echo "edge=true"
    echo "database=true"
  } >> "$out"
  exit 0
}

base=""
case "${EVENT_NAME:-}" in
  pull_request) base="${BASE_SHA:-}" ;;
  push) base="${BEFORE_SHA:-}" ;;
  *) full_run "Evento sin selección incremental (${EVENT_NAME:-sin evento})" ;;
esac

head_sha="${HEAD_SHA:-HEAD}"
if [ -z "$base" ] || [ "$base" = "0000000000000000000000000000000000000000" ] \
  || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  full_run "Base ausente o inválida"
fi
if ! git cat-file -e "$head_sha^{commit}" 2>/dev/null; then
  full_run "Head ausente o inválido"
fi

# Conservar el resultado binario hasta comprobar el exit code. Ni una salida
# parcial de git ni la falta de archivo temporal pueden parecer un diff vacío.
if ! diff_file="$(mktemp)"; then
  full_run "No se pudo preparar el diff"
fi
trap 'rm -f -- "$diff_file"' EXIT
# --no-renames incluye origen y destino: mover SQL/código a docs sigue
# activando las comprobaciones del área eliminada. -- termina las revisiones.
if ! git diff --no-ext-diff --no-textconv --no-renames --name-only -z "$base" "$head_sha" -- > "$diff_file"; then
  full_run "git diff falló"
fi

edge=false
database=false
while IFS= read -r -d '' path; do
  printf '%q\n' "$path"
  if [[ "$path" =~ ^supabase/functions/|^tests/contracts/|^scripts/check-edge-entrypoints\.sh$|^deno\.(json|jsonc|lock)$|^\.github/workflows/ci\.yml$|^\.github/actions/setup-bun/|^scripts/ci/detect-areas\.sh$|^drizzle/|^supabase/migrations/|^supabase/config\.toml$ ]]; then
    edge=true
  fi
  if [[ "$path" =~ ^scripts/puente/|^scripts/ci/(ci-images\.lock\.json|image-lock\.mjs|pull-image\.mjs)$|^scripts/ci/drizzle-history/|^scripts/db/|^supabase/(migrations|schema|tests|releases)/|^drizzle/|^drizzle\.config\.ts$|^scripts/audit-|^scripts/lib/|^scripts/ci/detect-areas\.sh$|^src/constants/appVersion\.ts$|^package\.json$|^bun\.lock$|^\.github/workflows/ci\.yml$|^\.github/actions/setup-bun/ ]] && [[ ! "$path" =~ ^scripts/audit-multirol/ ]]; then
    database=true
  fi
  # Shared runtime/dependency changes affect both backend execution paths.
  if [[ "$path" =~ ^(\.node-version|\.bun-version|\.nvmrc|package\.json|bun\.lock|scripts/ci/install\.sh)$ ]]; then
    edge=true
    database=true
  fi
  [[ "$path" == scripts/ci/edge.sh || "$path" == scripts/qa/*.ts || "$path" == scripts/sandbox/*.ts ]] && edge=true
  # El catálogo generado es la referencia de audit:schema, incluso sin cambios SQL.
  if [[ "$path" == src/integrations/supabase/types.ts || "$path" == scripts/ci/setup-pg.sh || "$path" == scripts/ci/database-full.sh ]]; then
    database=true
  fi
done < "$diff_file"
if [ ! -s "$diff_file" ]; then
  echo "Diff válido vacío: no hay áreas que comprobar."
fi
{
  echo "edge=$edge"
  echo "database=$database"
} >> "$out"

