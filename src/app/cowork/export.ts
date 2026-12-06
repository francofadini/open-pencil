import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'

import { downloadBlob } from '@/app/document/io/browser'
import type { EditorStore } from '@/app/editor/session'

/** How much larger than the design the exported picture is, for sharp sharing on any screen. */
const EXPORT_SCALE = 2

/**
 * Downloads what the person looks at as a PNG at twice its size: the selection when there is
 * one, else everything on the page. It is a plain download, not a save dialog, which a framed
 * editor cannot open.
 */
export function exportCurrentPage(store: EditorStore): void {
  const renderer = store.renderer
  if (!renderer) throw new Error('The canvas has not drawn yet')
  const pageId = store.state.currentPageId
  const page = store.graph.getNode(pageId)
  const selected = [...store.state.selectedIds]
  const nodeIds = selected.length > 0 ? selected : (page?.childIds ?? [])
  if (nodeIds.length === 0) throw new Error('Nothing to export')
  const bytes = renderNodesToImage(renderer.ck, renderer, store.graph, pageId, nodeIds, {
    scale: EXPORT_SCALE,
    format: 'PNG'
  })
  if (!bytes) throw new Error('The picture could not be drawn')
  const single = selected.length === 1 ? store.graph.getNode(selected[0])?.name : undefined
  const name = (single ?? store.state.documentName) || page?.name || 'design'
  downloadBlob(bytes, `${name.replace(/[\\/:*?"<>|]/g, '-')}.png`, 'image/png')
}
