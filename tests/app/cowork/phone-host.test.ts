import { describe, expect, test } from 'bun:test'

import { readEmbedderOrigin, serveEmbedder } from '@open-pencil/embed'
import { createDeferred } from '@open-pencil/std/async'
import { isRecord } from '@open-pencil/std/records'

import {
  COWORK_PHONE_EMBEDDER,
  coworkPhoneFrame,
  decodePhoneMessage,
  encodePhoneMessage
} from '@/app/cowork/phone-host'

const BYTES = Uint8Array.from([0, 1, 2, 250, 255, 128, 64])

/** A WebView page: what the editor posts to the app lands in `posted`, parsed. */
function phonePage() {
  const posted: unknown[] = []
  const waiting: Array<(message: unknown) => void> = []
  const scope = {
    ReactNativeWebView: {
      postMessage(text: string) {
        const message: unknown = JSON.parse(text)
        const next = waiting.shift()
        if (next) next(message)
        else posted.push(message)
      }
    }
  }
  /** The next message the editor posts to the app. */
  const next = () => {
    if (posted.length > 0) return Promise.resolve(posted.shift())
    const deferred = createDeferred<unknown>()
    waiting.push(deferred.resolve)
    return deferred.promise
  }
  /** Calls the global the app reaches through `injectJavaScript`. */
  const send = (message: unknown) => {
    const host: unknown = Reflect.get(scope, 'coworkPhoneHost')
    if (typeof host !== 'function') throw new Error('coworkPhoneHost is not set')
    host(JSON.stringify(message))
  }
  return { scope, next, send }
}

describe("cowork's phone host", () => {
  test('a file crosses as { name, base64 } and comes back as the same bytes', async () => {
    const file = new File([BYTES], 'flyer.fig')
    const encoded = await encodePhoneMessage({
      openpencil: 1,
      id: 'a',
      method: 'save',
      params: { file, key: 'k' }
    })
    if (!isRecord(encoded) || !isRecord(encoded.params)) throw new Error('not a message')
    expect(encoded.params.key).toBe('k')
    expect(encoded.params.file).toEqual({ name: 'flyer.fig', base64: 'AAEC+v+AQA==' })

    const decoded = decodePhoneMessage(JSON.stringify(encoded))
    if (!isRecord(decoded) || !isRecord(decoded.params)) throw new Error('not a message')
    const back = decoded.params.file
    if (!(back instanceof File)) throw new Error('not a file')
    expect(back.name).toBe('flyer.fig')
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(BYTES)
  })

  test('answers only the app scheme inside a WebView', () => {
    const { scope } = phonePage()
    const named = `?embedder=${encodeURIComponent(COWORK_PHONE_EMBEDDER)}`
    expect(readEmbedderOrigin(named, { customSchemes: true })).toBe(COWORK_PHONE_EMBEDDER)
    expect(coworkPhoneFrame('https://host.example', scope)).toBeNull()
    expect(coworkPhoneFrame(COWORK_PHONE_EMBEDDER, {})).toBeNull()
    expect(coworkPhoneFrame(COWORK_PHONE_EMBEDDER, scope)).not.toBeNull()
  })

  test('the app opens a file and keeps what the editor saves, over strings', async () => {
    const page = phonePage()
    const frame = coworkPhoneFrame(COWORK_PHONE_EMBEDDER, page.scope)
    if (!frame) throw new Error('no frame')
    const opened = createDeferred<File>()
    const connection = serveEmbedder({
      origin: COWORK_PHONE_EMBEDDER,
      listener: frame,
      page: frame.parent,
      handlers: {
        open: ({ file }) => {
          opened.resolve(file)
          return {}
        },
        identity: () => ({})
      }
    })
    expect(await page.next()).toEqual({ openpencil: 1, event: 'ready', data: {} })

    const base64 = 'AAEC+v+AQA=='
    page.send({
      openpencil: 1,
      id: 'o1',
      method: 'open',
      params: { file: { name: 'a.fig', base64 }, key: 'a' }
    })
    const file = await opened.promise
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(BYTES)
    expect(await page.next()).toEqual({ openpencil: 1, reply: 'o1', result: {} })

    const saved = connection.request('save', { file: new File([BYTES], 'a.fig'), key: 'a' })
    const request = await page.next()
    if (!isRecord(request) || typeof request.id !== 'string') throw new Error('not a request')
    expect(request).toMatchObject({
      method: 'save',
      params: { key: 'a', file: { name: 'a.fig', base64 } }
    })
    page.send({ openpencil: 1, reply: request.id, result: {} })
    expect(await saved).toEqual({})
    connection.close()
  })

  test('the app asks for a picture and gets its bytes; a format the menu lacks is refused', async () => {
    const page = phonePage()
    const frame = coworkPhoneFrame(COWORK_PHONE_EMBEDDER, page.scope)
    if (!frame) throw new Error('no frame')
    const connection = serveEmbedder({
      origin: COWORK_PHONE_EMBEDDER,
      listener: frame,
      page: frame.parent,
      handlers: {
        exportAs: ({ format }) => ({ file: new File([BYTES], `Flyer.${format}`) })
      }
    })
    expect(await page.next()).toEqual({ openpencil: 1, event: 'ready', data: {} })

    page.send({ openpencil: 1, id: 'e1', method: 'exportAs', params: { format: 'png' } })
    expect(await page.next()).toEqual({
      openpencil: 1,
      reply: 'e1',
      result: { file: { name: 'Flyer.png', base64: 'AAEC+v+AQA==' } }
    })

    page.send({ openpencil: 1, id: 'e2', method: 'exportAs', params: { format: 'gif' } })
    expect(await page.next()).toMatchObject({
      openpencil: 1,
      reply: 'e2',
      error: expect.any(String)
    })
    connection.close()
  })
})
