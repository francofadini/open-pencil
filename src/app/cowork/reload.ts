import { watch } from 'vue'

import { stagedSlide } from '@open-pencil/core'
import { stopFigReaderWorker } from '@open-pencil/core/io/formats/fig'
import { OPEN_INTERRUPTED, UNSAVED_EDITS } from '@open-pencil/embed'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import { slideRows } from '@open-pencil/scene-graph/slides'
import { errorMessage } from '@open-pencil/std/errors'

import { keepDockedView } from '@/app/cowork/docked-view'
import { readFigDocument } from '@/app/document/io/fig'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import type { EditorStore } from '@/app/editor/session'

/** Ends what the person is in the middle of, which would go on in the document put in its place. */
function endEdits(store: EditorStore): void {
  store.cancelGesture()
  if (store.state.editingTextId) store.commitTextEdit()
}

/**
 * Puts `imported` in by calling `swap`, which opens a presentation on its first slide: the slide
 * on the stage goes back there, seen as it was wherever the newer deck has it. One the deck lacks
 * leaves the first, fitted.
 */
function swapKeepingSlide(store: EditorStore, imported: SceneGraph, swap: () => void): void {
  const before = stagedSlide(store.graph, store.state)
  const after = slideRows(imported, store.state.currentPageId)
    .flat()
    .find(({ id }) => id === before?.id)
  if (!before || !after) {
    swap()
    return
  }
  const from = getAxisAlignedWorldBounds(before, store.graph)
  const to = getAxisAlignedWorldBounds(after, imported)
  keepDockedView(store, () => {
    swap()
    store.focusSlide(after.id)
    return { x: to.x - from.x, y: to.y - from.y }
  })
}

/**
 * Shows `file`, a newer version of the open document, in its place: the page on screen, or the
 * slide, the zoom, and the position stay, and a page or slide the new version lacks gives way to
 * its first, fitted. Resolves only once the document is that file. Edits not saved yet are kept
 * instead, also those made while the file is read, and it rejects with `UNSAVED_EDITS`; with `OPEN_INTERRUPTED` when a later call,
 * a page switch, or closing the document stopped it. An edit made once the file is in is unsaved.
 * `hasEdits` says whether there are edits to keep, when not every unsaved one is.
 * With `discard` the file is taken over those edits, which are gone once it is in; a file that
 * cannot be read still leaves them. Either way, once the file goes in, a text still open is closed
 * and a drag in progress is put back, so neither goes on in it.
 */
export async function reloadCoworkDocument(
  store: EditorStore,
  file: File,
  {
    discard = false,
    hasEdits = store.hasUnsavedChanges
  }: { discard?: boolean; hasEdits?: () => boolean } = {}
): Promise<void> {
  const mustKeep = () => !discard && hasEdits()
  if (mustKeep()) throw new Error(UNSAVED_EDITS)
  const load = store.preparationController.begin({
    kind: 'document-reload',
    subject: store.state.documentName
  })
  const outgoing = store.graph
  const kept = { edits: false }
  const keepEdits = () => {
    kept.edits = true
    load.cancel()
  }
  const stopWatchingEdits = watch(mustKeep, (edited) => {
    if (edited && store.graph === outgoing) keepEdits()
  })
  try {
    // A large document does not fit in a page twice, so the open one's reader stops first.
    stopFigReaderWorker(outgoing)
    const imported = await readFigDocument(file, load.signal)
    load.signal.throwIfAborted()
    const pageId = store.state.currentPageId
    await applyImportedDocument(store, imported, load, {
      showPage: pageId,
      replace(swap) {
        // The watcher hears an edit a moment later, which may be after this.
        if (mustKeep()) keepEdits()
        load.signal.throwIfAborted()
        // What is kept has been refused above, so this drops nothing that had to stay.
        endEdits(store)
        swapKeepingSlide(store, imported, swap)
        // Saved as read, before its shader frames are drawn: an edit made while they are is not
        // in the file.
        store.markDocumentSaved()
        if (store.state.currentPageId !== pageId) store.zoomToFit()
      },
      // The frames follow from what the file says, so storing them is no edit.
      storeFrame: store.adoptChanges
    })
    store.requestRender()
    load.complete()
  } catch (error) {
    if (kept.edits) throw new Error(UNSAVED_EDITS, { cause: error })
    if (load.signal.aborted) throw new Error(OPEN_INTERRUPTED, { cause: error })
    load.fail({ code: 'decode-failed', message: errorMessage(error), retryable: true })
    throw error
  } finally {
    stopWatchingEdits()
  }
}
