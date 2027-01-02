import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import { createDocumentGraph } from '@open-pencil/core'
import * as figModule from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { createSlide, slideRows } from '@open-pencil/scene-graph/slides'
import { expectDefined } from '@open-pencil/test-support/assert'
import { settle } from '@open-pencil/test-support/embed/windows'

import { resizeDockedCanvas } from '@/app/cowork/docked-view'
import { coworkPagesOf, showCoworkPage } from '@/app/cowork/pages'
import { reloadCoworkDocument } from '@/app/cowork/reload'
import type { EmbeddedPages } from '@/app/document/io/embedder'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { selectLayer } from '@/app/tabs/open/layer'

import { copyOf } from '#tests/helpers/document/designs'
import { connectBridge } from '#tests/helpers/document/embedder'

const FILE = new File(['newer'], 'Sales.deck')

/** A presentation of three slides, as a file holds it. */
function deckGraph(): SceneGraph {
  const graph = createDocumentGraph('slides', 'light')
  const row = expectDefined(slideRows(graph, graph.getPages()[0].id)[0]?.[0]?.parentId)
  createSlide(graph, row)
  createSlide(graph, row)
  return graph
}

describe('a presentation over cowork’s docked chat', () => {
  let store: EditorStore
  let read = vi.spyOn(figModule, 'readFigFile')
  let a = ''
  let b = ''
  let c = ''

  beforeEach(() => {
    read = vi.spyOn(figModule, 'readFigFile')
    store = createEditorStore(deckGraph())
    store.setViewportSize(402, 640)
    store.zoomToFit()
    ;[a, b, c] = slideIds(store.graph)
    store.markDocumentSaved()
    const drawn = Number.MAX_SAFE_INTEGER
    store.preparationController.acknowledgePresentation({
      renderVersion: drawn,
      sceneVersion: drawn
    })
  })

  afterEach(() => {
    store.dispose()
    vi.restoreAllMocks()
  })

  const slideIds = (graph: SceneGraph) =>
    slideRows(graph, graph.getPages()[0].id)
      .flat()
      .map(({ id }) => id)

  const view = () => {
    const { panX, panY, zoom } = store.state
    return { panX, panY, zoom }
  }

  /** Where the slide `id` shows on the canvas. */
  const onCanvas = (id: string) => {
    const { x, y } = store.graph.getAbsolutePosition(id)
    return {
      x: x * store.state.zoom + store.state.panX,
      y: y * store.state.zoom + store.state.panY
    }
  }

  function expectView(expected: { panX: number; panY: number; zoom: number }) {
    expect(view().panX).toBeCloseTo(expected.panX)
    expect(view().panY).toBeCloseTo(expected.panY)
    expect(view().zoom).toBeCloseTo(expected.zoom)
  }

  async function connectPage() {
    const page = await connectBridge<EditorStore>({
      open: async () => store,
      isOpen: () => true,
      pagesOf: coworkPagesOf
    })
    const heard: EmbeddedPages[] = []
    const edited: boolean[] = []
    page.on('pages', ({ pages, current, kind }) => heard.push({ pages, current, kind }))
    page.on('edited', (state) => edited.push(state.edited))
    await page.open(FILE, { key: 'deck', save: true })
    await settle()
    return { heard, edited }
  }

  test('lists its slides and says which one is on screen, whatever put it there', async () => {
    const { heard, edited } = await connectPage()
    expect(heard.map(({ kind, current }) => `${kind} @ ${current}`)).toEqual([`slides @ ${a}`])
    expect(heard[0].pages.map(({ id }) => id)).toEqual([a, b, c])

    await showCoworkPage(store, b)
    await settle()
    await showCoworkPage(store, b)
    await settle()
    const layer = store.graph.createNode('RECTANGLE', c, { width: 10, height: 10 })
    store.markDocumentSaved()
    selectLayer(store, { layerId: layer.id, pageId: store.state.currentPageId })
    await settle()
    expect(heard.slice(1).map(({ current }) => current)).toEqual([b, c])

    store.focusSlide(null)
    await settle()
    expect(heard.at(-1)?.current).toBe(a)
    expect(edited).toEqual([])
  })

  test('says so when slides are added, moved, skipped, or removed', async () => {
    const { heard } = await connectPage()
    const listed = async () => {
      await settle()
      return heard.at(-1)?.pages.map(({ id }) => id)
    }
    const added = expectDefined(store.addSlide(c))
    expect(await listed()).toEqual([a, b, c, added])
    store.moveSlides([added], { type: 'beside', slideId: a, side: 'before' })
    expect(await listed()).toEqual([added, a, b, c])
    store.setSlidesSkipped([b], true)
    expect(await listed()).toEqual([added, a, b, c])
    store.deleteSlides([added])
    expect(await listed()).toEqual([a, b, c])
    expect(heard.at(-1)?.current).toBe(a)
    store.deleteSlides([a, b, c])
    await settle()
    expect(heard.at(-1)).toEqual({ pages: [], current: '', kind: 'slides' })
  })

  test('shows a slide fitted with nothing selected, and knows one it lacks', async () => {
    store.select([a])
    expect(await showCoworkPage(store, c)).toBe(true)
    expect(store.state.focusedSlideId).toBe(c)
    expect(store.state.selectedIds.size).toBe(0)
    expect(view()).toEqual(store.viewportFitted())

    store.pan(30, 40)
    expect(await showCoworkPage(store, c)).toBe(true)
    expect(view()).toEqual(store.viewportFitted())

    expect(await showCoworkPage(store, '9:99')).toBe(false)
    expect(await showCoworkPage(store, store.state.currentPageId)).toBe(false)
    expect(store.state.focusedSlideId).toBe(c)
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('keeps the slide, zoom, and position when its file changed', async () => {
    await showCoworkPage(store, b)
    store.applyZoom(-100, 50, 80)
    store.pan(31, -12)
    const before = view()
    read.mockResolvedValue(copyOf(store.graph))
    await reloadCoworkDocument(store, FILE)
    expect(coworkPagesOf(store)?.current).toBe(b)
    expectView(before)
    expect(store.hasUnsavedChanges()).toBe(false)

    resizeDockedCanvas(store, 402, 320)
    expect(view().zoom).toBe(before.zoom)
  })

  test('keeps the slide in view where a newer file moved it, still fitted', async () => {
    await showCoworkPage(store, b)
    const before = onCanvas(b)
    const newer = copyOf(store.graph)
    newer.updateNode(b, { x: expectDefined(newer.getNode(b)).x + 2160 })
    read.mockResolvedValue(newer)
    await reloadCoworkDocument(store, FILE)
    expect(store.state.focusedSlideId).toBe(b)
    expect(onCanvas(b).x).toBeCloseTo(before.x)
    expect(onCanvas(b).y).toBeCloseTo(before.y)
    expectView(store.viewportFitted())

    resizeDockedCanvas(store, 402, 320)
    expect(view()).toEqual(store.viewportFitted())
  })

  test('opens fitted on the first slide when the one on screen is gone', async () => {
    await showCoworkPage(store, b)
    store.pan(31, -12)
    const newer = copyOf(store.graph)
    newer.deleteNode(b)
    read.mockResolvedValue(newer)
    await reloadCoworkDocument(store, FILE)
    const shown = coworkPagesOf(store)
    expect(shown?.current).toBe(a)
    expect(shown?.pages.map(({ id }) => id)).toEqual([a, c])
    expect(view()).toEqual(store.viewportFitted())
  })
})
