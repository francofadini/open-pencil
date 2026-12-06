import type { ViewportInsets } from '@open-pencil/core'
import type { Rect } from '@open-pencil/scene-graph/primitives'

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
  const area = document.querySelector<HTMLElement>('[data-test-id="canvas-area"]')
  if (area) {
    const { width, height } = area.getBoundingClientRect()
    store.setViewportChrome(floatingChrome(canvasOverlayObstacles(area), width, height))
  }
  store.zoomToFit()
}
