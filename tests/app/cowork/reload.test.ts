import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { settle } from '@open-pencil/test-support/embed/windows'

import { coworkPagesOf, showCoworkPage } from '@/app/cowork/pages'
import { reloadCoworkDocument } from '@/app/cowork/reload'
import * as importedDocument from '@/app/document/io/imported-document'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { design, nextTurn, withShader } from '#tests/helpers/document/designs'
import { connectBridge } from '#tests/helpers/document/embedder'

const FILE = new File(['newer'], 'design.fig')

describe('a document whose file changed on the computer', () => {
  let store: ReturnType<typeof createEditorStore>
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

  const view = () => {
    const { panX, panY, zoom, currentPageId } = store.state
    return { panX, panY, zoom, currentPageId }
  }

  async function lookAtMap() {
    const map = store.graph.getPages()[1]
    await store.switchPage(map.id)
    store.pan(31, -12)
    return view()
  }

  test('changes in place, on the same page at the same view', async () => {
    const before = await lookAtMap()
    read.mockResolvedValue(design(['Cover', 'City map'], store.graph))
    await reloadCoworkDocument(store, FILE)
    expect(coworkPagesOf(store)?.pages.map(({ name }) => name)).toEqual(['Cover', 'City map'])
    expect(view()).toEqual(before)
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('opens fitted on its first page when the one on screen is gone', async () => {
    await lookAtMap()
    read.mockResolvedValue(design(['Cover'], store.graph))
    await reloadCoworkDocument(store, FILE)
    const pages = coworkPagesOf(store)
    expect(pages?.pages).toHaveLength(1)
    expect(pages?.current).toBe(pages?.pages[0]?.id)
    expect(view()).toMatchObject(store.viewportFitted())
  })

  /** The page around the editor, which keeps `store` under the key `design`. */
  async function connectPage(save?: Parameters<typeof connectBridge>[1]) {
    const focused: (string | undefined)[] = []
    const edited: boolean[] = []
    const page = await connectBridge<EditorStore>(
      {
        open: async () => store,
        isOpen: () => true,
        show: () => undefined,
        focus: async (_document, node) => void focused.push(node),
        reload: reloadCoworkDocument
      },
      save
    )
    page.on('edited', (state) => edited.push(state.edited))
    await page.open(FILE, { key: 'design', save: save !== undefined })
    const open = (file: File, node?: string) => page.open(file, { key: 'design', node })
    return { page, open, focused, edited }
  }

  const pageNames = () => store.graph.getPages().map(({ name }) => name)
  const renameCover = () => store.renamePage(store.graph.getPages()[0].id, 'My cover')
  const newer = () => design(['Cover', 'City map'], store.graph)

  test('refuses the file by name when edits are not saved yet, and still focuses', async () => {
    const { open, focused } = await connectPage()
    renameCover()
    await expect(open(FILE)).rejects.toMatchObject({
      name: 'EmbedRequestError',
      message: 'unsaved-edits'
    })
    expect(read).not.toHaveBeenCalled()
    await open(new File([], 'design.fig'), '1:2')
    expect(focused).toEqual(['1:2'])
    expect(pageNames()).toEqual(['My cover', 'Map'])
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('refuses the file by name when an edit is made while it is read', async () => {
    const { open } = await connectPage()
    const reading = createDeferred<SceneGraph>()
    const started = createDeferred<true>()
    read.mockImplementation(() => {
      started.resolve(true)
      return reading.promise
    })
    const opening = open(FILE)
    await started.promise
    const imported = newer()
    renameCover()
    reading.resolve(imported)
    await expect(opening).rejects.toThrow('unsaved-edits')
    expect(pageNames()).toEqual(['My cover', 'Map'])
    expect(store.hasUnsavedChanges()).toBe(true)
    expect(store.state.preparation).toBeNull()
  })

  test('refuses the file when the edit comes in the very task that would put it in', async () => {
    read.mockResolvedValue(newer())
    const apply = importedDocument.applyImportedDocument
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      (editor, imported, load, options) =>
        apply(editor, imported, load, {
          ...options,
          replace: (swap) => {
            renameCover()
            options?.replace?.(swap)
          }
        })
    )
    await expect(reloadCoworkDocument(store, FILE)).rejects.toThrow('unsaved-edits')
    expect(pageNames()).toEqual(['My cover', 'Map'])
  })

  test('takes the file as saved, its shader frames drawn', async () => {
    const { open, edited } = await connectPage()
    const { imported, image } = withShader(newer())
    read.mockResolvedValue(imported)
    store.setShaderRasterizer({ render: async () => new Uint8Array([1]) })
    await open(FILE)
    await settle()
    expect(store.graph.images.has(image)).toBe(true)
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(edited).toEqual([])
  })

  test('reports an edit made right after the file is in, while shaders draw, as unsaved', async () => {
    const { open, edited } = await connectPage()
    const { imported } = withShader(newer())
    read.mockResolvedValue(imported)
    const drawing = createDeferred<Uint8Array>()
    const started = createDeferred<true>()
    store.setShaderRasterizer({
      render: () => {
        started.resolve(true)
        return drawing.promise
      }
    })
    const opening = open(FILE)
    await started.promise
    expect(store.hasUnsavedChanges()).toBe(false)
    renameCover()
    drawing.resolve(new Uint8Array([1]))
    await opening
    await settle()
    expect(pageNames()).toEqual(['My cover', 'City map'])
    expect(store.hasUnsavedChanges()).toBe(true)
    expect(edited).toEqual([true])
  })

  test('says so when a later file or another page took its place', async () => {
    const reading = createDeferred<SceneGraph>()
    read.mockReturnValueOnce(reading.promise).mockResolvedValueOnce(newer())
    const first = reloadCoworkDocument(store, FILE)
    const second = reloadCoworkDocument(store, FILE)
    reading.resolve(design(['Older'], store.graph))
    await expect(first).rejects.toThrow('interrupted')
    await second
    expect(pageNames()).toEqual(['Cover', 'City map'])

    read.mockResolvedValue(design(['Newest', 'City map'], store.graph))
    const third = reloadCoworkDocument(store, FILE)
    const switching = store.switchPage(store.graph.getPages()[1].id)
    await expect(third).rejects.toThrow('interrupted')
    await switching
    expect(pageNames()).toEqual(['Cover', 'City map'])
  })

  test('stays as it was when the file cannot be read', async () => {
    const before = await lookAtMap()
    read.mockRejectedValue(new Error('broken file'))
    await expect(reloadCoworkDocument(store, FILE)).rejects.toThrow('broken file')
    expect(view()).toEqual(before)
    expect(store.state.preparation).toBeNull()
  })

  test('shows a page by its id, fitted, and knows one it lacks', async () => {
    const [cover] = store.graph.getPages()
    await lookAtMap()
    expect(await showCoworkPage(store, cover.id)).toBe(true)
    expect(view()).toEqual({ ...store.viewportFitted(), currentPageId: cover.id })
    expect(await showCoworkPage(store, '9:99')).toBe(false)
    expect(store.state.currentPageId).toBe(cover.id)
  })

  describe('sent with discard', () => {
    const discard = { key: 'design', discard: true }

    test('is taken over unsaved edits, on the same page at the same view', async () => {
      const { page, edited } = await connectPage()
      const before = await lookAtMap()
      renameCover()
      await settle()
      read.mockResolvedValue(newer())
      await page.open(FILE, discard)
      expect(pageNames()).toEqual(['Cover', 'City map'])
      expect(view()).toEqual(before)
      expect(store.hasUnsavedChanges()).toBe(false)
      expect(store.undo.canUndo).toBe(false)
      expect(edited).toEqual([true, false])
    })

    test('is taken over an edit made while it is read', async () => {
      const { page } = await connectPage()
      const imported = newer()
      read.mockImplementation(async () => {
        renameCover()
        return imported
      })
      await page.open(FILE, discard)
      expect(pageNames()).toEqual(['Cover', 'City map'])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test('drops the drag in progress before the file is in', async () => {
      const imported = newer()
      read.mockResolvedValue(imported)
      const cancelledIn: boolean[] = []
      store.onEditorEvent('gesture:cancelled', () => cancelledIn.push(store.graph === imported))
      renameCover()
      await reloadCoworkDocument(store, FILE, { discard: true })
      expect(cancelledIn).toEqual([false])
    })

    test('leaves the edits when the file cannot be read', async () => {
      const { page } = await connectPage()
      renameCover()
      read.mockRejectedValue(new Error('Not a design'))
      await expect(page.open(FILE, discard)).rejects.toThrow('Not a design')
      expect(pageNames()).toEqual(['My cover', 'Map'])
      expect(store.hasUnsavedChanges()).toBe(true)
    })
  })

  describe('saved by the page', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    /** Lets a pending autosave come due. */
    async function waitForAutosave() {
      await settle()
      vi.advanceTimersByTime(4_000)
      // The archive is read out of its stream, and its file by the page, over a few turns.
      for (let turn = 0; turn < 10; turn++) await nextTurn()
    }

    const frame = () => store.graph.getChildren(store.graph.getPages()[0].id)[0]
    const moveFrame = (x: number) =>
      store.recordEdit({ label: 'Move' }, () => store.graph.updateNode(frame().id, { x }))

    /** A page keeping `store`, with where the frame was in each file it is asked to save. */
    async function connectSavingPage() {
      const saves: number[] = []
      // The archive holds only where the frame is, ready when `encode` says.
      const encode = vi.fn(async (x: number) => x)
      vi.spyOn(figModule, 'exportFigFileStream').mockImplementation(async (graph) => {
        const [{ x }] = graph.getChildren(graph.getPages()[0].id)
        return new Blob([String(await encode(x))]).stream()
      })
      const { page } = await connectPage(async ({ file }) => {
        saves.push(Number(await file.text()))
        return {}
      })
      return { page, saves, encode }
    }

    test('is not saved once an undo or a cancelled drag leaves it unedited', async () => {
      const { saves } = await connectSavingPage()
      moveFrame(10)
      store.undo.undo()
      await waitForAutosave()
      store.undo.beginBatch('Drag')
      moveFrame(20)
      store.undo.rollbackBatch()
      await waitForAutosave()
      expect(saves).toEqual([])
      moveFrame(30)
      await waitForAutosave()
      expect(saves).toEqual([30])
    })

    test('is saved again when the edit is undone while it is being saved', async () => {
      const { saves, encode } = await connectSavingPage()
      const encoding = createDeferred<number>()
      encode.mockImplementationOnce(() => encoding.promise)
      moveFrame(10)
      await waitForAutosave()
      store.undo.undo()
      await waitForAutosave()
      encoding.resolve(10)
      await waitForAutosave()
      await waitForAutosave()
      expect(saves).toEqual([10, 0])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test('is saved again when a drag saved half way is cancelled', async () => {
      const { saves } = await connectSavingPage()
      store.undo.beginBatch('Drag')
      moveFrame(10)
      await waitForAutosave()
      store.undo.rollbackBatch()
      await waitForAutosave()
      expect(saves).toEqual([10, 0])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test.each([
      ['undone', () => void store.undo.undo(), false],
      ['discarded', () => undefined, true]
    ])(
      'hands over no save of a design replaced once %s, only edits made since',
      async (_how, before, discard) => {
        const { page, saves, encode } = await connectSavingPage()
        const encoding = createDeferred<number>()
        encode.mockImplementationOnce(() => encoding.promise)
        moveFrame(10)
        await waitForAutosave()
        expect(encode).toHaveBeenCalledTimes(1)
        before()
        read.mockResolvedValue(newer())
        await page.open(FILE, { key: 'design', discard })
        moveFrame(50)
        encoding.resolve(10)
        await waitForAutosave()
        expect(saves).toEqual([50])
        expect(store.hasUnsavedChanges()).toBe(false)
      }
    )

    /** Has `page` export the design, whose file holds only where the frame is. */
    async function exportFrame(page: Awaited<ReturnType<typeof connectSavingPage>>['page']) {
      return Number(await (await page.export()).text())
    }

    beforeEach(() => {
      vi.spyOn(figModule, 'exportFigFile').mockImplementation(async (graph) => {
        const [{ x }] = graph.getChildren(graph.getPages()[0].id)
        return new TextEncoder().encode(String(x))
      })
    })

    test('stays edited once exported, until the save that follows is answered', async () => {
      const { page, saves } = await connectSavingPage()
      const edited: boolean[] = []
      page.on('edited', (state) => edited.push(state.edited))
      moveFrame(10)
      expect(await exportFrame(page)).toBe(10)
      await settle()
      expect(edited).toEqual([true])
      await expect(page.open(FILE, { key: 'design' })).rejects.toThrow('unsaved-edits')
      expect(frame().x).toBe(10)
      expect(saves).toEqual([])

      for (let wait = 0; wait < 5; wait++) await waitForAutosave()
      expect(saves).toEqual([10])
      expect(edited).toEqual([true, false])
      read.mockResolvedValue(newer())
      await page.open(FILE, { key: 'design' })
      expect(pageNames()).toEqual(['Cover', 'City map'])
    })

    /** Has `page` export the design, noting in `heard` its answer among the `edited` events. */
    async function exportHeard(page: Awaited<ReturnType<typeof connectSavingPage>>['page']) {
      const heard: (boolean | string)[] = []
      page.on('edited', (state) => heard.push(state.edited))
      const exporting = page.export().then(async (file) => {
        heard.push('exported')
        return Number(await file.text())
      })
      return { heard, exporting }
    }

    /** Holds the next export's file back until the test lets it go. */
    function holdExport() {
      const started = createDeferred<true>()
      const written = createDeferred<number>()
      vi.spyOn(figModule, 'exportFigFile').mockImplementationOnce(async () => {
        started.resolve(true)
        return new TextEncoder().encode(String(await written.promise))
      })
      return { started, written }
    }

    test('says edited again on the first edit after an export, once each', async () => {
      const { page } = await connectSavingPage()
      moveFrame(10)
      await settle()
      const { heard, exporting } = await exportHeard(page)
      await exporting
      await settle()
      expect(heard).toEqual(['exported'])
      moveFrame(20)
      await settle()
      moveFrame(30)
      await settle()
      expect(heard).toEqual(['exported', true])
      await exportFrame(page)
      moveFrame(40)
      await settle()
      expect(heard).toEqual(['exported', true, true])
    })

    test.each([true, false])(
      'says an edit made while exporting after the answer (edited before: %s)',
      async (editedBefore) => {
        const { page, saves } = await connectSavingPage()
        if (editedBefore) moveFrame(10)
        await settle()
        const { started, written } = holdExport()
        const { heard, exporting } = await exportHeard(page)
        await started.promise
        moveFrame(20)
        await settle()
        written.resolve(10)
        expect(await exporting).toBe(10)
        await settle()
        expect(heard).toEqual(editedBefore ? ['exported', true] : [true, 'exported', true])
        await waitForAutosave()
        expect(saves).toEqual([20])
        expect(heard.at(-1)).toBe(false)
      }
    )

    test('is saved again when what was exported is undone', async () => {
      const { page, saves } = await connectSavingPage()
      moveFrame(10)
      await settle()
      const { heard, exporting } = await exportHeard(page)
      await exporting
      store.undo.undo()
      await settle()
      expect(heard).toEqual(['exported', true])
      expect(store.hasUnsavedChanges()).toBe(true)
      await waitForAutosave()
      expect(saves).toEqual([0])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test('is saved again after an export when a save under way had an older design', async () => {
      const { page, saves, encode } = await connectSavingPage()
      const encoding = createDeferred<number>()
      encode.mockImplementationOnce(() => encoding.promise)
      moveFrame(10)
      await waitForAutosave()
      moveFrame(20)
      await exportFrame(page)
      encoding.resolve(10)
      await waitForAutosave()
      await waitForAutosave()
      expect(saves).toEqual([10, 20])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    describe('and sent a newer file for what it exported', () => {
      const exported = { key: 'design', discard: 'exported' } as const

      test('takes it, as saved', async () => {
        const { page, saves } = await connectSavingPage()
        moveFrame(10)
        await settle()
        const { heard, exporting } = await exportHeard(page)
        await exporting
        read.mockResolvedValue(newer())
        await page.open(FILE, exported)
        expect(pageNames()).toEqual(['Cover', 'City map'])
        expect(heard).toEqual(['exported', false])
        await waitForAutosave()
        expect(saves).toEqual([])
        renameCover()
        await settle()
        expect(heard).toEqual(['exported', false, true])
      })

      test('keeps an edit made since, or while it is read', async () => {
        const { page } = await connectSavingPage()
        moveFrame(10)
        await exportFrame(page)
        moveFrame(20)
        await expect(page.open(FILE, exported)).rejects.toThrow('unsaved-edits')
        expect(read).not.toHaveBeenCalled()

        await exportFrame(page)
        const imported = newer()
        read.mockImplementation(async () => {
          moveFrame(30)
          return imported
        })
        await expect(page.open(FILE, exported)).rejects.toThrow('unsaved-edits')
        expect(frame().x).toBe(30)
        expect(pageNames()).toEqual(['Cover', 'Map'])
      })

      test('keeps every unsaved edit when it exported nothing', async () => {
        const { page } = await connectSavingPage()
        moveFrame(10)
        await expect(page.open(FILE, exported)).rejects.toThrow('unsaved-edits')
      })

      test('does not count as edited by an export it replaced', async () => {
        const { page, saves } = await connectSavingPage()
        const { started, written } = holdExport()
        const { heard, exporting } = await exportHeard(page)
        await started.promise
        read.mockResolvedValue(newer())
        await page.open(FILE, { key: 'design' })
        written.resolve(0)
        await exporting
        await waitForAutosave()
        expect(heard).toEqual(['exported'])
        expect(saves).toEqual([])
      })
    })

    test('asks for no save when exported with nothing unsaved', async () => {
      const { page, saves } = await connectSavingPage()
      await exportFrame(page)
      for (let wait = 0; wait < 5; wait++) await waitForAutosave()
      expect(saves).toEqual([])
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test('is saved after an export once the page can keep it, though retries had ended', async () => {
      let refusing = true
      let asked = 0
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      vi.spyOn(figModule, 'exportFigFileStream').mockImplementation(async () =>
        new Blob(['design']).stream()
      )
      const { page } = await connectPage(() => {
        asked++
        if (refusing) throw new Error('not-saved')
        return {}
      })
      moveFrame(10)
      for (let wait = 0; wait < 30; wait++) await waitForAutosave()
      const beforeExport = asked
      for (let wait = 0; wait < 30; wait++) await waitForAutosave()
      expect(asked).toBe(beforeExport)
      expect(store.hasUnsavedChanges()).toBe(true)

      refusing = false
      await exportFrame(page)
      expect(store.hasUnsavedChanges()).toBe(true)
      for (let wait = 0; wait < 30; wait++) await waitForAutosave()
      expect(asked).toBe(beforeExport + 1)
      expect(store.hasUnsavedChanges()).toBe(false)
    })

    test('asks for no save when the design replaced was clean or its edits dropped', async () => {
      const { page, saves, encode } = await connectSavingPage()
      const encoding = createDeferred<number>()
      encode.mockImplementationOnce(() => encoding.promise)
      moveFrame(10)
      await waitForAutosave()
      read.mockResolvedValue(newer())
      await page.open(FILE, { key: 'design', discard: true })
      encoding.resolve(10)
      await waitForAutosave()
      await waitForAutosave()
      expect(saves).toEqual([])
      expect(store.hasUnsavedChanges()).toBe(false)
    })
  })
})
