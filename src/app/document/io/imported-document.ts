import { createEditor, type Editor } from '@open-pencil/core'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { loadFont } from '@/app/editor/fonts'
import type { EditorPreparationHandle as DocumentLoadSession } from '@/app/editor/preparation/types'

export interface ApplyImportedOptions {
  /** Prepares the page to open on before the document is put in. */
  prepare?: boolean
  /** The page to open on where the document has it; else it opens on its first. */
  showPage?: string
  /**
   * Puts the document in by calling `swap`, in one task with what the caller checks before and
   * settles after; throwing before `swap` keeps the document the editor has.
   */
  replace?: (swap: () => void) => void
  /** Stores each shader frame drawn for the page once the document is in, by calling `store`. */
  storeFrame?: (store: () => void) => void
}

export async function applyImportedDocument(
  editor: Editor,
  imported: SceneGraph,
  load?: DocumentLoadSession,
  { prepare = true, showPage, replace = (swap) => swap(), storeFrame }: ApplyImportedOptions = {}
) {
  const pages = imported.getPages()
  const shownPage: SceneNode | undefined = pages.find((page) => page.id === showPage) ?? pages.at(0)
  const pageId = shownPage?.id ?? imported.rootId
  if (prepare) {
    const stagingEditor = createEditor({
      graph: imported,
      loadFont,
      skipInitialGraphSetup: true
    })
    try {
      load?.update({ phase: 'populating-page', detail: shownPage?.name ?? null })
      const prepared = await stagingEditor.preparePage(pageId, {
        signal: load?.signal,
        onProgress: (progress) => load?.update(progress)
      })
      load?.signal.throwIfAborted()
      if (!prepared) throw new Error('Imported page preparation was superseded')
    } finally {
      stagingEditor.dispose()
    }
  } else {
    load?.signal.throwIfAborted()
  }

  // The outgoing document's reader worker and archive copies go with it once it is replaced: the
  // tab never returns to that graph, and a large document does not fit in a page twice.
  const outgoing = editor.graph
  try {
    replace(() => {
      editor.replaceGraph(imported, pageId)
      editor.undo.clear()
      editor.clearSelection()
    })
  } finally {
    if (editor.graph !== outgoing) editor.releaseGraphResources(outgoing)
  }
  // The staging editor draws no shader frames: it has no rasterizer, nor a renderer to draw a
  // Shader effect's layer with. This editor has both, and draws those the page has not saved
  // before the loader gives way to it. The document is in by now, so a cancelled load stops the
  // drawing without failing the open; the frames it left are drawn on the next edit or visit. A
  // newer open that has put its own document in owns the tab, so this one fails as cancelled.
  if (prepare)
    await editor
      .drawPageShaderFrames(pageId, {
        signal: load?.signal,
        onProgress: (progress) => load?.update(progress),
        storeFrame
      })
      .catch((error: unknown) => {
        if (!load?.signal.aborted || editor.graph !== imported) throw error
      })
}
