import { isEqual } from 'es-toolkit'
import { onScopeDispose, watch } from 'vue'

import { IS_BROWSER } from '@open-pencil/core/constants'
import { isAbortError } from '@open-pencil/std/errors'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import type { EditorStore } from '@/app/editor/session'
import { awaitOrSkip } from '@/app/editor/session/presentation'
import { activeTab, getTabForStore } from '@/app/tabs/state'

/** Whether the editor window has no visible area (hidden tab or zero-sized embedded frame). */
export function isViewportHidden(): boolean {
  const win = globalThis.window
  if (!win) return false
  if (win.innerWidth === 0 || win.innerHeight === 0) return true
  return globalThis.document?.visibilityState === 'hidden'
}

/** Hears the editor window lose its visible area; returns a function that stops. */
export function watchViewportHidden(onHidden: () => void): () => void {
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

/** One signal that aborts with either of two. */
export function linkAbortSignals(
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

function waitForVisibleViewport(signal: AbortSignal, isCancelled: () => boolean): Promise<boolean> {
  if (signal.aborted || isCancelled()) return Promise.resolve(false)
  if (!isViewportHidden()) return Promise.resolve(true)
  const win = globalThis.window
  if (!win) return Promise.resolve(true)

  const doc = globalThis.document
  const hasWindowListeners = typeof win.addEventListener === 'function'
  const hasDocListeners = typeof doc?.addEventListener === 'function'
  if (!hasWindowListeners && !hasDocListeners) return Promise.resolve(false)

  return new Promise((resolve) => {
    const finish = (visible: boolean) => {
      if (hasWindowListeners) win.removeEventListener('resize', check)
      if (hasDocListeners) doc.removeEventListener('visibilitychange', check)
      signal.removeEventListener('abort', onAbort)
      resolve(visible)
    }

    const onAbort = () => finish(false)
    const check = () => {
      if (signal.aborted || isCancelled()) {
        finish(false)
        return
      }
      if (!isViewportHidden()) finish(true)
    }

    signal.addEventListener('abort', onAbort, { once: true })
    if (hasWindowListeners) win.addEventListener('resize', check)
    if (hasDocListeners) doc.addEventListener('visibilitychange', check)
    check()
  })
}

/** Resolves true once the store's tab is the one in front, false when `signal` aborts first. */
function waitForTabInFront(store: EditorStore, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (inFront: boolean) => {
      stop()
      signal.removeEventListener('abort', onAbort)
      resolve(inFront)
    }
    const onAbort = () => finish(false)
    const stop = watch(activeTab, (tab) => {
      if (tab?.store === store) finish(true)
    })
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) finish(false)
    else if (activeTab.value?.store === store) finish(true)
  })
}

/** What the person does to move the view themselves, after which it is theirs. */
const PERSON_EVENTS = ['pointerdown', 'wheel', 'keydown'] as const

function onPersonActing(listener: () => void): () => void {
  if (!IS_BROWSER) return () => undefined
  const options = { capture: true, passive: true }
  for (const event of PERSON_EVENTS) window.addEventListener(event, listener, options)
  return () => {
    for (const event of PERSON_EVENTS) window.removeEventListener(event, listener, options)
  }
}

/**
 * How many frames in a row must leave a kept view where it is before it is done: about half a
 * second, longer than the canvas takes to report its size and a panel to finish sliding open.
 */
const STEADY_FRAMES = 40

/** Moves the view when it is not where it belongs; `gone` once there is nothing to show. */
export type KeepView = () => 'moved' | 'still' | 'gone'

/** Runs `place` on the first call and on each one that finds the canvas resized. */
export function sizedViewKeeper(store: EditorStore, place: () => void): KeepView {
  let size = { width: 0, height: 0 }
  return () => {
    const next = store.getViewportSize()
    if (isEqual(size, next)) return 'still'
    size = next
    place()
    return 'moved'
  }
}

/** A turn at placing a document's view, which the next one for the same document ends. */
export interface ViewPlacement {
  /** Aborts when a later placement, or another document in the tab, takes over. */
  readonly signal: AbortSignal
  /** Whether nothing has placed the view of the page on screen yet. */
  unplaced: boolean
  /**
   * Runs `keep` from the first frame the document is in front and visible, until the view stays
   * put or the person moves it: an embedded frame may still be growing when it is first shown.
   */
  keepPlaced: (keep: KeepView) => void
}

const placements = new WeakMap<
  EditorStore,
  { controller: AbortController; placement: ViewPlacement }
>()

/** Drops the placement the document's view waits for, as when another document takes its tab. */
export function cancelViewPlacement(store: EditorStore): void {
  placements.get(store)?.controller.abort()
  placements.delete(store)
}

/** Starts a placement, ending the one before, whose unplaced view it takes on. */
export function beginViewPlacement(store: EditorStore): ViewPlacement {
  const unplaced = placements.get(store)?.placement.unplaced ?? false
  cancelViewPlacement(store)
  const controller = new AbortController()
  const { signal } = controller
  const isClosed = () => getTabForStore(store) === undefined
  const isOver = () => signal.aborted || isClosed()

  /** Runs `onFrame` on frames the editor is visible in until it returns true. */
  async function onVisibleFrames(onFrame: () => boolean): Promise<void> {
    await awaitOrSkip(store.canvasReady, signal)
    while (!isOver()) {
      if (!(await waitForTabInFront(store, signal))) return
      const visible = await waitForVisibleViewport(signal, isClosed)
      if (!visible || isOver()) return
      await nextShownFrame({ signal })
      if (isOver()) return
      if (isViewportHidden() || activeTab.value?.store !== store) continue
      if (onFrame()) return
    }
  }

  function start(run: () => Promise<void>): void {
    if (isClosed()) return
    const registered = store.runInScope(() => {
      onScopeDispose(() => controller.abort())
      return true
    })
    if (!registered) return
    void run().catch((error: unknown) => {
      if (!signal.aborted && !isAbortError(error)) {
        console.warn('[Tabs] Deferred viewport placement failed', error)
      }
    })
  }

  const placement: ViewPlacement = {
    signal,
    unplaced,
    keepPlaced: (keep) =>
      start(async () => {
        let steady = 0
        const heard: Array<() => void> = []
        try {
          await onVisibleFrames(() => {
            const kept = keep()
            if (kept === 'gone') return true
            // The first size a frame shows at may be a sliver, which places nothing for good.
            if (kept === 'still') placement.unplaced = false
            if (heard.length === 0) heard.push(onPersonActing(() => controller.abort()))
            steady = kept === 'moved' ? 0 : steady + 1
            return steady >= STEADY_FRAMES
          })
        } finally {
          for (const stop of heard) stop()
        }
      })
  }
  placements.set(store, { controller, placement })
  return placement
}
