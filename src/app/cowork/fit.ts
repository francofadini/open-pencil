import { isEqual } from 'es-toolkit'

import type { ViewportInsets } from '@open-pencil/core'
import { IS_BROWSER } from '@open-pencil/core/constants'
import { getAxisAlignedWorldBounds } from '@open-pencil/scene-graph/coordinate'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { COWORK_DOCK_LAYER_ROOM, coworkChatDock } from '@/app/cowork/dock'
import { keepFittedOnLayer } from '@/app/cowork/docked-view'
import { canvasOverlayObstacles } from '@/app/editor/canvas/obstacles'
import type { EditorStore } from '@/app/editor/session'

/** Room left between the design and the controls floating over the canvas. */
const GAP = 8

/**
 * The room each canvas edge gives the controls floating over it, sized `width` by `height`: each
 * control is cleared from the nearer edge that costs the least of the canvas, so the toolbar and
 * the minimap above it take the bottom, and the chips in the corner the top.
 */
export function floatingChrome(obstacles: readonly Rect[], width: number, height: number) {
  const chrome: ViewportInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  for (const box of obstacles) {
    const options: Array<[keyof ViewportInsets, number, number]> = [
      ['top', box.y + box.height + GAP, height],
      ['bottom', height - box.y + GAP, height],
      ['left', box.x + box.width + GAP, width],
      ['right', width - box.x + GAP, width]
    ]
    const [edge, inset] = options.reduce((best, option) =>
      option[1] / option[2] < best[1] / best[2] ? option : best
    )
    chrome[edge] = Math.max(chrome[edge], inset)
  }
  return chrome
}

/** Fits the page in what the controls floating over the canvas leave of it. */
export function zoomToFitClear(store: EditorStore): void {
  const chrome = canvasChrome()
  if (chrome) store.setViewportChrome(chrome)
  store.zoomToFit()
}

/** The room the controls floating over the canvas on screen take; null without a canvas. */
function canvasChrome(): ViewportInsets | null {
  if (coworkChatDock) return COWORK_DOCK_LAYER_ROOM
  if (!IS_BROWSER) return null
  const area = document.querySelector<HTMLElement>('[data-test-id="canvas-area"]')
  if (!area) return null
  const { width, height } = area.getBoundingClientRect()
  return floatingChrome(canvasOverlayObstacles(area), width, height)
}

/**
 * Fits the layer `id` in what the controls floating over the canvas leave of it, again on each
 * call that finds the canvas resized or more of it covered, as while an embedded frame opens. At
 * one size the room for controls only grows, so one that comes and goes never moves the view twice.
 */
export function layerViewKeeper(store: EditorStore, id: string): () => 'moved' | 'still' | 'gone' {
  let size = { width: 0, height: 0 }
  let chrome: ViewportInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  return () => {
    const node = store.graph.getNode(id)
    if (!node) return 'gone'
    const nextSize = store.getViewportSize()
    const measured = canvasChrome() ?? store.getViewportChrome()
    const nextChrome = isEqual(size, nextSize)
      ? {
          top: Math.max(chrome.top, measured.top),
          right: Math.max(chrome.right, measured.right),
          bottom: Math.max(chrome.bottom, measured.bottom),
          left: Math.max(chrome.left, measured.left)
        }
      : measured
    if (isEqual(size, nextSize) && isEqual(chrome, nextChrome)) return 'still'
    size = nextSize
    chrome = nextChrome
    const { x, y, width, height } = getAxisAlignedWorldBounds(node, store.graph)
    // The page's own fits keep the room they had.
    const pageChrome = store.getViewportChrome()
    store.setViewportChrome(chrome)
    store.zoomToBounds(x, y, x + width, y + height)
    store.setViewportChrome(pageChrome)
    if (coworkChatDock) keepFittedOnLayer(store, () => layerViewKeeper(store, id)())
    return 'moved'
  }
}
