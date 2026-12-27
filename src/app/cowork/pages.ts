import { messageStores } from '@open-pencil/vue/i18n'

import type { EmbeddedPages } from '@/app/document/io/embedder'
import type { EditorStore } from '@/app/editor/session'
import { cancelViewPlacement, isViewportHidden } from '@/app/tabs/open/view-placement'

/** A page's name in the screen's language from its number, such as "Página 2". */
export function localizedPageName(number: number): string {
  return messageStores.pages.get().pageName({ number })
}

/** The document's pages for the app's own list; null while the document or its page is on its way. */
export function coworkPagesOf(store: EditorStore): EmbeddedPages | null {
  const { currentPageId, preparation, sceneVersion } = store.state
  if (preparation?.kind === 'document-open' || preparation?.kind === 'document-reload') return null
  // The graph itself is not reactive: this version advances with every change to it.
  void sceneVersion
  const pages = store.graph.getPages().map(({ id, name }) => ({ id, name }))
  // Deleting the page on screen leaves none on it until the next one opens.
  return pages.some(({ id }) => id === currentPageId) ? { pages, current: currentPageId } : null
}

/** Shows the page `id` fitted; false when the document has no such page. */
export async function showCoworkPage(store: EditorStore, id: string): Promise<boolean> {
  if (!store.graph.getPages().some((page) => page.id === id)) return false
  // A layer the document was opened on and still waits to be shown gives way to the page.
  cancelViewPlacement(store)
  if (store.state.currentPageId === id) {
    store.zoomToFit()
    return true
  }
  await store.switchPage(id, {
    skipPresentationWait: isViewportHidden(),
    beforePresentation: async () => store.zoomToFit()
  })
  return true
}
