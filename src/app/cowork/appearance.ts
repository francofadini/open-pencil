import { nextTick } from 'vue'

import { localeSetting, resolveBrowserLocale } from '@open-pencil/vue/i18n'

import { setAppTheme } from '@/app/shell/theme'

/** The CSS custom properties cowork set last, so the ones it stops sending are taken back. */
let appliedVariables: string[] = []

/**
 * Speaks cowork's language, `tag` being a BCP 47 tag such as `es`, or the closest the editor
 * has, for this session only: the editor's own language setting is left as it was.
 */
export function applyCoworkLocale(tag: string): void {
  localeSetting.set(resolveBrowserLocale([tag]))
}

/**
 * Follows cowork's look: its light or dark theme, the CSS custom properties it passes, such
 * as its font (`--font-sans`) or accent (`--color-accent`), set on the root element over the
 * editor's own tokens, and its language when it gives one.
 */
export async function applyCoworkAppearance({
  theme,
  cssVars = {},
  locale
}: {
  theme: 'light' | 'dark'
  cssVars?: Record<string, string>
  locale?: string
}): Promise<void> {
  if (locale) applyCoworkLocale(locale)
  setAppTheme(theme)
  // The theme writes its accent tokens once it applies; cowork's own values go over them.
  await nextTick()
  const style = document.documentElement.style
  for (const name of appliedVariables) if (!(name in cssVars)) style.removeProperty(name)
  for (const [name, value] of Object.entries(cssVars)) style.setProperty(name, value)
  appliedVariables = Object.keys(cssVars)
}
