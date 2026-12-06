#!/usr/bin/env bash
# Builds what cowork ships of OpenPencil into openpencil-cowork.tar.gz at the repository root:
#   editor/          the editor for /canvas-editor/ (vite build --mode cowork, without Cloud)
#   bridge/          openpencil-mcp-http.mjs with every dependency inside, and the .wasm it loads;
#                    openpencil-headless.mjs (designs read and drawn without the editor) and the
#                    fonts it loads, in core/assets/
#   COWORK-EMBED.md  the embed messages and the bridge's environment
#   VERSION          the commit it was built from
# Usage: scripts/franco/cowork-release.sh [--skip-packages]
#   --skip-packages  reuse packages/*/dist from an earlier `bun run build:packages`
set -euo pipefail

repo="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$repo"
# cargo comes from Homebrew's rustup (keg-only), for the html-engine WebAssembly.
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"

if [[ "${1:-}" != "--skip-packages" ]]; then
  bun run build:packages
fi

VITE_OPENPENCIL_CLOUD=off bunx vite build --mode cowork
bunx tsdown --config tools/release/fork-releases/src/cowork-bridge.tsdown.config.ts
bunx tsdown --config tools/release/fork-releases/src/cowork-headless.tsdown.config.ts

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp -R dist-cowork "$stage/editor"
mkdir "$stage/bridge"
cp dist-cowork-bridge/openpencil-mcp-http.mjs "$stage/bridge/"
cp packages/taffy/dist/taffy.wasm packages/canvaskit/dist/canvaskit.wasm \
  node_modules/harfbuzzjs/dist/harfbuzz.wasm "$stage/bridge/"
cp dist-cowork-headless/openpencil-headless.mjs "$stage/bridge/"
mkdir -p "$stage/bridge/core/assets"
cp packages/core/assets/*.ttf packages/core/assets/*.woff2 packages/core/assets/*.txt \
  "$stage/bridge/core/assets/"
cp scripts/franco/COWORK-EMBED.md "$stage/"
dirty=""
git diff --quiet HEAD || dirty="-dirty"
echo "$(git rev-parse HEAD)${dirty}" > "$stage/VERSION"

tar -C "$stage" -czf openpencil-cowork.tar.gz editor bridge COWORK-EMBED.md VERSION
shasum -a 256 openpencil-cowork.tar.gz
du -h openpencil-cowork.tar.gz
