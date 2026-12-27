import { watch } from 'vue'

import { stopFigReaderWorker } from '@open-pencil/core/io/formats/fig'
import { errorMessage } from '@open-pencil/std/errors'

import { readFigDocument } from '@/app/document/io/fig'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import type { EditorStore } from '@/app/editor/session'

/**
 * Shows `file`, a newer version of the open document, in its place: the page on screen, the zoom,
 * and the position stay, and a page the new version lacks gives way to its first, fitted. Edits
 * not saved yet are kept instead, also those made while the file is read, as when a file changes
 * on disk; a later call takes over from one still reading.
 */
export async function reloadCoworkDocument(store: EditorStore, file: File): Promise<void> {
  if (store.hasUnsavedChanges()) return
  const load = store.preparationController.begin({
    kind: 'document-reload',
    subject: store.state.documentName
  })
  const outgoing = store.graph
  const stopWatchingEdits = watch(
    () => store.hasUnsavedChanges(),
    (edited) => {
      if (edited && store.graph === outgoing) load.cancel()
    }
  )
  try {
    // A large document does not fit in a page twice, so the open one's reader stops first.
    stopFigReaderWorker(outgoing)
    const imported = await readFigDocument(file, load.signal)
    load.signal.throwIfAborted()
    const pageId = store.state.currentPageId
    await applyImportedDocument(store, imported, load, { showPage: pageId })
    store.markDocumentSaved()
    if (store.state.currentPageId !== pageId) store.zoomToFit()
    store.requestRender()
    load.complete()
  } catch (error) {
    if (load.signal.aborted) return
    load.fail({ code: 'decode-failed', message: errorMessage(error), retryable: true })
    throw error
  } finally {
    stopWatchingEdits()
  }
}
