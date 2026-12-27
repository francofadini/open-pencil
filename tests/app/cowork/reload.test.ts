import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { coworkPagesOf, showCoworkPage } from '@/app/cowork/pages'
import { reloadCoworkDocument } from '@/app/cowork/reload'
import { createEditorStore } from '@/app/editor/session'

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

  test('keeps edits not saved yet, also those made while the file is read', async () => {
    const reading = createDeferred<SceneGraph>()
    read.mockReturnValue(reading.promise)
    const reloading = reloadCoworkDocument(store, FILE)
    const [cover] = store.graph.getPages()
    store.renamePage(cover.id, 'My cover')
    reading.resolve(design(['Cover', 'City map'], store.graph))
    await reloading
    expect(store.graph.getPages().map(({ name }) => name)).toEqual(['My cover', 'Map'])

    await reloadCoworkDocument(store, FILE)
    expect(read).toHaveBeenCalledTimes(1)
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
