// The OpenPencil MCP server as cowork ships it: one ES module with every dependency inside, run
// with plain Node 22 or later, or Electron as Node (`ELECTRON_RUN_AS_NODE=1`), beside the editor
// cowork serves and the WebAssembly files it loads. Built by `scripts/franco/cowork-release.sh`.
import { resolve } from 'node:path'

import { defineConfig, type Rolldown } from 'tsdown'

const root = resolve(import.meta.dirname, '../../../..')

const JSON_REQUIRE = /\brequire\((['"])([^'"]+\.json)\1\)/g

/**
 * Some dependencies, such as css-tree, read JSON with `createRequire(import.meta.url)`, which looks
 * for the file beside the bundle at run time; reading it with an import puts it inside instead.
 */
export const inlineRequiredJson: Rolldown.Plugin = {
  name: 'cowork:inline-required-json',
  transform: {
    filter: { code: 'createRequire(import.meta.url)' },
    handler(code) {
      const imports: string[] = []
      const rewritten = code.replace(JSON_REQUIRE, (_match, _quote: string, path: string) => {
        const name = `__coworkJson${imports.length}`
        imports.push(`import ${name} from ${JSON.stringify(path)} with { type: 'json' };`)
        return name
      })
      return imports.length > 0 ? `${imports.join('\n')}\n${rewritten}` : null
    }
  }
}

export default defineConfig({
  // The built packages, as they are published, not their sources (`bun run build:packages`).
  entry: { 'openpencil-mcp-http': resolve(root, 'packages/mcp/dist/index.mjs') },
  inputOptions: { resolve: { conditionNames: ['node', 'import', 'default'] } },
  // The repository's paths point packages at their sources.
  tsconfig: false,
  outDir: resolve(root, 'dist-cowork-bridge'),
  format: 'esm',
  platform: 'node',
  target: 'node22',
  fixedExtension: true,
  dts: false,
  clean: true,
  hash: false,
  minify: true,
  // Everything inside: the bundle runs where nothing is installed.
  noExternal: [/.*/],
  // `ws` speeds itself up with these native modules when they are there, and works without them.
  external: ['bufferutil', 'utf-8-validate'],
  plugins: [inlineRequiredJson],
  outputOptions: {
    codeSplitting: false,
    // Bundled CommonJS dependencies call `require`, which an ES module has to make.
    banner:
      "import { createRequire as __coworkCreateRequire } from 'node:module';\n" +
      'const require = __coworkCreateRequire(import.meta.url);'
  }
})
