import type { EditorStore } from '@/app/editor/session'

/** How much larger than the design the exported picture is, for sharp sharing on any screen. */
const EXPORT_SCALE = 2

/** Downloads the page in front as a PNG at twice its size, named after the page. */
export async function exportCurrentPage(store: EditorStore): Promise<void> {
  await store.exportTarget({ scope: 'page', pageId: store.state.currentPageId }, 'png', {
    scale: EXPORT_SCALE
  })
}
