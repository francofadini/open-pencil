// cowork's phone app shows the editor in a WebView whose page never scrolls, so the on-screen
// keyboard covers the bottom of the page instead of pushing it up: only the visual viewport
// shrinks. These keep comment cards in the part the keyboard leaves visible.
import { shallowRef } from 'vue'

/** A stretch of the screen, top to bottom, in client pixels. */
export interface ScreenSpan {
  top: number
  bottom: number
}

/** The part of the page the on-screen keyboard leaves visible; null until cowork's phone mode tracks it. */
export const coworkVisibleArea = shallowRef<ScreenSpan | null>(null)

/**
 * How far to move the design down (negative: up) so a pin's bubble and its card, `cardHeight`
 * tall and `gap` away below or above it, fit in `visible` with `padding` to spare; 0 when they
 * already fit on either side. Takes the side that moves the design least.
 */
export function panToFitCard(
  pin: ScreenSpan,
  cardHeight: number,
  gap: number,
  visible: ScreenSpan,
  padding: number
): number {
  const top = visible.top + padding
  const bottom = visible.bottom - padding
  const shift = (from: number, to: number) => {
    if (from < top || to - from > bottom - top) return top - from
    if (to > bottom) return bottom - to
    return 0
  }
  const below = shift(pin.top, pin.bottom + gap + cardHeight)
  const above = shift(pin.top - gap - cardHeight, pin.bottom)
  return Math.abs(above) < Math.abs(below) ? above : below
}
