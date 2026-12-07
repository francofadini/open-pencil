// cowork's phone app shows the editor full screen in a React Native WebView, where there is no
// page around it to post to. This stand-in plays that page for the embed bridge: what the editor
// posts goes to `window.ReactNativeWebView.postMessage` as JSON, and the app answers by calling
// `window.coworkPhoneHost(message)` through `injectJavaScript`. The messages are the embed
// protocol's own; files cross as `{ name, base64 }`, since the app's messages are strings.
import { fromUint8Array, toUint8Array } from 'js-base64'

import type { EmbedMessageEvent } from '@open-pencil/embed'
import { isRecord, type UnknownRecord } from '@open-pencil/std/records'

import type { EmbedderFrame } from '@/app/document/io/embedder'

/** The origin cowork's phone app names with `?embedder=`, which the editor answers. */
export const COWORK_PHONE_EMBEDDER = 'cowork-phone://app'

/** The global the phone app calls with each message for the editor. */
export const COWORK_PHONE_HOST_GLOBAL = 'coworkPhoneHost'

/** What React Native's WebView puts on the page to post to the app, as one call. */
export type NativeWebView = { send(message: string): void }

/** A file as it crosses to and from the phone app. */
export type PhoneFile = { name: string; base64: string }

/** The phone app's WebView bridge, when the editor runs inside one. */
export function nativeWebView(scope: object): NativeWebView | null {
  const bridge: unknown = Reflect.get(scope, 'ReactNativeWebView')
  if (!isRecord(bridge)) return null
  const post = bridge.postMessage
  if (typeof post !== 'function') return null
  return { send: (message) => Reflect.apply(post, bridge, [message]) }
}

/** The fields of a message that carry a file: a request's `params` and an answer's `result`. */
const FILE_HOLDERS = ['params', 'result'] as const

function isPhoneFile(value: unknown): value is PhoneFile {
  return isRecord(value) && typeof value.name === 'string' && typeof value.base64 === 'string'
}

/** `message` with each file it carries written as `{ name, base64 }`. */
export async function encodePhoneMessage(message: unknown): Promise<unknown> {
  if (!isRecord(message)) return message
  const encoded: UnknownRecord = { ...message }
  for (const field of FILE_HOLDERS) {
    const holder = message[field]
    if (!isRecord(holder) || !(holder.file instanceof File)) continue
    const bytes = new Uint8Array(await holder.file.arrayBuffer())
    const file: PhoneFile = { name: holder.file.name, base64: fromUint8Array(bytes) }
    encoded[field] = { ...holder, file }
  }
  return encoded
}

/** The phone app's `message` (an object, or its JSON) with each `{ name, base64 }` as a `File`. */
export function decodePhoneMessage(message: unknown): unknown {
  const parsed: unknown = typeof message === 'string' ? JSON.parse(message) : message
  if (!isRecord(parsed)) return parsed
  const decoded: UnknownRecord = { ...parsed }
  for (const field of FILE_HOLDERS) {
    const holder = parsed[field]
    if (!isRecord(holder) || !isPhoneFile(holder.file)) continue
    const bytes = toUint8Array(holder.file.base64)
    const file = new File([Uint8Array.from(bytes)], holder.file.name, {
      type: 'application/octet-stream'
    })
    decoded[field] = { ...holder, file }
  }
  return decoded
}

/**
 * A frame for the embed bridge whose page is the phone app: it posts through `native` and hears
 * what the app passes to `scope[COWORK_PHONE_HOST_GLOBAL]`, which it sets. Posts keep their order
 * while their files are written out.
 */
export function phoneHostFrame(native: NativeWebView, scope: object): EmbedderFrame {
  const listeners = new Set<(event: EmbedMessageEvent) => void>()
  let posting: Promise<void> = Promise.resolve()

  const parent = {
    postMessage(message: unknown) {
      posting = posting
        .then(() => encodePhoneMessage(message))
        .then((encoded) => native.send(JSON.stringify(encoded)))
        .catch((error: unknown) =>
          console.error('[cowork] A message to the phone app failed', error)
        )
    }
  }

  Reflect.set(scope, COWORK_PHONE_HOST_GLOBAL, (message: unknown) => {
    let data: unknown
    try {
      data = decodePhoneMessage(message)
    } catch (error) {
      console.error('[cowork] The phone app sent a message the editor cannot read', error)
      return
    }
    const event: EmbedMessageEvent = { data, origin: COWORK_PHONE_EMBEDDER, source: parent }
    for (const listener of listeners) listener(event)
  })

  return {
    parent,
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener)
  }
}

/** The phone app's frame when it is the page `embedder` names, else null. */
export function coworkPhoneFrame(embedder: string, scope: object): EmbedderFrame | null {
  if (embedder !== COWORK_PHONE_EMBEDDER) return null
  const native = nativeWebView(scope)
  return native ? phoneHostFrame(native, scope) : null
}
