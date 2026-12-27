import { IS_BROWSER } from '@/constants'

export type CollaborationTransportMode = 'default' | 'test'

export interface AppRuntimeConfig {
  test: boolean
  navigationBenchmark: boolean
  recentFiles: boolean
  showChrome: boolean
  showRulers: boolean
  /** Test runs show the minimap only when asked with `minimap`, so their captures stay as drawn. */
  showMinimap: boolean
  collaborationTransport: CollaborationTransportMode
  collaborationRelayURL: string | null
  /** A host's own trimmed editor, as cowork frames it (`?profile=cowork`, `src/app/cowork`). */
  profile: 'cowork' | null
  /** The phone layout a host asks for when it shows the editor full screen on a phone (`?layout=phone`). */
  layout: 'phone' | null
  /**
   * What the host draws over the phone layout's bottom edge: `chat`, cowork's message box and the
   * pill of its chat (`?dock=chat`, only with `profile=cowork&layout=phone`).
   */
  dock: 'chat' | null
}

export function parseAppRuntimeConfig(search: string): AppRuntimeConfig {
  const params = new URLSearchParams(search)
  const profile = params.get('profile') === 'cowork' ? 'cowork' : null
  const layout = params.get('layout') === 'phone' ? 'phone' : null
  return {
    test: params.has('test'),
    navigationBenchmark: params.has('navigation-benchmark'),
    recentFiles: params.has('recent-files'),
    showChrome: !params.has('no-chrome'),
    showRulers: !params.has('no-rulers'),
    showMinimap: !params.has('test') || params.has('minimap'),
    collaborationTransport: params.get('collabTransport') === 'test' ? 'test' : 'default',
    collaborationRelayURL: params.get('collabRelay'),
    profile,
    layout,
    dock: profile && layout && params.get('dock') === 'chat' ? 'chat' : null
  }
}

export const appRuntimeConfig = parseAppRuntimeConfig(IS_BROWSER ? window.location.search : '')
