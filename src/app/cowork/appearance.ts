import { nextTick } from 'vue'

import { localeSetting, resolveBrowserLocale } from '@open-pencil/vue/i18n'

import { coworkThemeVariables } from '@/app/cowork/theme'
import { setAppTheme } from '@/app/shell/theme'

import './chrome.css'

/** The CSS custom properties set last, so the ones cowork stops sending are taken back. */
let appliedVariables: string[] = []

/**
 * Speaks cowork's language, `tag` being a BCP 47 tag such as `es`, or the closest the editor
 * has, for this session only: the editor's own language setting is left as it was.
 */
export function applyCoworkLocale(tag: string): void {
  localeSetting.set(resolveBrowserLocale([tag]))
}

/**
 * Follows cowork's look: its light or dark theme, its theme variables (`COWORK_THEME_TOKENS`)
 * set on the root element over the editor's own tokens, and its language when it gives one.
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
  const root = document.documentElement
  const variables = coworkThemeVariables(cssVars)
  for (const name of appliedVariables) if (!(name in variables)) root.style.removeProperty(name)
  for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value)
  appliedVariables = Object.keys(variables)
  // `chrome.css` picks out what it reads by name, such as `popover` for `--popover`.
  root.dataset.coworkVars = Object.keys(cssVars)
    .map((name) => name.replace(/^--/, ''))
    .join(' ')
}
