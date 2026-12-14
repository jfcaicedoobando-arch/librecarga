#!/usr/bin/env bash
set -euo pipefail
ver="17"
if command -v pg_dump >/dev/null 2>&1 \
  && pg_dump --version | grep -qE "^pg_dump \(PostgreSQL\) ${ver}\."; then
  echo "✓ pg_dump ${ver} ya presente: $(pg_dump --version)"
else
  # El runner también tiene repositorios de terceros ajenos a PostgreSQL.
  sources="$(mktemp -d)"
  trap 'rm -rf -- "$sources"' EXIT
  chmod 0755 "$sources"
  ubuntu=/etc/apt/sources.list.d/ubuntu.sources
  if [[ ! -s "$ubuntu" ]]; then ubuntu=/etc/apt/sources.list; fi
  test -s "$ubuntu"
  apt_opts=(-o "Dir::Etc::sourcelist=$ubuntu" -o "Dir::Etc::sourceparts=$sources" -o Acquire::Retries=3)
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    | gpg --dearmor -o "$sources/pgdg.gpg"
  chmod 0644 "$sources/pgdg.gpg"
  codename="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  echo "deb [signed-by=$sources/pgdg.gpg] https://apt.postgresql.org/pub/repos/apt ${codename}-pgdg main" \
    | tee "$sources/pgdg.list" >/dev/null
  sudo apt-get "${apt_opts[@]}" update -qq
  sudo apt-get "${apt_opts[@]}" install -y -qq "postgresql-client-${ver}"
fi
# PGDG instala en /usr/lib/postgresql/<ver>/bin; lo ponemos primero
# para ganarle al cliente 16 preinstalado del runner.
echo "/usr/lib/postgresql/${ver}/bin" >> "$GITHUB_PATH"

export PATH="/usr/lib/postgresql/${ver}/bin:$PATH"
psql --version
pg_dump --version | grep -E "^pg_dump \(PostgreSQL\) ${ver}\."
pg_restore --version
