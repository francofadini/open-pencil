import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import * as layoutModule from '@open-pencil/core/layout'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { toast } from '@/app/shell/ui'
import { closeTab, createTab, getTabsSnapshot, openFileInNewTab } from '@/app/tabs'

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
})
