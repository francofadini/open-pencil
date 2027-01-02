import { slideRows } from '@open-pencil/scene-graph/slides'
import { messageStores } from '@open-pencil/vue/i18n'

import type { EmbeddedPages } from '@/app/document/io/embedder'
import type { EditorStore } from '@/app/editor/session'
import { cancelViewPlacement, isViewportHidden } from '@/app/tabs/open/view-placement'

/** A page's name in the screen's language from its number, such as "Página 2". */
export function localizedPageName(number: number): string {
  return messageStores.pages.get().pageName({ number })
}

/** Every slide of the presentation on screen, in the deck's order, also those presenting skips. */
function slidesOf(store: EditorStore) {
  return slideRows(store.graph, store.state.currentPageId).flat()
}

/**
 * The document's pages, or a presentation's slides, for the app's own list; null while the
 * document or its page is on its way.
 */
export function coworkPagesOf(store: EditorStore): EmbeddedPages | null {
  const { currentPageId, documentKind, focusedSlideId, preparation, sceneVersion } = store.state
  if (preparation?.kind === 'document-open' || preparation?.kind === 'document-reload') return null
  // The graph itself is not reactive: this version advances with every change to it.
  void sceneVersion
  if (documentKind === 'slides') {
    const slides = slidesOf(store).map(({ id, name }) => ({ id, name }))
    const shown = slides.find(({ id }) => id === focusedSlideId) ?? slides.at(0)
    return { pages: slides, current: shown?.id ?? '', kind: 'slides' }
  }
  const pages = store.graph.getPages().map(({ id, name }) => ({ id, name }))
  // Deleting the page on screen leaves none on it until the next one opens.
  return pages.some(({ id }) => id === currentPageId)
    ? { pages, current: currentPageId, kind: 'pages' }
    : null
}

/** Puts the slide `id` on the stage, fitted; false when the presentation has no such slide. */
function showSlide(store: EditorStore, id: string): boolean {
  if (!slidesOf(store).some((slide) => slide.id === id)) return false
  cancelViewPlacement(store)
  if (store.state.focusedSlideId === id) {
    store.zoomToFit()
    return true
  }
  // As on another page, nothing stays selected, so a download takes the slide now on screen.
  store.clearSelection()
  store.focusSlide(id)
  return true
}

/**
 * Shows the page `id`, or in a presentation the slide `id`, fitted; false when the document has no
 * such page or slide.
 */
export async function showCoworkPage(store: EditorStore, id: string): Promise<boolean> {
  if (store.state.documentKind === 'slides') return showSlide(store, id)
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
