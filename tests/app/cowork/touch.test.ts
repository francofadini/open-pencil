import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { Window } from 'happy-dom'
import { effectScope, shallowRef, type EffectScope } from 'vue'

import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'
import { useCanvasInput } from '@open-pencil/vue/canvas'

import { shapeCoworkDocument } from '@/app/cowork/profile'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

const SIZE = { width: 390, height: 640 }

/** What canvas input reads of a browser, from a happy-dom window, put back after the suite. */
const browser = new Window()
const BROWSER = { window: browser, MouseEvent: browser.MouseEvent }
const before = Object.keys(BROWSER).map((name) => [name, Reflect.get(globalThis, name)] as const)

beforeAll(() => void Object.assign(globalThis, BROWSER))
afterAll(async () => {
  for (const [name, value] of before) {
    if (value === undefined) Reflect.deleteProperty(globalThis, name)
    else Reflect.set(globalThis, name, value)
  }
  await browser.happyDOM.close()
})

let store: EditorStore
let scope: EffectScope

afterEach(() => {
  scope.stop()
  store.dispose()
})

/** A design with a guide of its own under a canvas that takes touches, as cowork shapes it. */
function openDesign(phone: boolean) {
  store = createEditorStore(new SceneGraph())
  store.addGuide(store.state.currentPageId, 'x', 150)
  store.markDocumentSaved()
  shapeCoworkDocument(store, phone)
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: SIZE.width,
    clientHeight: SIZE.height,
    parentElement: new EventTarget(),
    focus: () => undefined,
    getBoundingClientRect: () => ({ left: 0, top: 0, ...SIZE })
  })
  scope = effectScope()
  scope.run(() =>
    useCanvasInput(
      shallowRef(asDouble<HTMLCanvasElement>(canvas)),
      store,
      () => null,
      () => null,
      () => null
    )
  )
  const touch = (type: string, points: [number, number][]) => {
    const touches = points.map(([clientX, clientY]) => ({ clientX, clientY }))
    canvas.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), { touches, changedTouches: touches })
    )
  }
  return function swipe(from: [number, number], to: [number, number]) {
    touch('touchstart', [from])
    touch('touchmove', [to])
    touch('touchend', [])
  }
}

const guides = () =>
  store.graph
    .getNode(store.state.currentPageId)
    ?.guides.map(({ axis, position }) => [axis, position])

describe('a swipe from the edge of cowork’s editor', () => {
  test('draws no guide on a phone, and leaves the file’s own', () => {
    const swipe = openDesign(true)
    swipe([3, 300], [220, 300])
    swipe([200, 3], [200, 300])
    expect(guides()).toEqual([['x', 150]])
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('still drags one out of the rulers beside the desktop chat', () => {
    const swipe = openDesign(false)
    swipe([3, 300], [220, 300])
    expect(guides()).toEqual([
      ['x', 150],
      ['x', 220]
    ])
  })
})
