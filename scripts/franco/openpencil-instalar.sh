#!/usr/bin/env bash
# Compila el fork de OpenPencil, reemplaza /Applications/OpenPencil.app y lo abre.
# También deja en ~/.local/bin los comandos openpencil, openpencil-mcp y openpencil-mcp-http de este repo.
# Uso: openpencil-instalar [--solo-compilar]
set -euo pipefail

repo="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/../.." && pwd)"
cd "$repo"
solo_compilar=false
[[ "${1:-}" == "--solo-compilar" ]] && solo_compilar=true

# cargo viene de rustup de Homebrew (keg-only); instala solo la versión de Rust que pide rust-toolchain.toml.
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"

echo "== Dependencias"
bun install --frozen-lockfile

# Firma con el primer certificado "Apple Development" del llavero; si no hay, firma ad hoc.
identity="$(security find-identity -v -p codesigning | sed -n 's/.*"\(Apple Development: [^"]*\)".*/\1/p' | head -n1)"
export APPLE_SIGNING_IDENTITY="${identity:--}"
echo "== Compilando"
# franco.conf.json apaga las actualizaciones automáticas, que pisarían el fork con la versión oficial.
bun run tauri build --config desktop/franco.conf.json --bundles app

app="$repo/target/release/bundle/macos/OpenPencil.app"
[[ -d "$app" ]] || { echo "No encontré $app" >&2; exit 1; }

echo "== Comandos en ~/.local/bin"
mkdir -p "$HOME/.local/bin"
ln -sf "$repo/packages/cli/bin/openpencil.js" "$HOME/.local/bin/openpencil"
ln -sf "$repo/packages/mcp/bin/openpencil-mcp.js" "$HOME/.local/bin/openpencil-mcp"
ln -sf "$repo/packages/mcp/bin/openpencil-mcp-http.js" "$HOME/.local/bin/openpencil-mcp-http"

if $solo_compilar; then
  echo "Compilado en $app (sin instalar)."
  exit 0
fi

echo "== Instalando"
osascript -e 'tell application "OpenPencil" to quit' >/dev/null 2>&1 || true
for _ in $(seq 1 20); do pgrep -x OpenPencil >/dev/null || break; sleep 0.5; done
pkill -x OpenPencil 2>/dev/null || true
rm -rf /Applications/OpenPencil.app
ditto "$app" /Applications/OpenPencil.app
open -a /Applications/OpenPencil.app
echo "Instalado: /Applications/OpenPencil.app ($(git rev-parse --short HEAD), rama $(git branch --show-current))"
