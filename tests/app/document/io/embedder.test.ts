import { describe, expect, test } from 'bun:test'

import { reactive, ref, type Ref } from 'vue'

import { connectOpenPencil, DOCUMENT_NOT_OPEN } from '@open-pencil/embed'
import { createDeferred } from '@open-pencil/std/async'
import { FakeWindow, pair, settle } from '@open-pencil/test-support/embed/windows'

import { startEmbedderBridge, type EmbeddedDocument } from '@/app/document/io/embedder'
import type { DocumentKeeper } from '@/app/document/io/types'

const PAGE = 'https://host.example'
const APP = 'https://design.example'

async function harness({
  tabOpen = true,
  opening = Promise.resolve(),
  onOpening = () => undefined
}: { tabOpen?: boolean; opening?: Promise<unknown>; onOpening?: () => void } = {}) {
  const pageWindow = new FakeWindow(PAGE)
  const appWindow = new FakeWindow(APP)
  const { toPage, toFrame } = pair(pageWindow, appWindow)
  const kept: File[] = []
  const connecting = connectOpenPencil(
    { contentWindow: toFrame, src: `${APP}/?embedder=${PAGE}` },
    {
      listener: pageWindow,
      save: ({ file }) => {
        kept.push(file)
        return {}
      }
    }
  )
  const edited = ref(false)
  const opened: string[] = []
  let keeper: DocumentKeeper | null = null
  const document: EmbeddedDocument = {
    state: { documentName: 'Design', documentKind: 'design', autosaveEnabled: false },
    hasUnsavedChanges: () => edited.value,
    saveFigFile: async () => true,
    saveFigFileCopy: async (write) => {
      await write(new Uint8Array([1, 2, 3]))
      edited.value = false
      return true
    },
    setKeptDocumentSource: (next) => {
      keeper = next
    }
  }
  const stop = startEmbedderBridge(PAGE, Object.assign(appWindow, { parent: toPage }), {
    open: async (file) => {
      onOpening()
      await opening
      opened.push(`${file.name}:${file.size}`)
      return document
    },
    isOpen: () => tabOpen
  })
  const page = await connecting
  return { page, edited, opened, kept, keeper: () => keeper, stop, appWindow }
}

describe('startEmbedderBridge', () => {
  test('opens the page’s file and saves it back through the page', async () => {
    const { page, edited, opened, kept, keeper } = await harness()
    const names: string[] = []
    const edits: boolean[] = []
    page.on('opened', ({ name }) => names.push(name))
    page.on('edited', (event) => edits.push(event.edited))

    await page.open(new File(['abcd'], 'design.fig'), { save: true })
    expect(opened).toEqual(['design.fig:4'])
    await settle()
    expect(names).toEqual(['Design'])

    edited.value = true
    await settle()
    await keeper()?.keep(new File(['saved'], 'design.fig'))
    expect(await kept[0]?.text()).toBe('saved')
    expect(edits).toEqual([true])
  })

  test('leaves saving to the document when the page keeps nothing', async () => {
    const { page, keeper } = await harness()
    await page.open(new File(['abcd'], 'design.fig'))
    expect(keeper()).toBeNull()
  })

  test('exports the open document as a .fig file', async () => {
    const { page, edited } = await harness()
    await page.open(new File(['abcd'], 'design.fig'))
    edited.value = true
    const file = await page.export()
    expect(file.name).toBe('Design.fig')
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3])
  })

  test('refuses an export before an open, or after its tab closed', async () => {
    const first = await harness()
    await expect(first.page.export()).rejects.toThrow('No document is open')

    const closed = await harness({ tabOpen: false })
    await closed.page.open(new File(['abcd'], 'design.fig'))
    await expect(closed.page.export()).rejects.toThrow('No document is open')
  })

  test('stays quiet about a file that finishes opening after it stopped', async () => {
    const opening = createDeferred<undefined>()
    const entered = createDeferred<undefined>()
    const { page, edited, opened, stop, appWindow } = await harness({
      opening: opening.promise,
      onOpening: () => entered.resolve(undefined)
    })
    const heard: string[] = []
    page.on('opened', () => heard.push('opened'))
    page.on('edited', () => heard.push('edited'))
    void page.open(new File(['abcd'], 'design.fig')).catch(() => undefined)
    await entered.promise
    stop()
    opening.resolve(undefined)
    await settle()
    edited.value = true
    await settle()
    expect(opened).toEqual(['design.fig:4'])
    expect(heard).toEqual([])
    expect(appWindow.listening).toBe(0)
  })
})

/** A frame whose documents are separate tabs, each saved through its keeper, as the editor's are. */
async function tabsHarness() {
  const pageWindow = new FakeWindow(PAGE)
  const appWindow = new FakeWindow(APP)
  const { toPage, toFrame } = pair(pageWindow, appWindow)
  const kept: Array<{ key: string | undefined; name: string }> = []
  const connecting = connectOpenPencil(
    { contentWindow: toFrame, src: `${APP}/?embedder=${PAGE}` },
    {
      listener: pageWindow,
      save: ({ file, key }) => {
        kept.push({ key, name: file.name })
        return {}
      }
    }
  )
  type TabDocument = EmbeddedDocument & { edited: Ref<boolean>; id: number }
  const open = new Set<TabDocument>()
  const shown: number[] = []
  let made = 0
  function makeDocument(name: string): TabDocument {
    let keeper: DocumentKeeper | null = null
    const edited = ref(false)
    const document: TabDocument = {
      id: ++made,
      edited,
      state: reactive({ documentName: name, documentKind: 'design', autosaveEnabled: false }),
      hasUnsavedChanges: () => edited.value,
      saveFigFile: async () => {
        await keeper?.keep(new File(['saved'], `${name}.fig`))
        edited.value = false
        return keeper !== null
      },
      saveFigFileCopy: async () => true,
      setKeptDocumentSource: (next) => {
        keeper = next
      }
    }
    open.add(document)
    return document
  }
  startEmbedderBridge(PAGE, Object.assign(appWindow, { parent: toPage }), {
    open: async (file) => makeDocument(file.name.replace(/\.fig$/, '')),
    isOpen: (document) => open.has(document),
    show: (document) => shown.push(document.id),
    create: async (_kind, name) => makeDocument(name),
    close: async (document) => {
      open.delete(document)
    }
  })
  return { page: await connecting, kept, open, shown }
}

describe('documents the page keeps by key', () => {
  test('each keeps its own tab, autosaves, and saves under its key', async () => {
    const { page, kept, open, shown } = await tabsHarness()
    const edits: Array<[string | undefined, boolean]> = []
    page.on('edited', ({ key, edited }) => edits.push([key, edited]))

    await page.open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
    await page.request('create', { kind: 'design', name: 'Poster', key: '.canvas/poster.fig' })
    expect(kept).toEqual([{ key: '.canvas/poster.fig', name: 'Poster.fig' }])
    await page.open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
    expect(open.size).toBe(2)
    expect(shown).toEqual([1])

    const [flyer, poster] = [...open]
    expect([flyer?.state.autosaveEnabled, poster?.state.autosaveEnabled]).toEqual([true, true])
    if (flyer) flyer.edited.value = true
    await settle()
    await flyer?.saveFigFile()
    await settle()
    expect(kept.at(-1)).toEqual({ key: '.canvas/flyer.fig', name: 'flyer.fig' })
    expect(edits).toEqual([
      ['.canvas/flyer.fig', true],
      ['.canvas/flyer.fig', false]
    ])

    await page.request('close', { key: '.canvas/flyer.fig' })
    expect(open.size).toBe(1)
    // An empty file for a key no longer open is refused, so the page sends the real one.
    await expect(
      page.open(new File([], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
    ).rejects.toThrow(DOCUMENT_NOT_OPEN)
    await page.open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
    expect(open.size).toBe(2)
  })
})
