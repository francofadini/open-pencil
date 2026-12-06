import { resolveEditorProfile } from '@open-pencil/core'
import { BUILTIN_IO_FORMATS, IORegistry, type ExportTarget } from '@open-pencil/core/io'

import { getExportBytes } from '@/app/document/export/files'
import { downloadBlob } from '@/app/document/io/browser'
import type { EditorStore } from '@/app/editor/session'

/** The formats cowork's download menu offers, in its order. */
export const COWORK_EXPORT_FORMATS = ['png', 'jpg', 'pdf', 'svg'] as const
export type CoworkExportFormat = (typeof COWORK_EXPORT_FORMATS)[number]

/** How much larger than the design a picture is, for sharp sharing on any screen. */
const PICTURE_SCALE = 2

const io = new IORegistry(BUILTIN_IO_FORMATS)

/**
 * What a download takes: the selection when there is one, else the page on screen. A
 * presentation's PDF is every slide, whatever is selected.
 */
export function coworkExportTarget(store: EditorStore, format: CoworkExportFormat): ExportTarget {
  if (format === 'pdf' && resolveEditorProfile(store.state).filmstrip) return { scope: 'document' }
  const selected = [...store.state.selectedIds]
  if (selected.length > 0) return { scope: 'selection', nodeIds: selected }
  return { scope: 'page', pageId: store.state.currentPageId }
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
 * Downloads what the person looks at in `format` with the editor's own exporters: pictures at
 * twice their size. It is a plain download, not a save dialog, which a framed editor cannot open.
 */
export async function exportCurrentPage(
  store: EditorStore,
  format: CoworkExportFormat
): Promise<void> {
  const renderer = store.renderer
  if (!renderer) throw new Error('The canvas has not drawn yet')
  const target = coworkExportTarget(store, format)
  const raster = format === 'png' || format === 'jpg'
  const result = await io.exportContent(
    format,
    { graph: store.graph, target },
    raster ? { scale: PICTURE_SCALE } : undefined,
    { canvasKit: renderer.ck, renderer }
  )
  downloadBlob(
    getExportBytes(result.data),
    `${exportName(store, target)}.${result.extension}`,
    result.mimeType
  )
}
