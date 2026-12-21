import { createEventHook } from '@vueuse/core'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { errorMessage, isAbortError } from '@open-pencil/std/errors'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import { fitPageToViewport } from '@/app/document/io/browser'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import type { EditorPreparationHandle as DocumentLoadSession } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { rememberedDocumentView } from '@/app/recent-files'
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

/** Whether the editor window has no visible area (hidden tab or zero-sized embedded frame). */
export function isViewportHidden(): boolean {
  const win = globalThis.window
  if (!win) return false
  if (win.innerWidth === 0 || win.innerHeight === 0) return true
  return globalThis.document?.visibilityState === 'hidden'
}

function watchViewportHidden(onHidden: () => void): () => void {
  const win = globalThis.window
  if (!win) return () => undefined
  const check = () => {
    if (isViewportHidden()) onHidden()
  }
  const hasWindowListeners = typeof win.addEventListener === 'function'
  const doc = globalThis.document
  const hasDocListeners = typeof doc?.addEventListener === 'function'
  if (hasWindowListeners) win.addEventListener('resize', check)
  if (hasDocListeners) doc.addEventListener('visibilitychange', check)
  return () => {
    if (hasWindowListeners) win.removeEventListener('resize', check)
    if (hasDocListeners) doc.removeEventListener('visibilitychange', check)
  }
}

function linkAbortSignals(
  a?: AbortSignal,
  b?: AbortSignal
): { signal?: AbortSignal; dispose: () => void } {
  if (!a) return { signal: b, dispose: () => undefined }
  if (!b) return { signal: a, dispose: () => undefined }
  const controller = new AbortController()
  const onAbort = () => controller.abort(a.aborted ? a.reason : b.reason)
  if (a.aborted || b.aborted) {
    onAbort()
    return { signal: controller.signal, dispose: () => undefined }
  }
  a.addEventListener('abort', onAbort, { once: true })
  b.addEventListener('abort', onAbort, { once: true })
  return {
    signal: controller.signal,
    dispose: () => {
      a.removeEventListener('abort', onAbort)
      b.removeEventListener('abort', onAbort)
    }
  }
}

export interface ShowImportedGraphOptions {
  /**
   * Skips waiting for a visible painted frame when the viewport is hidden or zero-sized (or
   * becomes so mid-open): the page is still prepared and committed so automation can work on it
   * immediately, and viewport fitting runs once the canvas is ready.
   */
  skipPresentationWhenHidden?: boolean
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
/**
 * Puts an imported graph into a tab's store and shows it where it was left, or its first page
 * fitted; `prepare` runs once the document is in, before the page is shown.
 */
function scheduleDeferredViewPlacement(
  store: EditorStore,
  remembered: ReturnType<typeof rememberedDocumentView>
): void {
  void store.canvasReady.then(() => {
    if (remembered) {
      return nextShownFrame()
        .then(() => {
          store.centerOn(remembered.center.x, remembered.center.y, remembered.zoom)
          return undefined
        })
        .catch(() => undefined)
    }
    return fitPageToViewport(store).catch(() => undefined)
  })
}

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

async function openInitialPage(
  store: EditorStore,
  load: DocumentLoadSession | undefined,
  skipPresentationWhenHidden: boolean
): Promise<void> {
  const hideAbort = skipPresentationWhenHidden ? new AbortController() : undefined
  const stopWatchingHidden = hideAbort ? watchViewportHidden(() => hideAbort.abort()) : undefined
  const presentationSignal = linkAbortSignals(load?.signal, hideAbort?.signal)
  try {
    load?.signal.throwIfAborted()
    if (hideAbort && isViewportHidden()) hideAbort.abort()
    // A document opens where it was left; a new one on its first page, fitted.
    const remembered = rememberedDocumentView(store)
    const firstPageId = store.graph.getPages()[0]?.id ?? store.graph.rootId
    const pageId = remembered?.pageId ?? firstPageId
    load?.update({ phase: 'populating-page', detail: store.graph.getNode(pageId)?.name ?? null })
    // The view is placed before the first frame counts as shown, so the loader gives way to the
    // page drawn where it opens rather than one that then moves and fills in.
    await store.switchPage(pageId, {
      preparation: load,
      skipPresentationSignal: hideAbort?.signal,
      beforePresentation: () => placePageView(store, remembered, presentationSignal.signal)
    })
    load?.signal.throwIfAborted()
    if (hideAbort?.signal.aborted) scheduleDeferredViewPlacement(store, remembered)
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
  { skipPresentationWhenHidden = false }: ShowImportedGraphOptions = {}
): Promise<void> {
  load?.update({ phase: 'materializing', detail: store.state.documentName })
  // The page this tab will show is prepared by switchPage below. Preparing the first page in a
  // staging editor would load its fonts twice, and an inactive Cover page stays lazy until used.
  await applyImportedDocument(store, graph, load, { prepare: false })
  void documentReplaced.trigger(store)
  load?.signal.throwIfAborted()
  await prepare?.()
  try {
    await openInitialPage(store, load, skipPresentationWhenHidden)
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
