import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import type { Plugin, ResolvedConfig } from 'vite'

const COWORK_SVG_TARGETS = [
  'app-icon.svg',
  'favicon.svg',
  'mark.svg',
  'mark-dark.svg',
  'mark-micro.svg',
  'mark-micro-dark.svg',
  'mark-mono.svg',
  'mark-mono-dark.svg'
] as const

/**
 * Replaces the upstream OpenPencil title and brand artwork in the `cowork` build output with
 * cowork's official assets, leaving `public/` and every other build mode untouched.
 */
export function coworkBrandPlugin(): Plugin {
  let config: ResolvedConfig | undefined
  return {
    name: 'open-pencil-cowork-brand',
    apply: 'build',
    configResolved(resolved) {
      config = resolved
    },
    transformIndexHtml(html) {
      return html.replace('<title>OpenPencil</title>', '<title>cowork</title>')
    },
    writeBundle() {
      if (!config) return
      const outDir = resolve(config.root, config.build.outDir)
      const brandSourceDir = resolve(config.root, 'src/app/cowork/brand')
      const brandOutDir = resolve(outDir, 'brand')
      mkdirSync(brandOutDir, { recursive: true })

      copyFileSync(resolve(brandSourceDir, 'favicon.ico'), resolve(outDir, 'favicon.ico'))
      copyFileSync(
        resolve(brandSourceDir, 'apple-touch-icon.png'),
        resolve(outDir, 'apple-touch-icon.png')
      )
      copyFileSync(
        resolve(brandSourceDir, 'favicon-96x96.png'),
        resolve(brandOutDir, 'favicon-96x96.png')
      )

      const logoSource = resolve(brandSourceDir, 'logo.svg')
      for (const fileName of COWORK_SVG_TARGETS) {
        copyFileSync(logoSource, resolve(brandOutDir, fileName))
      }
    }
  }
}
