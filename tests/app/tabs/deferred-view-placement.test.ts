import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import * as layoutModule from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { toast } from '@/app/shell/ui'
import { closeTab, createTab, getTabsSnapshot, openFileInNewTab } from '@/app/tabs'
import { showOpenDocument } from '@/app/tabs/open/layer'

const flush = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

function setupViewportGlobals(initial: { width: number; height: number; visibility?: string }) {
  const resizeListeners: Array<() => void> = []
  const visibilityListeners: Array<() => void> = []
  const win = {
    innerWidth: initial.width,
    innerHeight: initial.height,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      callback(0)
      return 0
    },
    cancelAnimationFrame: vi.fn(),
    openPencil: {},
    location: { href: 'http://localhost/' },
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'resize') resizeListeners.push(listener)
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type !== 'resize') return
      const index = resizeListeners.indexOf(listener)
      if (index !== -1) resizeListeners.splice(index, 1)
    }
  }
  const doc = {
    visibilityState: initial.visibility ?? 'visible',
    fonts: { add: vi.fn(), ready: Promise.resolve() },
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'visibilitychange') visibilityListeners.push(listener)
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type !== 'visibilitychange') return
      const index = visibilityListeners.indexOf(listener)
      if (index !== -1) visibilityListeners.splice(index, 1)
    }
  }
  Reflect.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true })
  Reflect.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true })
  globalThis.requestAnimationFrame = win.requestAnimationFrame
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame
  return {
    resizeListeners,
    visibilityListeners,
    resizeTo(width: number, height: number) {
      win.innerWidth = width
      win.innerHeight = height
      for (const listener of resizeListeners.slice()) listener()
    },
    setVisibility(state: string) {
      doc.visibilityState = state
      for (const listener of visibilityListeners.slice()) listener()
    }
  }
}

describe('deferred viewport placement', () => {
  beforeEach(() => {
    vi.spyOn(layoutModule, 'computeAllLayouts').mockReturnValue(undefined)
    vi.spyOn(figModule, 'readFigFile').mockResolvedValue(new SceneGraph())
  })

  afterEach(() => {
    vi.restoreAllMocks()
    toast.toasts.value = []
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame')
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame')
  })

  test('does not fit while viewport is 0x0 even after markCanvasReady, and fits once resized', async () => {
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()

    const store = await openFileInNewTab(new File(['fig'], 'deferred-fit.fig'), {
      skipPresentationWhenHidden: true
    })
    const zoomToFit = vi.spyOn(store, 'zoomToFit')

    // Canvas mounts while iframe is still 0x0 (clamped to 1x1): must NOT fit yet.
    store.markCanvasReady()
    await flush()
    expect(zoomToFit).not.toHaveBeenCalled()
    expect(viewport.resizeListeners).toHaveLength(1)
    expect(viewport.visibilityListeners).toHaveLength(1)

    // Once resized to real panel dimensions, fits once and removes listeners.
    viewport.resizeTo(800, 600)
    await flush()
    expect(zoomToFit).toHaveBeenCalledTimes(1)
    expect(viewport.resizeListeners).toHaveLength(0)
    expect(viewport.visibilityListeners).toHaveLength(0)
  })

  test('fits again while the frame grows after it is shown', async () => {
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()
    const store = await openFileInNewTab(new File(['fig'], 'growing.fig'), {
      skipPresentationWhenHidden: true
    })
    const sizes: number[] = []
    vi.spyOn(store, 'zoomToFit').mockImplementation(() => {
      sizes.push(store.getViewportSize().width)
      if (sizes.length === 1) queueMicrotask(() => store.setViewportSize(800, 600))
    })
    store.markCanvasReady()
    store.setViewportSize(1, 1)
    viewport.resizeTo(800, 600)
    await flush()
    expect(sizes).toEqual([1, 800])
  })

  test('does not fit and cleans up listeners when the tab closes before reveal', async () => {
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()

    const store = await openFileInNewTab(new File(['fig'], 'closed-before-reveal.fig'), {
      skipPresentationWhenHidden: true
    })
    const tab = expectDefined(
      getTabsSnapshot().find((entry) => entry.store === store),
      'opened tab'
    )
    const zoomToFit = vi.spyOn(store, 'zoomToFit')

    store.markCanvasReady()
    await flush()
    expect(zoomToFit).not.toHaveBeenCalled()
    expect(viewport.resizeListeners).toHaveLength(1)

    await closeTab(tab.id, 'discard')
    expect(viewport.resizeListeners).toHaveLength(0)
    expect(viewport.visibilityListeners).toHaveLength(0)

    viewport.resizeTo(800, 600)
    await flush()
    expect(zoomToFit).not.toHaveBeenCalled()
  })

  /** A document of two pages, its second holding a small layer inside a frame. */
  function twoPages() {
    const graph = new SceneGraph()
    const [first] = graph.getPages()
    const cover = graph.createNode('FRAME', first.id, { width: 3000, height: 3000 })
    const second = graph.addPage('Phone')
    const frame = graph.createNode('FRAME', second.id, { x: 5000, width: 900, height: 900 })
    const layer = graph.createNode('RECTANGLE', frame.id, { x: 100, y: 200, width: 40, height: 20 })
    vi.spyOn(figModule, 'readFigFile').mockResolvedValue(graph)
    return { first, cover, second, layer }
  }

  type Store = Awaited<ReturnType<typeof openFileInNewTab>>

  /** The world point in the middle of the canvas, less the 50 px the toolbar takes below. */
  function viewCenter(store: Store) {
    const { panX, panY, zoom } = store.state
    return { x: (400 + 10 - panX) / zoom, y: (300 - 20 - panY) / zoom }
  }

  function expectOnLayer(store: Store, layerId: string, pageId: string) {
    expect(store.state.currentPageId).toBe(pageId)
    expect([...store.state.selectedIds]).toEqual([layerId])
    const center = viewCenter(store)
    expect(center.x).toBeCloseTo(5120)
    expect(center.y).toBeCloseTo(210)
    expect(store.hasUnsavedChanges()).toBe(false)
  }

  test('opens on a layer of another page, fitted once the frame has a size', async () => {
    const { second, layer } = twoPages()
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()
    const store = await openFileInNewTab(new File(['fig'], 'on-layer.fig'), {
      skipPresentationWhenHidden: true,
      node: layer.id
    })
    const zoomToFit = vi.spyOn(store, 'zoomToFit')
    store.markCanvasReady()
    await flush()
    expect(store.state.currentPageId).toBe(second.id)

    // The frame shows a sliver first, as a panel sliding open does, then its whole size.
    viewport.resizeTo(20, 600)
    store.setViewportSize(20, 600)
    await Promise.resolve()
    store.setViewportSize(800, 600)
    await flush()
    expectOnLayer(store, layer.id, second.id)
    expect(zoomToFit).not.toHaveBeenCalled()
    expect(viewport.resizeListeners).toHaveLength(0)
  })

  test('moves an open document to a layer, and leaves it alone when opened plainly', async () => {
    const { first, second, layer } = twoPages()
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()
    const store = await openFileInNewTab(new File(['fig'], 'refocus.fig'), {
      skipPresentationWhenHidden: true
    })
    store.markCanvasReady()
    store.setViewportSize(800, 600)

    // Asked for while hidden, before the page's own fit ran: the layer wins.
    await showOpenDocument(store, layer.id)
    viewport.resizeTo(800, 600)
    await flush()
    expectOnLayer(store, layer.id, second.id)

    // Neither a plain open nor an ID the document lacks moves the view the person left.
    store.centerOn(0, 0, 1)
    const { panX, panY, zoom } = store.state
    for (const node of [undefined, '9:9999', first.id]) {
      await showOpenDocument(store, node)
      await flush()
      expect(store.state).toMatchObject({ panX, panY, zoom, currentPageId: second.id })
    }
  })

  test('a plain open drops a layer not shown yet and fits its page', async () => {
    const { layer } = twoPages()
    const viewport = setupViewportGlobals({ width: 0, height: 0 })
    createTab()
    const store = await openFileInNewTab(new File(['fig'], 'dropped.fig'), {
      skipPresentationWhenHidden: true,
      node: layer.id
    })
    store.markCanvasReady()
    store.setViewportSize(800, 600)
    await showOpenDocument(store)
    viewport.resizeTo(800, 600)
    await flush()
    const center = viewCenter(store)
    expect(center.x).toBeCloseTo(5450)
    expect(center.y).toBeCloseTo(450, 0)
  })
})
