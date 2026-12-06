// cowork keeps each project's Brand Kit as a file of its own and publishes it as an editor
// library every time the file is saved and every time the editor starts, so the editor's copy,
// which lives in the browser's storage, never falls behind the file.
import { createEventHook } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import { shallowRef } from 'vue'

import { readFigFile } from '@open-pencil/core/io/formats/fig'
import { fittedLayerRenderer, renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import {
  ensureLibraryAssetKeys,
  isLibraryComponentAsset,
  LIBRARY_THUMBNAIL_SIZE,
  publishableLibraryAssets,
  type LibraryThumbnailRenderer
} from '@open-pencil/core/library'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { colorToHex } from '@open-pencil/scene-graph/color'
import { getSharedStyles } from '@open-pencil/scene-graph/shared-styles'

import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { useLibraryService } from '@/app/libraries'

export type BrandKitColor = { name: string; hex: string }
export type BrandKitText = { name: string; fontFamily: string; fontSize: number }

/** What the Brand Kit tab shows of the library besides its components. */
export interface BrandKitSummary {
  colors: BrandKitColor[]
  texts: BrandKitText[]
  /**
   * Every font family the kit uses: its text styles' and then its text layers', these from the
   * one set largest, so without text styles the first is the titles' and the second the text's.
   */
  fonts: string[]
}

export interface PublishedBrandKit extends BrandKitSummary {
  libraryId: string
  revisionId: string
  name: string
}

/** The Brand Kit published last, or null until cowork publishes one. */
export const brandKit = shallowRef<PublishedBrandKit | null>(null)

const brandKitFileAsked = createEventHook<null>()
/** Asks cowork to open the Brand Kit's own file, which it keeps. */
export const askForBrandKitFile = () => brandKitFileAsked.trigger(null)
/** Hears the person ask for the Brand Kit's file; returns a function that stops. */
export function onBrandKitFileAsked(listener: () => void): () => void {
  return brandKitFileAsked.on(listener).off
}

/** The most swatches the tab lists, so a large palette does not bury the rest. */
const MAX_COLORS = 32

/**
 * The Brand Kit's colors, from its color styles and then its color variables in their default
 * mode, its text styles, each by name, and the font families it uses.
 */
export function brandKitSummary(graph: SceneGraph): BrandKitSummary {
  const colors: BrandKitColor[] = []
  for (const style of getSharedStyles(graph, 'fill')) {
    const solid = graph.getNode(style.nodeId)?.fills.find((fill) => fill.type === 'SOLID')
    if (solid) colors.push({ name: style.name, hex: colorToHex(solid.color) })
  }
  for (const variable of graph.getVariablesByType('COLOR')) {
    const color = graph.resolveColorVariable(variable.id)
    if (color) colors.push({ name: variable.name, hex: colorToHex(color) })
  }
  const texts = getSharedStyles(graph, 'text').flatMap((style) => {
    const node = graph.getNode(style.nodeId)
    return node ? [{ name: style.name, fontFamily: node.fontFamily, fontSize: node.fontSize }] : []
  })
  // A kit drawn without text styles shows its fonts in its text layers, run by run, the family
  // set largest first, as the one for titles.
  const largest = new Map<string, number>()
  const note = (family: string | undefined, size: number) => {
    if (family?.trim()) largest.set(family, Math.max(largest.get(family) ?? 0, size))
  }
  for (const node of graph.getAllNodes()) {
    if (node.type !== 'TEXT' || node.sharedStyleType || node.internalOnly) continue
    note(node.fontFamily, node.fontSize)
    for (const run of node.styleRuns)
      note(run.style.fontFamily, run.style.fontSize ?? node.fontSize)
  }
  const bySize = [...largest].sort((a, b) => b[1] - a[1]).map(([family]) => family)
  return { colors, texts, fonts: uniq([...texts.map((text) => text.fontFamily), ...bySize]) }
}

/** What cowork draws on its Brand Kit card: a few swatches and how much the kit holds. */
export interface BrandKitCard {
  colors: string[]
  colorCount: number
  fonts: string[]
  fontCount: number
  componentCount: number
  hasLogo: boolean
}

/** The most swatches the card shows. */
const CARD_COLORS = 6
/** Names that mark a logo, such as "Logo" or "logo-dark". */
export const LOGO_NAME = /\blogo/i

/** The card for the Brand Kit in `graph`, which publishes `componentCount` components. */
export function brandKitCard(graph: SceneGraph, componentCount: number): BrandKitCard {
  const { colors, fonts } = brandKitSummary(graph)
  let hasLogo = false
  for (const node of graph.getAllNodes()) {
    if (LOGO_NAME.test(node.name)) {
      hasLogo = true
      break
    }
  }
  return {
    colors: colors.slice(0, CARD_COLORS).map((color) => color.hex),
    colorCount: colors.length,
    fonts,
    fontCount: fonts.length,
    componentCount,
    hasLogo
  }
}

/** Draws the published components with an open editor's renderer, once one has drawn. */
function thumbnailRenderer(editor: EditorStore | null): LibraryThumbnailRenderer | undefined {
  const renderer = editor?.renderer
  if (!renderer) return undefined
  return fittedLayerRenderer(
    (graph, pageId, nodeIds, { scale }) =>
      renderNodesToImage(renderer.ck, renderer, graph, pageId, nodeIds, { scale, format: 'PNG' }),
    LIBRARY_THUMBNAIL_SIZE
  )
}

/**
 * Publishes `file` as the library `libraryId`, a new revision after the one before, and enables
 * it in `documents`. The tab shows it from then on.
 */
export async function publishBrandKit(
  { file, libraryId, name }: { file: File; libraryId: string; name: string },
  documents: readonly EditorStore[]
): Promise<PublishedBrandKit & { card: BrandKitCard }> {
  const graph = await readFigFile(file, { populate: 'all' })
  // Components the file never published get keys from their names, as the Publish dialog gives.
  ensureLibraryAssetKeys(graph)
  const service = useLibraryService()
  const latest = (await service.listLibraries()).find((entry) => entry.libraryId === libraryId)
  const assets = publishableLibraryAssets(graph)
  const revision = await service.publish({
    libraryId,
    name,
    graph,
    assetIds: assets.map((asset) => asset.sourceId),
    previousRevisionId: latest?.latestRevisionId ?? null,
    renderThumbnail: thumbnailRenderer(getActiveEditorStoreOrNull())
  })
  const { colors, texts, fonts } = brandKitSummary(graph)
  const published = {
    libraryId,
    revisionId: revision.manifest.revisionId,
    name,
    colors: colors.slice(0, MAX_COLORS),
    texts,
    fonts
  }
  brandKit.value = published
  for (const document of documents) await enableBrandKit(document)
  // Enabling reads each document's libraries in turn; the panels follow the one in front.
  const active = getActiveEditorStoreOrNull()
  if (active) await service.refresh(active)
  return {
    ...published,
    card: brandKitCard(graph, assets.filter(isLibraryComponentAsset).length)
  }
}

/** Enables the published Brand Kit in `document`, unless it already uses that revision. */
export async function enableBrandKit(document: EditorStore): Promise<void> {
  const published = brandKit.value
  if (!published) return
  const binding = document.graph.enabledLibraries.get(published.libraryId)
  if (binding?.enabled && binding.revisionId === published.revisionId) return
  await useLibraryService().enable(document, published.libraryId, published.revisionId)
}
