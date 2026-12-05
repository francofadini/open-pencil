#!/usr/bin/env bash
# Pone la rama franco al día con el OpenPencil oficial (upstream/master) con un merge, nunca rebase.
# Antes deja una rama de respaldo. Si hay conflictos, para y los lista.
# Uso: openpencil-sync-upstream
set -euo pipefail

repo="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
cd "$repo"

[[ "$(git branch --show-current)" == "franco" ]] || { echo "Cambiá a la rama franco primero." >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Hay cambios sin commitear; guardalos antes." >&2; exit 1; }

respaldo="respaldo/franco-$(date +%Y%m%d-%H%M)"
git branch "$respaldo"
echo "Respaldo: $respaldo"

git fetch upstream --tags
antes="$(git rev-parse HEAD)"
if ! git merge --no-edit upstream/master; then
  echo "Conflictos (si el original ya resolvió algo propio, quedarse con lo suyo):" >&2
  git diff --name-only --diff-filter=U >&2
  exit 1
fi
echo "Al día con upstream/master ($(git rev-parse --short upstream/master)). Commits nuevos: $(git rev-list --count "$antes"..HEAD)"
echo "Siguiente: git push origin franco && openpencil-instalar"
