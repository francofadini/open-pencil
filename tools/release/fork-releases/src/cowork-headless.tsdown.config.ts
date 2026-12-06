// cowork's headless OpenPencil (`packages/cli/src/cowork/headless.ts`) as one ES module with
// every dependency inside, run with Node 22 or later or Electron as Node, beside the bridge and
// the WebAssembly files and fonts it loads. Built by `scripts/franco/cowork-release.sh`.
import { resolve } from 'node:path'

import { defineConfig, type Rolldown } from 'tsdown'

import { inlineRequiredJson } from './cowork-bridge.tsdown.config.ts'

const root = resolve(import.meta.dirname, '../../../..')

/**
 * Core finds CanvasKit's `.wasm` and its own fonts beside their packages, which a bundle run
 * where nothing is installed does not have: they are read beside the bundle instead, CanvasKit's
 * files in its folder and Core's fonts under `core/assets/`.
 */
const besideTheBundle: Rolldown.Plugin = {
  name: 'cowork:beside-the-bundle',
  transform: {
    filter: { code: 'import.meta.resolve(' },
    handler(code) {
      const rewritten = code
        .replaceAll(
          /import\.meta\.resolve\((['"`])@open-pencil\/canvaskit\1\)/g,
          "new URL('./canvaskit.js', import.meta.url).href"
        )
        .replaceAll(
          /import\.meta\.resolve\((['"`])@open-pencil\/core\/package\.json\1\)/g,
          "new URL('./core/package.json', import.meta.url).href"
        )
      return rewritten === code ? null : rewritten
    }
  }
}

export default defineConfig({
  entry: { 'openpencil-headless': resolve(root, 'packages/cli/src/cowork/main.ts') },
  inputOptions: { resolve: { conditionNames: ['node', 'import', 'default'] } },
  tsconfig: false,
  outDir: resolve(root, 'dist-cowork-headless'),
  format: 'esm',
  platform: 'node',
  target: 'node22',
  fixedExtension: true,
  dts: false,
  clean: true,
  hash: false,
  minify: true,
  noExternal: [/.*/],
  plugins: [inlineRequiredJson, besideTheBundle],
  outputOptions: {
    codeSplitting: false,
    banner:
      "import { createRequire as __coworkCreateRequire } from 'node:module';\n" +
      'const require = __coworkCreateRequire(import.meta.url);'
  }
})
