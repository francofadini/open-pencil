// Opens a document on one of its layers, as a page that frames the editor asks with `open`'s
// `node`: the layer's page is shown, the layer selected and fitted in the canvas left visible.
import { hasReadOrderId } from '@open-pencil/core/io/formats/fig'
import { isAbortError } from '@open-pencil/std/errors'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import { layerViewKeeper } from '@/app/cowork/fit'
import type { EditorStore } from '@/app/editor/session'
import {
  beginViewPlacement,
  isViewportHidden,
  linkAbortSignals,
  sizedViewKeeper,
  watchViewportHidden,
  type ViewPlacement
} from '@/app/tabs/open/view-placement'

export interface PlacedLayer {
  layerId: string
  pageId: string
}

/**
 * The layer `nodeId` and the page holding it, which may not have loaded; null for an ID the
 * document lacks, a page, or a layer on an internal page.
 */
export async function findLayer(store: EditorStore, nodeId: string): Promise<PlacedLayer | null> {
  const pageId = store.graph.pageOf(nodeId) ?? (await store.pageHoldingNode(nodeId))
  if (!pageId || pageId === nodeId) return null
  return store.graph.getPages().some((page) => page.id === pageId)
    ? { layerId: nodeId, pageId }
    : null
}

/** `findLayer` in a document just read, where an ID given out by an earlier read names nothing. */
export async function findSavedLayer(
  store: EditorStore,
  nodeId: string
): Promise<PlacedLayer | null> {
  const node = store.graph.getNode(nodeId)
  if (node && hasReadOrderId(store.graph, node)) return null
  return findLayer(store, nodeId).catch((error: unknown) => {
    console.warn('[Tabs] The layer to open on could not be looked up', error)
    return null
  })
}

/** Whether the layer is on the page on screen, so it can be selected and shown. */
export function isLayerOnScreen(store: EditorStore, { layerId, pageId }: PlacedLayer): boolean {
  return store.state.currentPageId === pageId && store.graph.pageOf(layerId) === pageId
}

/** Selects the layer, with its slide on the stage in a presentation. */
export function selectLayer(store: EditorStore, { layerId }: PlacedLayer): void {
  if (store.state.focusedSlideId !== null) {
    store.focusSlide(store.graph.closest(layerId, (node) => node.type === 'SLIDE')?.id ?? null)
  }
  store.select([layerId])
}

/**
 * Selects the layer and places the view on it before its page's first frame counts as shown, so
 * the page never shows elsewhere first. `signal` stops waiting for that frame.
 */
export async function presentLayer(
  store: EditorStore,
  layer: PlacedLayer,
  signal?: AbortSignal
): Promise<void> {
  selectLayer(store, layer)
  try {
    await nextShownFrame({ signal })
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) return
    throw error
  }
  layerViewKeeper(store, layer.layerId)()
}

/** Selects the layer and keeps the view on it from when the editor is visible until it is still. */
export function keepLayerInView(
  store: EditorStore,
  layer: PlacedLayer,
  placement: ViewPlacement
): void {
  selectLayer(store, layer)
  const keep = layerViewKeeper(store, layer.layerId)
  placement.keepPlaced(() => (isLayerOnScreen(store, layer) ? keep() : 'gone'))
}

/** Switches to the layer's page, without waiting for it to be drawn while the editor is hidden. */
async function showLayerPage(
  store: EditorStore,
  layer: PlacedLayer,
  placement: ViewPlacement
): Promise<void> {
  if (store.state.currentPageId === layer.pageId) return
  const hidden = new AbortController()
  const stopWatching = watchViewportHidden(() => hidden.abort())
  if (isViewportHidden()) hidden.abort()
  const presentation = linkAbortSignals(placement.signal, hidden.signal)
  placement.unplaced = true
  try {
    await store.switchPage(layer.pageId, {
      skipPresentationSignal: hidden.signal,
      beforePresentation: async () => {
        if (isLayerOnScreen(store, layer)) await presentLayer(store, layer, presentation.signal)
      }
    })
  } finally {
    stopWatching()
    presentation.dispose()
  }
}

/**
 * Shows the layer `nodeId` of a document already open, or leaves the document where it is without
 * one or with an ID it lacks. Either way a layer asked for before and not shown yet is dropped, and
 * the page it was to be on opens fitted.
 */
export async function showOpenDocument(store: EditorStore, nodeId?: string): Promise<void> {
  const placement = beginViewPlacement(store)
  const dropped = () => placement.signal.aborted
  const switches = store.pageSwitchCount()
  try {
    const layer = nodeId === undefined ? null : await findLayer(store, nodeId)
    // The person went to another page while the layer's was looked up.
    if (dropped() || store.pageSwitchCount() !== switches) return
    if (layer) {
      await showLayerPage(store, layer, placement)
      if (dropped()) return
      if (isLayerOnScreen(store, layer)) {
        keepLayerInView(store, layer, placement)
        return
      }
    }
  } catch (error) {
    console.warn('[Tabs] The layer to show could not be reached', error)
  }
  if (placement.unplaced && !dropped()) {
    placement.keepPlaced(sizedViewKeeper(store, () => store.zoomToFit()))
  }
}
