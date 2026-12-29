import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
  clearDockedCanvas,
  followDockedView,
  keepFittedOnLayer,
  nudgeDockedView,
  resizeDockedCanvas,
  returnNudgedView
} from '@/app/cowork/docked-view'

const TALL = [402, 640] as const
const SHORT = [402, 320] as const

/** A design with a poster on its first page and a wide banner on its second, fitted when tall. */
function openDesign() {
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  const poster = graph.createNode('FRAME', first.id, { x: 100, y: 50, width: 320, height: 450 })
  const second = graph.addPage('Banner')
  graph.createNode('FRAME', second.id, { width: 600, height: 200 })
  const editor = createEditor({ graph })
  editor.setViewportSize(...TALL)
  followDockedView(editor)
  editor.zoomToFit()
  const view = () => {
    const { panX, panY, zoom } = editor.state
    return { panX, panY, zoom }
  }
  /** The design point at the middle of the canvas. */
  const centre = () => {
    const { width, height } = editor.getViewportSize()
    return editor.screenToCanvas(width / 2, height / 2)
  }
  return { editor, view, centre, poster, pages: [first.id, second.id] as const }
}

describe('the view over cowork’s docked chat', () => {
  test('a fitted design is fitted to each size, and the earlier size gives its view back', () => {
    const { editor, view } = openDesign()
    const before = view()
    resizeDockedCanvas(editor, ...SHORT)
    expect(view()).toEqual(editor.viewportFitted())
    expect(view().zoom).toBeLessThan(before.zoom)
    resizeDockedCanvas(editor, ...TALL)
    expect(view()).toEqual(before)
  })

  test('a design that grew while fitted is still fitted whole', () => {
    const { editor, view, poster } = openDesign()
    editor.graph.updateNode(poster.id, { height: 900 })
    resizeDockedCanvas(editor, ...SHORT)
    expect(view()).toEqual(editor.viewportFitted())
  })

  test('a view the person moved keeps its scale and its centre', () => {
    const { editor, view, centre } = openDesign()
    editor.applyZoom(-100, 50, 80)
    editor.pan(13, -7)
    const before = { view: view(), centre: centre() }
    resizeDockedCanvas(editor, ...SHORT)
    expect(view().zoom).toBe(before.view.zoom)
    expect(centre().x).toBeCloseTo(before.centre.x)
    expect(centre().y).toBeCloseTo(before.centre.y)
    resizeDockedCanvas(editor, ...TALL)
    expect(view()).toEqual(before.view)
  })

  test('a chat box over the canvas fits a fitted design above it', () => {
    const { editor, view } = openDesign()
    const before = { view: view(), chrome: editor.getViewportChrome() }
    editor.setViewportChrome({ ...before.chrome, bottom: before.chrome.bottom + 100 })
    clearDockedCanvas(editor, 100)
    expect(view()).toEqual(editor.viewportFitted())
    expect(view()).not.toEqual(before.view)
    editor.setViewportChrome(before.chrome)
    clearDockedCanvas(editor, -100)
    expect(view()).toEqual(before.view)
  })

  test('a chat box over the canvas moves a view the person moved by half of it', () => {
    const { editor, view } = openDesign()
    editor.applyZoom(-100, 50, 80)
    const before = view()
    clearDockedCanvas(editor, 100)
    expect(view()).toEqual({ ...before, panY: before.panY - 50 })
    clearDockedCanvas(editor, -100)
    expect(view()).toEqual(before)
  })

  test('the same size again leaves the view alone', () => {
    const { editor, view, poster } = openDesign()
    const before = view()
    editor.graph.updateNode(poster.id, { height: 900 })
    resizeDockedCanvas(editor, ...TALL)
    expect(view()).toEqual(before)
  })

  test('a layer the design opened on is fitted again', () => {
    const { editor, view } = openDesign()
    const fitLayer = () => {
      editor.zoomToBounds(100, 50, 150, 100)
      return 'moved' as const
    }
    fitLayer()
    keepFittedOnLayer(editor, fitLayer)
    const before = view()
    resizeDockedCanvas(editor, ...SHORT)
    expect(view().zoom).toBeLessThan(before.zoom)
    resizeDockedCanvas(editor, ...TALL)
    expect(view()).toEqual(before)
  })

  test('a page left fitted is fitted when it comes back at another size', async () => {
    const { editor, view, pages } = openDesign()
    await editor.switchPage(pages[1])
    resizeDockedCanvas(editor, ...SHORT)
    await editor.switchPage(pages[0])
    expect(view()).toEqual(editor.viewportFitted())
  })

  test('making room for a comment card is undone when it closes, also after a resize', () => {
    const { editor, view } = openDesign()
    const before = view()
    nudgeDockedView(editor, -120)
    resizeDockedCanvas(editor, ...SHORT)
    resizeDockedCanvas(editor, ...TALL)
    expect(view().panY).toBeCloseTo(before.panY - 120)
    returnNudgedView(editor)
    expect(view().panY).toBeCloseTo(before.panY)

    nudgeDockedView(editor, -120)
    editor.pan(0, 40)
    const moved = view()
    returnNudgedView(editor)
    expect(view()).toEqual(moved)
  })
})
