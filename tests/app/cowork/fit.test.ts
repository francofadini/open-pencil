import { describe, expect, test } from 'bun:test'

import { floatingChrome } from '@/app/cowork/fit'

describe('zoom to fit in cowork', () => {
  test('keeps the design clear of the chips, the toolbar, and the minimap above it', () => {
    // A 350 × 760 canvas: chips at the top left, the toolbar at the bottom, the minimap over it.
    const chrome = floatingChrome(
      [
        { x: 32, y: 32, width: 100, height: 28 },
        { x: 40, y: 704, width: 270, height: 40 },
        { x: 198, y: 576, width: 140, height: 120 }
      ],
      350,
      760
    )
    expect(chrome).toEqual({ top: 68, right: 0, bottom: 192, left: 0 })
  })
})
