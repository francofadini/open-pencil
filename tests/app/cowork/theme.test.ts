import { describe, expect, test } from 'bun:test'

import { coworkThemeVariables } from '@/app/cowork/theme'

describe("cowork's theme variables", () => {
  test('paint the editor tokens they name and leave the rest to the editor', () => {
    const variables = coworkThemeVariables({ '--background': '#f7f6f2', '--radius': '0.5rem' })
    expect(variables['--background']).toBe('#f7f6f2')
    expect(variables['--color-panel']).toBe('var(--background)')
    expect(variables['--radius-xl']).toBe('calc(var(--radius) + 4px)')
    expect(variables['--color-surface']).toBeUndefined()
    expect(variables['--color-canvas']).toBeUndefined()
  })
})
