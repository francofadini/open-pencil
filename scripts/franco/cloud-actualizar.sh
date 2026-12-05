#!/usr/bin/env bash
# Rearma la imagen del servidor OpenPencil Cloud desde este fork (openpencil-cloud:franco) y
# reinicia el servicio `openpencil` (y SeaweedFS, que usa su red) del servidor de prueba en
# .franco/cloud/. Los datos viven en volúmenes de Docker y no se tocan: nunca `down -v`.
# Uso: scripts/franco/cloud-actualizar.sh
set -euo pipefail

repo="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
cloud="$repo/.franco/cloud"
url="https://macmini-de-franco.tail5127b2.ts.net:8790/ready"

[[ -f "$cloud/compose.yml" && -f "$cloud/.env" ]] || {
  echo "Falta la configuración del servidor en $cloud (compose.yml y .env)." >&2
  exit 1
}

cd "$repo"
# El módulo WebAssembly del motor HTML va en la imagen ya compilado; se compila si falta.
if [[ ! -f packages/html-engine/wasm/html-engine.wasm ]]; then
  PATH="/opt/homebrew/opt/rustup/bin:$PATH" bun run --filter @open-pencil/html-engine build:wasm
fi

echo "Compilando la imagen openpencil-cloud:franco ($(git rev-parse --short HEAD))..."
# El Dockerfile oficial con dos cambios: más memoria para Node (el build de @open-pencil/cloud se
# queda sin memoria con la de fábrica) y .franco/ fuera del contexto, que guarda los secretos.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sed 's#^WORKDIR /src$#ENV NODE_OPTIONS=--max-old-space-size=8192\
WORKDIR /src#' packages/cloud/deploy/Dockerfile >"$tmp/Dockerfile"
{ cat packages/cloud/deploy/Dockerfile.dockerignore; echo ".franco"; } >"$tmp/Dockerfile.dockerignore"
docker build -f "$tmp/Dockerfile" -t openpencil-cloud:franco .

cd "$cloud"
docker compose --env-file .env up -d openpencil
# SeaweedFS usa la red del contenedor de openpencil (network_mode: service:openpencil): al
# recrearse openpencil queda sin red, así que se recrea también. Sus datos están en el volumen.
docker compose --env-file .env up -d --force-recreate --no-deps seaweedfs

echo "Esperando a que responda $url ..."
for _ in $(seq 1 60); do
  if [[ "$(curl -s -o /dev/null -w '%{http_code}' "$url")" == "200" ]]; then
    echo "Listo: el servidor responde."
    exit 0
  fi
  sleep 2
done
echo "El servidor no respondió a tiempo. Mirá: docker compose logs openpencil (en $cloud)" >&2
exit 1
