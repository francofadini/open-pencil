import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import * as figModule from '@open-pencil/core/io/formats/fig'
import { expectDefined } from '@open-pencil/test-support/assert'
import { settle } from '@open-pencil/test-support/embed/windows'

import { reloadCoworkDocument } from '@/app/cowork/reload'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { discardCanvasDrag } from '#vue/canvas/pointer/drag'
import { handleMoveMove, handleMoveUp } from '#vue/shared/input/move/drag'
import { createSelectionMoveDrag } from '#vue/shared/input/select/move'

import { design } from '#tests/helpers/document/designs'
import { connectBridge } from '#tests/helpers/document/embedder'

const FILE = new File(['newer'], 'design.fig')

describe('a newer file sent while the person types or drags', () => {
  let store: EditorStore
  let read = vi.spyOn(figModule, 'readFigFile')

  beforeEach(() => {
    read = vi.spyOn(figModule, 'readFigFile')
    store = createEditorStore(design(['Cover', 'Map']))
    store.markDocumentSaved()
    // No canvas draws here, so every frame counts as shown.
    const drawn = Number.MAX_SAFE_INTEGER
    store.preparationController.acknowledgePresentation({
      renderVersion: drawn,
      sceneVersion: drawn
    })
  })

  afterEach(() => {
    store.dispose()
    vi.restoreAllMocks()
  })

  /** The page around the editor, which keeps `store` under the key `design`. */
  async function connectPage() {
    const page = await connectBridge<EditorStore>({
      open: async () => store,
      isOpen: () => true,
      show: () => undefined,
      reload: reloadCoworkDocument
    })
    await page.open(FILE, { key: 'design' })
    return { page }
  }

  const pageNames = () => store.graph.getPages().map(({ name }) => name)
  const renameCover = () => store.renamePage(store.graph.getPages()[0].id, 'My cover')
  const newer = () => design(['Cover', 'City map'], store.graph)

  const plain = { key: 'design' } as const
  const exported = { key: 'design', discard: 'exported' } as const
  let renderer: SkiaRenderer | undefined

  beforeEach(() => {
    vi.spyOn(figModule, 'exportFigFile').mockResolvedValue(new Uint8Array([1]))
  })
  afterEach(() => {
    renderer?.destroy()
    renderer = undefined
  })

  const textOf = (id: string) => store.graph.getNode(id)?.text

  /** A text open to type in, as on a canvas, and the computer's file with its own words in it. */
  async function editText() {
    const ck = await getCanvasKit()
    renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
    await renderer.loadFonts()
    store.setCanvasKit(ck, renderer)
    const cover = store.graph.getPages()[0]
    const { id } = store.graph.createNode('TEXT', cover.id, { text: 'Hello', width: 100 })
    await settle()
    store.markDocumentSaved()
    const imported = newer()
    imported.updateNode(id, { text: 'From the computer' })
    read.mockResolvedValue(imported)
    store.startTextEditing(id)
    /** Types as the canvas does: into the open text and, with each key, into the document. */
    const type = (text: string) => {
      const editor = expectDefined(store.textEditor, 'text editor')
      editor.insert(text, expectDefined(store.graph.getNode(id), 'text'))
      store.updateTextEditNode(id, { text: editor.state?.text })
    }
    return { id, type }
  }

  /** The file is in as it came, and ending the text edit now writes nothing over it. */
  function expectNewerText(id: string) {
    expect(store.state.editingTextId).toBeNull()
    expect(store.textEditor?.isActive).toBe(false)
    store.commitTextEdit()
    expect(textOf(id)).toBe('From the computer')
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(store.undo.canUndo).toBe(false)
  }

  test('closes a text open with nothing typed', async () => {
    const { page } = await connectPage()
    const { id } = await editText()
    await page.open(FILE, plain)
    expectNewerText(id)
  })

  test('closes a text whose typing the last export has', async () => {
    const { page } = await connectPage()
    const { id, type } = await editText()
    type(' there')
    await page.export()
    await settle()
    await page.open(FILE, exported)
    expectNewerText(id)
  })

  test('keeps typing not exported, with its text still open', async () => {
    const { page } = await connectPage()
    const { id, type } = await editText()
    type(' there')
    await expect(page.open(FILE, plain)).rejects.toThrow('unsaved-edits')
    await expect(page.open(FILE, exported)).rejects.toThrow('unsaved-edits')
    await page.export()
    await settle()
    type(' you')
    await expect(page.open(FILE, exported)).rejects.toThrow('unsaved-edits')
    expect(read).not.toHaveBeenCalled()
    expect(store.state.editingTextId).toBe(id)
    expect(textOf(id)).toBe('Hello there you')
  })

  test.each([plain, exported])('keeps typing done while the file is read: %o', async (params) => {
    const { page } = await connectPage()
    const { id, type } = await editText()
    if (params === exported) {
      type(' there')
      await page.export()
      await settle()
    }
    const imported = newer()
    read.mockImplementation(async () => {
      type('!')
      return imported
    })
    await expect(page.open(FILE, params)).rejects.toThrow('unsaved-edits')
    expect(store.state.editingTextId).toBe(id)
    expect(textOf(id)).toEndWith('!')
  })

  const frame = () => store.graph.getChildren(store.graph.getPages()[0].id)[0]

  /** Drags the frame 100 to the right without letting go, on a canvas that hears the editor. */
  function dragFrame(duplicate = false) {
    store.select([frame().id])
    const drag = createSelectionMoveDrag(30, 30, 30, 30, store, duplicate)
    let held = true
    store.onEditorEvent('gesture:cancelled', () => {
      if (held) discardCanvasDrag(drag, store)
      held = false
    })
    handleMoveMove(drag, 130, 30, 130, 30, store, { ctrlKey: true })
    return {
      letGo: () => {
        if (held) handleMoveUp(drag, store)
        held = false
      }
    }
  }

  test.each([plain, exported])('ends a drag, which moves nothing after: %o', async (params) => {
    const { page } = await connectPage()
    if (params === exported) {
      renameCover()
      await page.export()
      await settle()
    }
    read.mockResolvedValue(newer())
    const { letGo } = dragFrame()
    expect(frame().x).toBe(100)
    await page.open(FILE, params)
    letGo()
    expect(pageNames()).toEqual(['Cover', 'City map'])
    expect(frame().x).toBe(0)
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test.each([plain, exported])('keeps a drag let go before the file is in: %o', async (params) => {
    const { page } = await connectPage()
    if (params === exported) {
      renameCover()
      await page.export()
      await settle()
    }
    const imported = newer()
    const { letGo } = dragFrame()
    read.mockImplementation(async () => {
      letGo()
      return imported
    })
    await expect(page.open(FILE, params)).rejects.toThrow('unsaved-edits')
    expect(frame().x).toBe(100)
    expect(store.graph === imported).toBe(false)
  })

  test('keeps the copies a drag in progress made', async () => {
    const { page } = await connectPage()
    dragFrame(true)
    await expect(page.open(FILE, plain)).rejects.toThrow('unsaved-edits')
    expect(store.graph.getPages()[0].childIds).toHaveLength(2)
  })
})
