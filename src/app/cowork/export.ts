import { BUILTIN_IO_FORMATS, IORegistry, type ExportTarget } from '@open-pencil/core/io'
import { slideRows, slideSettings } from '@open-pencil/scene-graph/slides'

import { getExportBytes } from '@/app/document/export/files'
import { downloadBlob } from '@/app/document/io/browser'
import type { EditorStore } from '@/app/editor/session'

/** The formats cowork's download menu offers, in its order. */
export const COWORK_EXPORT_FORMATS = ['png', 'jpg', 'pdf', 'svg'] as const
export type CoworkExportFormat = (typeof COWORK_EXPORT_FORMATS)[number]

/** How much larger than the design a picture is, for sharp sharing on any screen. */
const PICTURE_SCALE = 2

const io = new IORegistry(BUILTIN_IO_FORMATS)

/** What `coworkExportTarget` reads of the editor: the document and what is on screen. */
export type CoworkExportView = {
  graph: EditorStore['graph']
  state: Pick<EditorStore['state'], 'selectedIds' | 'currentPageId' | 'focusedSlideId'>
}

/**
 * What a download takes: the selection when there is one, else the page on screen. In a
 * presentation the page is its slide grid, so it takes the slide on screen instead, else the
 * first one not skipped, as the file's thumbnail does; and its PDF is every slide, whatever is
 * selected.
 */
export function coworkExportTarget(
  { graph, state }: CoworkExportView,
  format: CoworkExportFormat
): ExportTarget {
  const slides = slideRows(graph, state.currentPageId).flat()
  if (format === 'pdf' && slides.length > 0) return { scope: 'document' }
  const selected = [...state.selectedIds]
  if (selected.length > 0) return { scope: 'selection', nodeIds: selected }
  const slide =
    slides.find((node) => node.id === state.focusedSlideId) ??
    slides.find((node) => !slideSettings(node)?.skipped) ??
    slides.at(0)
  if (slide) return { scope: 'node', nodeId: slide.id }
  return { scope: 'page', pageId: state.currentPageId }
}

/** Whether `target` has anything to draw: an empty page has not; a slide, even blank, has. */
export function coworkExportHasContent(graph: EditorStore['graph'], target: ExportTarget): boolean {
  if (target.scope === 'page') return (graph.getNode(target.pageId)?.childIds.length ?? 0) > 0
  if (target.scope === 'selection') return target.nodeIds.length > 0
  return true
}

function exportName(store: EditorStore, target: ExportTarget): string {
  const single =
    target.scope === 'selection' && target.nodeIds.length === 1
      ? store.graph.getNode(target.nodeIds[0])?.name
      : undefined
  const page = store.graph.getNode(store.state.currentPageId)?.name
  const name = (single ?? store.state.documentName) || page || 'design'
  return name.replace(/[\\/:*?"<>|]/g, '-')
}

/**
 * What the person looks at as a `format` file, made with the editor's own exporters: pictures at
 * twice their size; null when there is nothing to draw. The Download menu and the phone app's
 * share button (`exportAs`) both take it from here.
 */
export async function coworkExportFile(
  store: EditorStore,
  format: CoworkExportFormat
): Promise<File | null> {
  const renderer = store.renderer
  if (!renderer) throw new Error('The canvas has not drawn yet')
  const target = coworkExportTarget(store, format)
  if (!coworkExportHasContent(store.graph, target)) return null
  const raster = format === 'png' || format === 'jpg'
  const result = await io.exportContent(
    format,
    { graph: store.graph, target },
    raster ? { scale: PICTURE_SCALE } : undefined,
    { canvasKit: renderer.ck, renderer }
  )
  return new File(
    [getExportBytes(result.data).slice()],
    `${exportName(store, target)}.${result.extension}`,
    { type: result.mimeType }
  )
}

/**
 * Downloads what the person looks at in `format`; false, with nothing downloaded, when there is
 * nothing to draw. It is a plain download, not a save dialog, which a framed editor cannot open.
 */
export async function exportCurrentPage(
  store: EditorStore,
  format: CoworkExportFormat
): Promise<boolean> {
  const file = await coworkExportFile(store, format)
  if (!file) return false
  downloadBlob(file, file.name, file.type)
  return true
}
