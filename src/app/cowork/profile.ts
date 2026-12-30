// cowork frames the editor in its side panel with `?profile=cowork`: one design at a time, chosen
// by cowork, with the assistant doing the drawing. The editor there keeps the canvas, pages and
// layers, the Brand Kit, and the tools to look and comment; everything else is cowork's or gone.
// Without the flag nothing here runs, and the editor is the same as upstream's.
import { useElementSize, useEventListener } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, shallowRef, watch, type MaybeRefOrGetter } from 'vue'

import type { Tool } from '@open-pencil/core'
import { PAGE_DEFAULT_BACKGROUNDS } from '@open-pencil/core/constants'
import { forceDesktopLayout } from '@open-pencil/vue/editor/viewport-kind'

import { applyCoworkLocale } from '@/app/cowork/appearance'
import { coworkChatDock, coworkDockFitRoom, coworkDockRoom } from '@/app/cowork/dock'
import { followDockedView } from '@/app/cowork/docked-view'
import { coworkVisibleArea } from '@/app/cowork/keyboard'
import type { EditorStore } from '@/app/editor/session'
import { appRuntimeConfig } from '@/app/runtime/config'
import { resolvedAppTheme } from '@/app/shell/theme'
import { activeTab } from '@/app/tabs'

/** Whether the page framing the editor asked for cowork's trimmed editor. */
export const coworkProfile = appRuntimeConfig.profile === 'cowork'

/**
 * Whether cowork's phone app shows the editor full screen (`&layout=phone`): the phone layout
 * stays, trimmed as the side panel is, with only the tools and the pages and layers.
 */
export const coworkPhone = coworkProfile && appRuntimeConfig.layout === 'phone'

/** The only tools cowork offers: moving, panning, and leaving comments for the assistant. */
export const COWORK_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['SELECT', 'HAND', 'COMMENT'])

/** With cowork's chat docked on the phone, the person only pans or leaves comments. */
export const COWORK_DOCK_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['HAND', 'COMMENT'])

/** Whether the person hid the left panel; undo, redo, and showing it again then float. */
export const coworkPanelHidden = shallowRef(false)

/** How wide the canvas is, in pixels, so the chrome floating over it can make room. */
export const coworkCanvasWidth = shallowRef(0)
/** Below this canvas width the toolbar tightens its spacing; every label stays. */
const COWORK_COMPACT_TOOLBAR_CANVAS_PX = 420
/** Below this canvas width the toolbar's buttons get smaller too, so all of them still fit. */
const COWORK_CRAMPED_TOOLBAR_CANVAS_PX = 340

export const coworkToolbarCompact = computed(
  () => coworkCanvasWidth.value < COWORK_COMPACT_TOOLBAR_CANVAS_PX
)
export const coworkToolbarCramped = computed(
  () => coworkCanvasWidth.value > 0 && coworkCanvasWidth.value < COWORK_CRAMPED_TOOLBAR_CANVAS_PX
)
/** Class overrides for the toolbar's slots in a cramped canvas: smaller buttons, closer together. */
export const coworkToolbarUI = computed(() =>
  coworkToolbarCramped.value
    ? { dock: 'max-w-[calc(100%-1rem)]', bar: 'gap-0', button: 'size-7' }
    : {}
)

/** Keeps `coworkCanvasWidth` on the canvas `area`; nothing happens outside cowork. */
export function trackCoworkCanvas(area: MaybeRefOrGetter<HTMLElement | null>): void {
  if (!coworkProfile) return
  const { width } = useElementSize(area)
  watch(width, (value) => (coworkCanvasWidth.value = value), { immediate: true })
}

/** The width cowork's left panel keeps however narrow the editor gets, in pixels. */
const COWORK_SIDEBAR_MIN_PX = 180
/** The left panel's width until the person drags it, in pixels. */
const COWORK_SIDEBAR_DEFAULT_PX = 200
/** The most of the editor's width the left panel may take, in percent: the canvas keeps the rest. */
const COWORK_SIDEBAR_MAX_PERCENT = 35

/** The left panel's width the person dragged it to, in percent; null until they do. */
export const coworkPanelSize = shallowRef<number | null>(null)

/**
 * How wide cowork's left panel may get, in percent of the editor's `width` as the splitter
 * counts: never narrower than its pages and layers need nor more than about a third, and the
 * width it starts at.
 */
export function coworkSidebarBounds(width: number): {
  minimum: number
  maximum: number
  preferred: number
} {
  const maximum = COWORK_SIDEBAR_MAX_PERCENT
  if (width <= 0) return { minimum: 10, maximum, preferred: 20 }
  const percent = (px: number) => Math.min(maximum, (px * 100) / width)
  return {
    minimum: percent(COWORK_SIDEBAR_MIN_PX),
    maximum,
    preferred: percent(COWORK_SIDEBAR_DEFAULT_PX)
  }
}

/**
 * Keeps `--cowork-visible-height` on the root, and `coworkVisibleArea`, on the part of the page
 * the on-screen keyboard leaves visible, so comment cards on a phone stay above it.
 */
function trackVisibleHeight(): void {
  const visible = window.visualViewport
  if (!visible) return
  const update = () => {
    const top = visible.offsetTop
    let { height } = visible
    // The docked chat covers the bottom while no keyboard does.
    if (coworkChatDock) height = Math.min(height, window.innerHeight - coworkDockRoom.value - top)
    document.documentElement.style.setProperty('--cowork-visible-height', `${height}px`)
    coworkVisibleArea.value = { top, bottom: top + height }
  }
  watch(coworkDockRoom, update, { immediate: true })
  useEventListener(visible, 'resize', update)
  useEventListener(visible, 'scroll', update)
}

/**
 * Leaves `store` with only what cowork offers: its tools, no component chrome, and, on a phone,
 * no rulers, since a swipe from the screen's edge would drag a guide out of them.
 */
export function shapeCoworkDocument(
  store: EditorStore,
  phone = coworkPhone,
  dock = coworkChatDock
): void {
  const tools = dock ? COWORK_DOCK_TOOLS : COWORK_TOOLS
  if (store.state.hostRestrictions.tools !== tools) {
    store.setHostRestrictions({ tools })
  }
  if (dock) {
    store.setTool('HAND')
    store.setViewportChrome(coworkDockFitRoom.value)
  }
  if (phone) store.state.showRulers = false
  // Designs show clean, without the component borders and labels an editor draws.
  if (store.state.showComponentChrome !== false) {
    store.state.showComponentChrome = false
    store.requestRepaint()
  }
}

/**
 * Shapes the editor for cowork: the desktop layout at any width, since cowork's panel can be
 * narrower than a phone (the phone app's full screen keeps the phone layout), only cowork's tools in every document it shows, and around the design
 * the neutral gray of cowork's theme, whatever page color the file keeps. Only the view changes:
 * the file keeps its page color.
 */
export function startCoworkProfile(): void {
  if (coworkPhone) trackVisibleHeight()
  else forceDesktopLayout()
  // cowork can name its language in the address, so the first screen is already in it.
  const locale = new URLSearchParams(window.location.search).get('locale')
  if (locale) applyCoworkLocale(locale)
  watch(
    () => activeTab.value?.store,
    (store) => {
      if (!store) return
      if (coworkChatDock) followDockedView(store)
      shapeCoworkDocument(store)
    },
    { immediate: true, flush: 'sync' }
  )
  watch(
    [() => activeTab.value?.store, () => activeTab.value?.store.state.pageColor, resolvedAppTheme],
    ([store, , theme]) => {
      const gray = PAGE_DEFAULT_BACKGROUNDS[theme]
      if (!store || isEqual(store.state.pageColor, gray)) return
      store.state.pageColor = { ...gray }
      store.requestRepaint()
    },
    { immediate: true }
  )
}
