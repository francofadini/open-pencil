import { getQuery, parseURL } from 'ufo'

import { createEmbedPort, type EmbedHandlers, type EmbedListener, type EmbedPeer } from './port'
import { frameEvents, frameMethods, pageMethods, type FrameMethods } from './protocol'

/**
 * The origin of the page an OpenPencil frame answers, from the frame's own address: its last
 * `embedder` parameter, as the browser writes origins, or null when it names none or names more
 * than an `http:` or `https:` origin. Credentials, a path, a query, or a fragment after the origin
 * are refused rather than dropped, so a typo cannot widen who the frame answers.
 */
export function readEmbedderOrigin(
  search: string,
  { customSchemes = false }: ReadEmbedderOptions = {}
): string | null {
  const value = getQuery(search).embedder
  const given = Array.isArray(value) ? value.at(-1) : value
  if (typeof given !== 'string') return null
  const { protocol, auth, host, pathname, search: query, hash } = parseURL(given)
  if (auth || !host || (pathname !== '' && pathname !== '/') || query || hash) return null
  if (protocol !== 'https:' && protocol !== 'http:') {
    if (!protocol || !customSchemes || !isCustomScheme(protocol)) return null
    // `URL` gives such an origin as "null"; a browser that registered the scheme as standard
    // writes `MessageEvent.origin` as scheme, `//`, and the host in lowercase.
    return `${protocol}//${host.toLowerCase()}`
  }
  // Written as the browser writes origins, which is what a message's origin is compared with.
  return URL.canParse(given) ? new URL(given).origin : null
}

export type ReadEmbedderOptions = {
  /**
   * Also accepts an app's own scheme, such as a desktop shell's `t3code://app`, whose pages a
   * frame may live in. Schemes the web gives other meanings stay refused.
   */
  customSchemes?: boolean
}

/** Schemes that name no app's own pages, or whose origins are opaque. */
const WEB_SCHEMES = new Set([
  'about:',
  'blob:',
  'chrome:',
  'data:',
  'file:',
  'filesystem:',
  'ftp:',
  'mailto:',
  'ws:',
  'wss:'
])

function isCustomScheme(protocol: string): boolean {
  return /^[a-z][a-z0-9+.-]*:$/.test(protocol) && !WEB_SCHEMES.has(protocol)
}

export type ServeEmbedderOptions = {
  /** The page's origin, as `readEmbedderOrigin` reads it, compared as written. */
  origin: string
  /** The frame's own window. */
  listener: EmbedListener
  /** The page around the frame: the frame's `parent`. */
  page: EmbedPeer
  /**
   * What this frame can do besides `connect`, which it always answers; whatever it leaves out,
   * the page is told is not available.
   */
  handlers: Omit<EmbedHandlers<FrameMethods>, 'connect'>
}

/**
 * The frame's side: answers the page's requests, asks the page to keep a file, and tells it
 * what happens. It says `ready` as soon as it listens, so a page that connected before the frame
 * loaded connects again.
 */
export function serveEmbedder({ origin, listener, page, handlers }: ServeEmbedderOptions) {
  const port = createEmbedPort({
    listener,
    peer: page,
    origin,
    local: frameMethods,
    remote: pageMethods,
    heard: {},
    told: frameEvents,
    handlers: { ...handlers, connect: () => ({}) }
  })
  port.tell('ready', {})
  return port
}

export type EmbedderConnection = ReturnType<typeof serveEmbedder>
