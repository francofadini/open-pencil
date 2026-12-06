import { nextTick } from 'vue'

import { setAppTheme } from '@/app/shell/theme'

/** The CSS custom properties cowork set last, so the ones it stops sending are taken back. */
let appliedVariables: string[] = []

/**
 * Follows cowork's look: its light or dark theme, and the CSS custom properties it passes, such
 * as its font (`--font-sans`) or accent (`--color-accent`), set on the root element over the
 * editor's own tokens.
 */
export async function applyCoworkAppearance({
  theme,
  cssVars = {}
}: {
  theme: 'light' | 'dark'
  cssVars?: Record<string, string>
}): Promise<void> {
  setAppTheme(theme)
  // The theme writes its accent tokens once it applies; cowork's own values go over them.
  await nextTick()
  const style = document.documentElement.style
  for (const name of appliedVariables) if (!(name in cssVars)) style.removeProperty(name)
  for (const [name, value] of Object.entries(cssVars)) style.setProperty(name, value)
  appliedVariables = Object.keys(cssVars)
}
