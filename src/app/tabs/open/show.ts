import { createEventHook } from '@vueuse/core'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { errorMessage, isAbortError } from '@open-pencil/std/errors'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import { applyImportedDocument } from '@/app/document/io/imported-document'
import type { EditorPreparationHandle as DocumentLoadSession } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { rememberedDocumentView } from '@/app/recent-files'
import {
  findSavedLayer,
  isLayerOnScreen,
  keepLayerInView,
  presentLayer,
  type PlacedLayer
} from '@/app/tabs/open/layer'
import {
  beginViewPlacement,
  cancelViewPlacement,
  isViewportHidden,
  linkAbortSignals,
  sizedViewKeeper,
  watchViewportHidden
} from '@/app/tabs/open/view-placement'
import {
  activeTab,
  createTab,
  getActiveTabId,
  getTabForStore,
  getTabsSnapshot,
  removeTab,
  switchTab,
  type Tab
} from '@/app/tabs/state'

export interface ShowImportedGraphOptions {
  /**
   * Skips waiting for a visible painted frame when the viewport is hidden or zero-sized (or
   * becomes so mid-open): the page is still prepared and committed so automation can work on it
   * immediately, and viewport fitting runs once the canvas is ready.
   */
  skipPresentationWhenHidden?: boolean
  /**
   * The layer to open on: its page is shown with the layer selected and fitted in the canvas. An
   * ID the document lacks is ignored.
   */
  node?: string
}

/**
 * A tab a document opens in: a new one, or an untouched empty design in front; never Home. A
 * restored copy is not untouched, though it has no history or source, and may still be on its way
 * to a server. `from` is the tab in front when the open began, which comes back to the front if
 * the open fails.
 */
export type OpeningTab = { store: EditorStore; created: boolean; from: Tab | undefined }

/** The tab a document opens in: the untouched empty design in front, or a new one. */
export function reusableTabStore(): OpeningTab {
  const current = activeTab.value
  const source = current?.store.getSourceIdentity()
  const isUntouched =
    current?.kind === 'document' &&
    current.store.state.documentName === 'Untitled' &&
    !current.store.undo.canUndo &&
    !current.store.hasUnsavedChanges() &&
    current.store.getStorageBinding() === null &&
    source?.path === null &&
    source.handle === null
  if (current && isUntouched) return { store: current.store, created: false, from: current }
  return { store: createTab().store, created: true, from: current }
}

/**
 * After a document failed to open, a tab opened for it closes and the tab in front before it, such
 * as Home, comes back; an empty design it reused stays. `keepRecovery` leaves the recovery copy,
 * as a failed restore must: that copy is the work being restored.
 */
export async function releaseOpeningTab(
  opening: OpeningTab,
  { keepRecovery = false }: { keepRecovery?: boolean } = {}
): Promise<void> {
  if (!opening.created) return
  const tab = getTabForStore(opening.store)
  if (!tab) return
  // The tab goes even when the recovery copy stays behind, which the next start offers again;
  // the open's own error is the one to report.
  if (!keepRecovery) await discardFailedRecovery(tab.store)
  const wasActive = getActiveTabId() === tab.id
  removeTab(tab)
  if (wasActive && opening.from && getTabsSnapshot().includes(opening.from)) {
    switchTab(opening.from.id)
  }
}

async function discardFailedRecovery(store: EditorStore): Promise<void> {
  await store.discardRecovery().catch((error: unknown) => {
    console.warn(
      '[Tabs] Failed to discard the recovery copy of a document that failed to open',
      error
    )
  })
}

const documentReplaced = createEventHook<EditorStore>()

/**
 * Hears a tab's store take another document, as when opening a file reuses an untouched tab,
 * so whatever was kept about the document it showed can be dropped.
 */
export const onTabDocumentReplaced = documentReplaced.on

const documentShown = createEventHook<EditorStore>()

/**
 * Hears a tab show a document it opened, once it is in, bound to where it is stored, and drawn
 * or handed to a page switch that draws it, so what checks a document on opening sees it as the
 * person does.
 */
export const onTabDocumentShown = documentShown.on

async function placePageView(
  store: EditorStore,
  remembered: ReturnType<typeof rememberedDocumentView>,
  signal?: AbortSignal
): Promise<void> {
  if (remembered) {
    await nextShownFrame({ signal })
    store.centerOn(remembered.center.x, remembered.center.y, remembered.zoom)
  } else {
    await store.fitCurrentPageToViewport(signal)
  }
}

/**
 * Keeps the view on the layer the document opened on while the editor takes its size, or places
 * the view an editor still `hidden` could not.
 */
function placeInitialView(
  store: EditorStore,
  layer: PlacedLayer | null,
  remembered: ReturnType<typeof rememberedDocumentView>,
  hidden: boolean
): void {
  const onLayer = layer !== null && isLayerOnScreen(store, layer)
  if (!onLayer && !hidden) return
  const placement = beginViewPlacement(store)
  placement.unplaced = hidden
  if (onLayer) {
    keepLayerInView(store, layer, placement)
    return
  }
  placement.keepPlaced(
    sizedViewKeeper(store, () => {
      if (remembered) store.centerOn(remembered.center.x, remembered.center.y, remembered.zoom)
      else store.zoomToFit()
    })
  )
}

/** The page a document opens on: its `layer`'s, the one it was left on, or its first. */
function initialPageId(
  store: EditorStore,
  layer: PlacedLayer | null,
  remembered: ReturnType<typeof rememberedDocumentView>
): string {
  return (
    layer?.pageId ?? remembered?.pageId ?? store.graph.getPages().at(0)?.id ?? store.graph.rootId
  )
}

async function openInitialPage(
  store: EditorStore,
  load: DocumentLoadSession | undefined,
  { skipPresentationWhenHidden = false, node }: ShowImportedGraphOptions
): Promise<void> {
  const hideAbort = skipPresentationWhenHidden ? new AbortController() : undefined
  const stopWatchingHidden = hideAbort ? watchViewportHidden(() => hideAbort.abort()) : undefined
  const presentationSignal = linkAbortSignals(load?.signal, hideAbort?.signal)
  try {
    load?.signal.throwIfAborted()
    if (hideAbort && isViewportHidden()) hideAbort.abort()
    // A document opens where it was left; a new one on its first page, fitted.
    const remembered = rememberedDocumentView(store)
    const layer = node === undefined ? null : await findSavedLayer(store, node)
    load?.signal.throwIfAborted()
    const pageId = initialPageId(store, layer, remembered)
    load?.update({ phase: 'populating-page', detail: store.graph.getNode(pageId)?.name ?? null })
    // The view is placed before the first frame counts as shown, so the loader gives way to the
    // page drawn where it opens rather than one that then moves and fills in.
    await store.switchPage(pageId, {
      preparation: load,
      skipPresentationSignal: hideAbort?.signal,
      beforePresentation: () =>
        layer && isLayerOnScreen(store, layer)
          ? presentLayer(store, layer, presentationSignal.signal)
          : placePageView(store, remembered, presentationSignal.signal)
    })
    load?.signal.throwIfAborted()
    const hidden = hideAbort?.signal.aborted === true
    if (layer || hidden) placeInitialView(store, layer, remembered, hidden)
  } finally {
    stopWatchingHidden?.()
    presentationSignal.dispose()
  }
}

export async function showImportedGraph(
  store: EditorStore,
  graph: SceneGraph,
  prepare?: () => void | Promise<void>,
  load?: DocumentLoadSession,
  options: ShowImportedGraphOptions = {}
): Promise<void> {
  load?.update({ phase: 'materializing', detail: store.state.documentName })
  // The page this tab will show is prepared by switchPage below. Preparing the first page in a
  // staging editor would load its fonts twice, and an inactive Cover page stays lazy until used.
  await applyImportedDocument(store, graph, load, { prepare: false })
  cancelViewPlacement(store)
  void documentReplaced.trigger(store)
  load?.signal.throwIfAborted()
  await prepare?.()
  try {
    await openInitialPage(store, load, options)
  } catch (error) {
    // The document and its source are already in the tab. The new page switch now presents it.
    if (load?.supersededBy !== 'page-switch' || !isAbortError(error)) throw error
  }
  void documentShown.trigger(store)
}

/** Reports a failed open on its preparation, unless the open was cancelled. */
export function failPreparation(
  load: DocumentLoadSession,
  code: 'read-failed' | 'decode-failed',
  error: unknown
): void {
  if (load.signal.aborted) return
  load.fail({
    code,
    message: errorMessage(error),
    retryable: true
  })
}
