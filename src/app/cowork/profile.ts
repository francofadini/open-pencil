// cowork frames the editor in its side panel with `?profile=cowork`: one design at a time, chosen
// by cowork, with the assistant doing the drawing. The editor there keeps the canvas, pages and
// layers, the Brand Kit, and the tools to look and comment; everything else is cowork's or gone.
// Without the flag nothing here runs, and the editor is the same as upstream's.
import { useElementSize } from '@vueuse/core'
import { computed, shallowRef, watch, type MaybeRefOrGetter } from 'vue'

import type { Tool } from '@open-pencil/core'
import { forceDesktopLayout } from '@open-pencil/vue/editor/viewport-kind'

import { appRuntimeConfig } from '@/app/runtime/config'
import { activeTab } from '@/app/tabs'

/** Whether the page framing the editor asked for cowork's trimmed editor. */
export const coworkProfile = appRuntimeConfig.profile === 'cowork'

/** The only tools cowork offers: moving, panning, and leaving comments for the assistant. */
export const COWORK_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['SELECT', 'HAND', 'COMMENT'])

/** Whether the person hid the left panel; undo, redo, and showing it again then float. */
export const coworkPanelHidden = shallowRef(false)

/** How wide the canvas is, in pixels, so the chrome floating over it can make room. */
export const coworkCanvasWidth = shallowRef(0)
/** Below this canvas width the minimap would sit on the toolbar, so it goes. */
const COWORK_MINIMAP_MIN_CANVAS_PX = 640
/** Below this canvas width Present shows only its icon. */
const COWORK_COMPACT_TOOLBAR_CANVAS_PX = 420

export const coworkMinimapFits = computed(
  () => !coworkProfile || coworkCanvasWidth.value >= COWORK_MINIMAP_MIN_CANVAS_PX
)
export const coworkToolbarCompact = computed(
  () => coworkCanvasWidth.value < COWORK_COMPACT_TOOLBAR_CANVAS_PX
)

/** Keeps `coworkCanvasWidth` on the canvas `area`; nothing happens outside cowork. */
export function trackCoworkCanvas(area: MaybeRefOrGetter<HTMLElement | null>): void {
  if (!coworkProfile) return
  const { width } = useElementSize(area)
  watch(width, (value) => (coworkCanvasWidth.value = value), { immediate: true })
}

/** The width cowork's left panel keeps however narrow the editor gets, in pixels. */
const COWORK_SIDEBAR_MIN_PX = 180
/** The most of the editor's width the left panel may take, in percent: the canvas keeps the rest. */
const COWORK_SIDEBAR_MAX_PERCENT = 50

/**
 * How wide cowork's left panel may get, in percent of the editor's `width` as the splitter
 * counts: never narrower than its pages and layers need, never more than half.
 */
export function coworkSidebarBounds(width: number): { minimum: number; maximum: number } {
  if (width <= 0) return { minimum: 10, maximum: COWORK_SIDEBAR_MAX_PERCENT }
  const minimum = Math.min(COWORK_SIDEBAR_MAX_PERCENT, (COWORK_SIDEBAR_MIN_PX * 100) / width)
  return { minimum, maximum: COWORK_SIDEBAR_MAX_PERCENT }
}

/**
 * Shapes the editor for cowork: the desktop layout at any width, since cowork's panel can be
 * narrower than a phone, and only cowork's tools in every document it shows.
 */
export function startCoworkProfile(): void {
  forceDesktopLayout()
  watch(
    () => activeTab.value?.store,
    (store) => {
      if (store && store.state.hostRestrictions.tools !== COWORK_TOOLS) {
        store.setHostRestrictions({ tools: COWORK_TOOLS })
      }
    },
    { immediate: true }
  )
}
