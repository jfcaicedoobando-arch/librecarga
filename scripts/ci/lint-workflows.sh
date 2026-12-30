#!/usr/bin/env bash
# Valida workflows dentro del detector de CI; sin un workflow separado.
set -euo pipefail
version=1.7.12
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
base="https://github.com/rhysd/actionlint/releases/download/v${version}"
archive="actionlint_${version}_linux_amd64.tar.gz"
# Verified SHA-256 from official actionlint_1.7.12_checksums.txt release asset.
expected_sha256="8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"
# La API de releases ofrece el mismo archivo si falla la conexión a github.com.
# Ambos caminos deben pasar la misma verificación antes de extraer el binario.
asset_id=384924896
download=(curl --retry 1 --retry-all-errors --connect-timeout 10 --max-time 30 -sSfL -o "$temp/$archive")
# En laboratorios sin salida se valida el mismo archivo precargado con la misma huella.
if [[ -n "${LC_ACTIONLINT_ARCHIVE:-}" ]]; then
  cp -- "$LC_ACTIONLINT_ARCHIVE" "$temp/$archive"
else
  "${download[@]}" "$base/$archive" || \
    "${download[@]}" -H 'Accept: application/octet-stream' "https://api.github.com/repos/rhysd/actionlint/releases/assets/$asset_id"
fi
printf '%s  %s\n' "$expected_sha256" "$temp/$archive" | sha256sum --check -
tar -xzf "$temp/$archive" -C "$temp" actionlint
"$temp/actionlint" -color
