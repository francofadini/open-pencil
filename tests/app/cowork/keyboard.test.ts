import { describe, expect, test } from 'bun:test'

import { panToFitCard } from '@/app/cowork/keyboard'

// A phone whose keyboard leaves the top 400 pixels visible; a 32px pin and a 60px composer.
const visible = { top: 0, bottom: 400 }
const fit = (pinBottom: number, card = 60) =>
  panToFitCard({ top: pinBottom - 32, bottom: pinBottom }, card, 8, visible, 8)

describe('a comment card on a phone with the keyboard up', () => {
  test('stays where it is when it fits below or above its pin', () => {
    expect(fit(100)).toBe(0)
    expect(fit(380)).toBe(0)
  })

  test('comes up from under the keyboard, with the card above its pin', () => {
    // The pin's bottom lands on the visible area's bottom less the padding.
    expect(fit(700)).toBe(392 - 700)
  })

  test('comes down from under the top edge, with the card below its pin', () => {
    expect(fit(20)).toBe(8 - (20 - 32))
  })

  test('a tall card takes the side that moves the design least', () => {
    // Above its pin it starts 80 pixels over the top; below it would end 256 under the keyboard.
    expect(fit(300, 340)).toBe(88)
  })
})
