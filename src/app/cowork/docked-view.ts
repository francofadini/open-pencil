// While cowork's chat is docked under the editor, the app makes the editor shorter as the person
// writes or chats and taller again after. A design still fitted is fitted again to each size; one
// the person zoomed or panned keeps its scale and the point at its centre. Both follow from the
// size alone, so the earlier size gives the earlier view back. The same goes for what the chat's
// box floats over (`chatRoom`), which leaves the canvas its size.
import { shallowRef } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import type { Vector } from '@open-pencil/scene-graph/primitives'

/** The part of an editor the view is kept through. */
export type DockedEditor = Pick<
  Editor,
  | 'centerOn'
  | 'getViewportSize'
  | 'onEditorEvent'
  | 'pan'
  | 'screenToCanvas'
  | 'setViewportSize'
  | 'state'
  | 'viewportFitted'
  | 'zoomToFit'
>

interface DockedView {
  /** Fits again what the view is fitted to; null once the person moved the view. */
  refit: (() => void) | null
  /** How far down the design was moved for an open comment card, which is not the person's doing. */
  nudge: number
  /** Whether the view is being moved from here, so the move is not taken for the person's. */
  placing: boolean
  /** Pages left while fitted, which are fitted again when shown at another size. */
  fittedPages: Set<string>
}

/** Advances each time a resize placed the view, so what floats over the canvas can follow. */
export const dockedViewPlaced = shallowRef(0)

/** Views closer than this, in pixels and in scale, are the same one. */
const SAME_VIEW = 1e-6

const views = new WeakMap<object, DockedView>()

function isSameView(a: ViewportTransform, b: ViewportTransform): boolean {
  return (
    Math.abs(a.zoom - b.zoom) < SAME_VIEW &&
    Math.abs(a.panX - b.panX) < SAME_VIEW &&
    Math.abs(a.panY - b.panY) < SAME_VIEW
  )
}

function place(view: DockedView, move: () => void): void {
  view.placing = true
  try {
    move()
  } finally {
    view.placing = false
  }
}

/** Starts telling a fitted view of `store` from one the person moved; once per document. */
export function followDockedView(store: DockedEditor): DockedView {
  const known = views.get(store)
  if (known) return known
  const fitPage = () => store.zoomToFit()
  const view: DockedView = { refit: null, nudge: 0, placing: false, fittedPages: new Set() }
  views.set(store, view)

  const judge = () => {
    if (view.placing) return
    view.nudge = 0
    view.refit = isSameView(store.state, store.viewportFitted()) ? fitPage : null
  }
  judge()
  store.onEditorEvent('viewport:changed', judge)
  store.onEditorEvent('graph:replaced', () => view.fittedPages.clear())
  store.onEditorEvent('page:changed', (_pageId, previousId) => {
    if (view.refit === fitPage) view.fittedPages.add(previousId)
    else view.fittedPages.delete(previousId)
  })
  store.onEditorEvent('page:shown', (pageId) => {
    // A page comes back at the view it was left at, whatever size the canvas had then.
    if (view.fittedPages.has(pageId)) place(view, fitPage)
    judge()
  })
  return view
}

/**
 * Runs `change`, which may move the view, and puts it back over what it showed: `change` returns
 * how far that went on the page. A view still fitted counts as fitted after it.
 */
export function keepDockedView(store: DockedEditor, change: () => Vector): void {
  const view = followDockedView(store)
  const { width, height } = store.getViewportSize()
  const centre = store.screenToCanvas(width / 2, height / 2)
  const { zoom } = store.state
  place(view, () => {
    const moved = change()
    store.centerOn(centre.x + moved.x, centre.y + moved.y, zoom)
  })
}

/** Records that the view was just fitted on a layer, which `fit` does again. */
export function keepFittedOnLayer(
  store: DockedEditor,
  fit: () => 'moved' | 'still' | 'gone'
): void {
  const view = followDockedView(store)
  view.nudge = 0
  view.refit = () => {
    if (fit() === 'gone') store.zoomToFit()
  }
}

/** Takes the canvas's new size and places the view for it before the canvas draws at that size. */
export function resizeDockedCanvas(store: DockedEditor, width: number, height: number): void {
  const view = followDockedView(store)
  const before = store.getViewportSize()
  store.setViewportSize(width, height)
  if (before.width === width && before.height === height) return
  replace(store, view, (width - before.width) / 2, (height - before.height) / 2)
}

/** Places the view once the chat's box covers `covered` pixels more of the canvas's bottom. */
export function clearDockedCanvas(store: DockedEditor, covered: number): void {
  replace(store, followDockedView(store), 0, -covered / 2)
}

/** Fits a fitted view again; one the person moved goes by `dx` and `dy`, which keeps its centre. */
function replace(store: DockedEditor, view: DockedView, dx: number, dy: number): void {
  const { nudge, refit } = view
  place(view, () => {
    if (refit) {
      refit()
      if (nudge !== 0) store.pan(0, nudge)
    } else store.pan(dx, dy)
  })
  view.nudge = nudge
  dockedViewPlaced.value += 1
}

/** Moves the design down by `dy` for an open comment card, until `returnNudgedView`. */
export function nudgeDockedView(store: DockedEditor, dy: number): void {
  const view = followDockedView(store)
  place(view, () => store.pan(0, dy))
  view.nudge += dy
}

/** Puts the design back where it was before a comment card moved it, unless the person moved it. */
export function returnNudgedView(store: DockedEditor): void {
  const view = followDockedView(store)
  if (view.nudge === 0) return
  place(view, () => store.pan(0, -view.nudge))
  view.nudge = 0
}
