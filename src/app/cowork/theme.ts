/**
 * cowork's theme variables, under its own names, and the editor tokens each one paints. A
 * variable cowork does not send leaves its tokens as the editor's theme has them. The canvas
 * and its rulers keep the editor's neutral gray. `chrome.css` reads the rest: `--popover` and
 * `--popover-foreground` for what floats over the canvas and for menus, `--font-sans` for text.
 */
export const COWORK_THEME_TOKENS: ReadonlyArray<
  readonly [variable: string, token: string, value?: string]
> = [
  ['--background', '--color-panel'],
  ['--foreground', '--color-surface'],
  ['--card', '--color-input'],
  ['--card', '--color-panel-selected-muted'],
  ['--secondary', '--color-panel-secondary'],
  ['--muted', '--color-panel-field'],
  ['--muted-foreground', '--color-muted'],
  ['--accent', '--color-hover'],
  ['--input', '--color-panel-field-hover'],
  ['--border', '--color-border'],
  ['--ring', '--color-panel-focus'],
  ['--primary', '--color-accent'],
  ['--primary', '--color-panel-selected'],
  ['--primary', '--color-primary'],
  ['--primary-foreground', '--color-on-accent'],
  ['--primary-foreground', '--color-on-primary'],
  ['--radius', '--radius-sm', 'calc(var(--radius) - 4px)'],
  ['--radius', '--radius-md', 'calc(var(--radius) - 2px)'],
  ['--radius', '--radius-lg', 'var(--radius)'],
  ['--radius', '--radius-xl', 'calc(var(--radius) + 4px)']
]

/** cowork's variables as given, plus the editor tokens they paint (`COWORK_THEME_TOKENS`). */
export function coworkThemeVariables(cssVars: Record<string, string>): Record<string, string> {
  const variables = { ...cssVars }
  for (const [variable, token, value] of COWORK_THEME_TOKENS) {
    if (variable in cssVars) variables[token] = value ?? `var(${variable})`
  }
  return variables
}
