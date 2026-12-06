import { useBreakpoints, useMediaQuery } from '@vueuse/core'
import { computed, shallowRef } from 'vue'

const breakpoints = useBreakpoints({ mobile: 768 })
const narrow = breakpoints.smaller('mobile')
/** Whether the host keeps the desktop layout at any width, as a narrow side panel does. */
const desktopForced = shallowRef(false)

/**
 * Keeps the desktop layout however narrow the window gets, for a host that frames the editor in a
 * side panel and has no phone around it. Touch-sized controls still follow the pointer.
 */
export function forceDesktopLayout(forced = true): void {
  desktopForced.value = forced
}

/**
 * Returns coarse viewport kind flags used by responsive editor UI. `isMobile` is a narrow
 * viewport, which changes the layout; `isTouch` is a finger for a pointer, which alone calls for
 * touch-sized controls, so a narrow desktop window keeps mouse-sized ones.
 */
export function useViewportKind() {
  const isMobile = computed(() => narrow.value && !desktopForced.value)
  const isDesktop = computed(() => !isMobile.value)
  const isTouch = useMediaQuery('(pointer: coarse)')

  return {
    isMobile,
    isDesktop,
    isTouch
  }
}
