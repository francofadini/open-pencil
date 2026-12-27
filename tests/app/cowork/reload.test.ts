import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { createDeferred } from '@open-pencil/std/async'
import { settle } from '@open-pencil/test-support/embed/windows'

import { coworkPagesOf, showCoworkPage } from '@/app/cowork/pages'
import { reloadCoworkDocument } from '@/app/cowork/reload'
import * as importedDocument from '@/app/document/io/imported-document'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { connectBridge } from '#tests/helpers/document/embedder'

const FILE = new File(['newer'], 'design.fig')

/** A design with a frame on each of its pages, whose IDs `names` keeps from one read to the next. */
function design(names: string[], from?: SceneGraph) {
  const graph = from ? copyOf(from) : new SceneGraph()
  const pages = graph.getPages()
  names.forEach((name, index) => {
    const page = pages.at(index) ?? graph.addPage(name)
    graph.updateNode(page.id, { name })
    if (page.childIds.length === 0) {
      graph.createNode('FRAME', page.id, { x: 40 * index, width: 300, height: 200 })
    }
  })
  for (const page of pages.slice(names.length)) graph.deleteNode(page.id)
  return graph
}

function copyOf(from: SceneGraph): SceneGraph {
  const graph = new SceneGraph()
  graph.rootId = from.rootId
  graph.nodes = new Map([...from.nodes].map(([id, node]) => [id, structuredClone(node)]))
  return graph
}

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
  async function connectPage() {
    const focused: (string | undefined)[] = []
    const edited: boolean[] = []
    const page = await connectBridge<EditorStore>({
      open: async () => store,
      isOpen: () => true,
      show: () => undefined,
      focus: async (_document, node) => void focused.push(node),
      reload: reloadCoworkDocument
    })
    page.on('edited', (state) => edited.push(state.edited))
    await page.open(FILE, { key: 'design' })
    const open = (file: File, node?: string) => page.open(file, { key: 'design', node })
    return { open, focused, edited }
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

  /** The newer file with a shader on the page shown whose frame it never saved. */
  function newerWithShader() {
    const imported = newer()
    const [cover] = imported.getPages()
    const node = imported.createNode('RECTANGLE', cover.id, { width: 40, height: 20 })
    const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
    imported.updateNode(node.id, {
      fills: [paint],
      pluginData: withShaderPaints(node, [paint], [shader])
    })
    return { imported, image: shader.image }
  }

  test('takes the file as saved, its shader frames drawn', async () => {
    const { open, edited } = await connectPage()
    const { imported, image } = newerWithShader()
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
    const { imported } = newerWithShader()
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
})
