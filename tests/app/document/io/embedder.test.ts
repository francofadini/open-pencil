import { describe, expect, test } from 'bun:test'

import { reactive, ref, type Ref } from 'vue'

import { connectOpenPencil, DOCUMENT_NOT_OPEN } from '@open-pencil/embed'
import { createDeferred } from '@open-pencil/std/async'
import { FakeWindow, pair, settle } from '@open-pencil/test-support/embed/windows'

import { embedKeyOf, setEmbedKey } from '@/app/document/io/embed-keys'
import {
  startEmbedderBridge,
  type EmbeddedDocument,
  type EmbedderIo
} from '@/app/document/io/embedder'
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
  const document = makeStubDocument('Design', {
    hasUnsavedChanges: () => edited.value,
    saveFigFileCopy: async (write) => {
      await write(new Uint8Array([1, 2, 3]))
      edited.value = false
      return true
    },
    setKeptDocumentSource: (next) => {
      keeper = next
    }
  })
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
  const kept: Array<{ key: string | undefined; name: string }> = []
  type TabDocument = EmbeddedDocument & { edited: Ref<boolean>; id: number }
  const open = new Set<TabDocument>()
  const shown: number[] = []
  let made = 0
  function makeDocument(name: string): TabDocument {
    let keeper: DocumentKeeper | null = null
    const edited = ref(false)
    const document: TabDocument = {
      ...makeStubDocument(name, {
        hasUnsavedChanges: () => edited.value,
        saveFigFile: async () => {
          await keeper?.keep(new File(['saved'], `${name}.fig`))
          edited.value = false
          return keeper !== null
        },
        setKeptDocumentSource: (next) => {
          keeper = next
        }
      }),
      id: ++made,
      edited
    }
    open.add(document)
    return document
  }
  const page = await connectBridge(
    {
      open: async (file) => makeDocument(file.name.replace(/\.fig$/, '')),
      isOpen: (document) => open.has(document),
      show: (document) => shown.push(document.id),
      create: async (_kind, name) => makeDocument(name),
      close: async (document) => {
        open.delete(document)
      }
    },
    ({ file, key }) => {
      kept.push({ key, name: file.name })
      return {}
    }
  )
  return { page, kept, open, shown }
}

function makeStubDocument(
  name: string,
  overrides: Partial<EmbeddedDocument> = {}
): EmbeddedDocument {
  return {
    state: reactive({ documentName: name, documentKind: 'design', autosaveEnabled: false }),
    hasUnsavedChanges: () => false,
    saveFigFile: async () => true,
    saveFigFileCopy: async () => true,
    setKeptDocumentSource: () => undefined,
    ...overrides
  }
}

const unusedOpen = async (): Promise<EmbeddedDocument> => {
  throw new Error('unused')
}

function tabStateIo(openTabs: Set<EmbeddedDocument>, shown?: EmbeddedDocument[]) {
  return {
    isOpen: (doc: EmbeddedDocument) => openTabs.has(doc),
    show: (doc: EmbeddedDocument) => {
      shown?.push(doc)
    },
    close: async (doc: EmbeddedDocument) => {
      openTabs.delete(doc)
    }
  }
}

async function connectBridge<Document extends EmbeddedDocument>(
  io: EmbedderIo<Document>,
  save: (request: {
    file: File
    key?: string
  }) => Record<string, never> | Promise<Record<string, never>> = () => ({})
) {
  const pageWindow = new FakeWindow(PAGE)
  const appWindow = new FakeWindow(APP)
  const { toPage, toFrame } = pair(pageWindow, appWindow)
  const connecting = connectOpenPencil(
    { contentWindow: toFrame, src: `${APP}/?embedder=${PAGE}` },
    { listener: pageWindow, save }
  )
  startEmbedderBridge(PAGE, Object.assign(appWindow, { parent: toPage }), io)
  return connecting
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

  test('binds keeper, autosave, and embedKey in onDocumentReady before open finishes', async () => {
    const kept: Array<{ key: string | undefined; text: string }> = []
    const presentation = createDeferred<undefined>()
    const ready = createDeferred<undefined>()
    let keeper: DocumentKeeper | null = null
    const doc = makeStubDocument('Flyer', {
      setKeptDocumentSource: (next) => {
        keeper = next
      }
    })
    const page = await connectBridge(
      {
        open: async (_file, options) => {
          options?.onDocumentReady?.(doc)
          ready.resolve(undefined)
          await presentation.promise
          return doc
        },
        isOpen: () => true,
        show: () => undefined
      },
      async ({ file, key }) => {
        kept.push({ key, text: await file.text() })
        return {}
      }
    )

    const opening = page.open(new File(['fig'], 'flyer.fig'), {
      save: true,
      key: '.canvas/flyer.fig'
    })
    await ready.promise

    // Before presentation finishes, keeper, autosaveEnabled, and embedKey are already bound.
    expect(doc.state.autosaveEnabled).toBe(true)
    expect(embedKeyOf(doc)).toBe('.canvas/flyer.fig')
    expect(keeper).not.toBeNull()
    await keeper?.keep(new File(['autosaved'], 'flyer.fig'))
    expect(kept).toEqual([{ key: '.canvas/flyer.fig', text: 'autosaved' }])

    presentation.resolve(undefined)
    await opening
  })

  test('deduplicates concurrent opens for the same key into a single tab', async () => {
    const releaseOpen = createDeferred<undefined>()
    const entered = createDeferred<undefined>()
    const created: EmbeddedDocument[] = []
    const shown: EmbeddedDocument[] = []
    const page = await connectBridge({
      open: async (file, options) => {
        const doc = makeStubDocument(file.name)
        created.push(doc)
        options?.onDocumentReady?.(doc)
        entered.resolve(undefined)
        await releaseOpen.promise
        return doc
      },
      isOpen: (doc) => created.includes(doc),
      show: (doc) => shown.push(doc)
    })

    const first = page.open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
    await entered.promise
    const second = page.open(new File(['a'], 'flyer.fig'), {
      save: true,
      key: '.canvas/flyer.fig'
    })

    releaseOpen.resolve(undefined)
    await Promise.all([first, second])

    expect(created).toHaveLength(1)
    expect(shown).toEqual(created)
  })

  test('closes cleanly without leaving an orphan tab if close arrives mid-open', async () => {
    const releaseBeforeReady = createDeferred<undefined>()
    const entered = createDeferred<undefined>()
    const openTabs = new Set<EmbeddedDocument>()
    const page = await connectBridge({
      open: async (file, options) => {
        entered.resolve(undefined)
        await releaseBeforeReady.promise
        const doc = makeStubDocument(file.name)
        openTabs.add(doc)
        options?.onDocumentReady?.(doc)
        return doc
      },
      isOpen: (doc) => openTabs.has(doc),
      show: () => undefined,
      close: async (doc) => {
        openTabs.delete(doc)
      }
    })

    const opening = page.open(new File(['a'], 'flyer.fig'), {
      save: true,
      key: '.canvas/flyer.fig'
    })
    await entered.promise

    await page.request('close', { key: '.canvas/flyer.fig' })
    releaseBeforeReady.resolve(undefined)
    await opening

    expect(openTabs.size).toBe(0)
  })

  test('uses findByKey as a safety net to avoid opening a duplicate tab', async () => {
    const preExisting = makeStubDocument('Existing')
    setEmbedKey(preExisting, '.canvas/flyer.fig')
    let openCalls = 0
    const shown: EmbeddedDocument[] = []
    const page = await connectBridge({
      open: async () => {
        openCalls += 1
        return preExisting
      },
      isOpen: (doc) => doc === preExisting,
      findByKey: (key) => (embedKeyOf(preExisting) === key ? preExisting : null),
      show: (doc) => shown.push(doc)
    })

    await page.open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })

    expect(openCalls).toBe(0)
    expect(shown).toEqual([preExisting])
    expect(preExisting.state.autosaveEnabled).toBe(true)
  })

  test('cleans up tracking if io.open rejects after onDocumentReady', async () => {
    const doc = makeStubDocument('Broken')
    const page = await connectBridge({
      open: async (_file, options) => {
        options?.onDocumentReady?.(doc)
        throw new Error('prepare failed')
      },
      isOpen: () => true,
      show: () => undefined
    })

    await expect(
      page.open(new File(['a'], 'broken.fig'), { save: true, key: '.canvas/broken.fig' })
    ).rejects.toThrow('prepare failed')
    expect(embedKeyOf(doc)).toBeUndefined()
    await expect(
      page.open(new File([], 'broken.fig'), { save: true, key: '.canvas/broken.fig' })
    ).rejects.toThrow(DOCUMENT_NOT_OPEN)
  })

  test('serializes remaining callers without duplicating tabs when an in-flight open fails or is closed', async () => {
    for (const mode of ['fail', 'close'] as const) {
      const firstEntered = createDeferred<undefined>()
      const releaseFirst = createDeferred<undefined>()
      const secondEntered = createDeferred<undefined>()
      const releaseSecond = createDeferred<undefined>()
      let calls = 0
      const openTabs = new Set<EmbeddedDocument>()
      const shown: EmbeddedDocument[] = []
      const page = await connectBridge({
        open: async (file, options) => {
          const call = ++calls
          if (call === 1) {
            firstEntered.resolve(undefined)
            await releaseFirst.promise
            if (mode === 'fail') throw new Error('transient open failure')
          } else if (call === 2) {
            secondEntered.resolve(undefined)
            await releaseSecond.promise
          }
          const doc = makeStubDocument(`${file.name}#${call}`)
          openTabs.add(doc)
          options?.onDocumentReady?.(doc)
          return doc
        },
        ...tabStateIo(openTabs, shown)
      })

      const first = page
        .open(new File(['a'], 'flyer.fig'), { save: true, key: '.canvas/flyer.fig' })
        .then(
          () => 'ok',
          (error: unknown) => (error instanceof Error ? error.message : String(error))
        )
      await firstEntered.promise

      const opts = { save: true, key: '.canvas/flyer.fig' }
      const second = page.open(new File(['a'], 'flyer.fig'), opts)
      const third = page.open(new File(['a'], 'flyer.fig'), opts)
      await settle()

      if (mode === 'close') await page.request('close', { key: '.canvas/flyer.fig' })
      releaseFirst.resolve(undefined)

      await secondEntered.promise
      // Only one of the waiting callers started a second open; the other waits on it.
      expect(calls).toBe(2)

      releaseSecond.resolve(undefined)
      const [firstResult] = await Promise.all([first, second, third])

      expect(firstResult).toBe(mode === 'fail' ? 'transient open failure' : 'ok')
      expect(calls).toBe(2)
      expect(openTabs.size).toBe(1)
      expect(shown).toHaveLength(1)
    }
  })

  test('deduplicates concurrent create and open for the same key into a single tab', async () => {
    const createEntered = createDeferred<undefined>()
    const releaseCreate = createDeferred<undefined>()
    const openTabs = new Set<EmbeddedDocument>()
    const shown: EmbeddedDocument[] = []
    let openCalls = 0
    let createCalls = 0
    const page = await connectBridge({
      open: async () => {
        openCalls += 1
        throw new Error('open should not be called while create is in flight')
      },
      create: async (_kind, name, options) => {
        createCalls += 1
        let keeper: DocumentKeeper | null = null
        const doc = makeStubDocument(name, {
          saveFigFile: async () => {
            await keeper?.keep(new File(['created'], `${name}.fig`))
            return keeper !== null
          },
          setKeptDocumentSource: (next) => {
            keeper = next
          }
        })
        openTabs.add(doc)
        options?.onDocumentReady?.(doc)
        createEntered.resolve(undefined)
        await releaseCreate.promise
        return doc
      },
      ...tabStateIo(openTabs, shown)
    })

    const creating = page.request('create', {
      kind: 'design',
      name: 'Poster',
      key: '.canvas/poster.fig'
    })
    await createEntered.promise
    const opening = page.open(new File(['a'], 'poster.fig'), {
      save: true,
      key: '.canvas/poster.fig'
    })
    await settle()

    releaseCreate.resolve(undefined)
    await Promise.all([creating, opening])

    expect(createCalls).toBe(1)
    expect(openCalls).toBe(0)
    expect(openTabs.size).toBe(1)
    expect(shown).toEqual([...openTabs])
  })

  test('closes cleanly without leaving an orphan tab if close arrives mid-create', async () => {
    const createEntered = createDeferred<undefined>()
    const releaseCreate = createDeferred<undefined>()
    const openTabs = new Set<EmbeddedDocument>()
    let savedCalls = 0
    const page = await connectBridge({
      open: unusedOpen,
      create: async (_kind, name, options) => {
        createEntered.resolve(undefined)
        await releaseCreate.promise
        const doc = makeStubDocument(name, {
          saveFigFile: async () => {
            savedCalls += 1
            return true
          }
        })
        openTabs.add(doc)
        options?.onDocumentReady?.(doc)
        return doc
      },
      ...tabStateIo(openTabs)
    })

    const creating = page.request('create', {
      kind: 'design',
      name: 'Poster',
      key: '.canvas/poster.fig'
    })
    await createEntered.promise
    await page.request('close', { key: '.canvas/poster.fig' })
    releaseCreate.resolve(undefined)
    await creating

    expect(openTabs.size).toBe(0)
    expect(savedCalls).toBe(0)
  })

  test('discards tracking and closes the created tab when initial saveFigFile returns false or throws', async () => {
    for (const mode of ['false', 'throw'] as const) {
      const openTabs = new Set<EmbeddedDocument>()
      let createdDoc: EmbeddedDocument | null = null
      const page = await connectBridge({
        open: unusedOpen,
        create: async (_kind, name, options) => {
          const doc = makeStubDocument(name, {
            saveFigFile: async () => {
              if (mode === 'throw') throw new Error('disk full')
              return false
            }
          })
          createdDoc = doc
          openTabs.add(doc)
          options?.onDocumentReady?.(doc)
          return doc
        },
        ...tabStateIo(openTabs)
      })

      await expect(
        page.request('create', { kind: 'design', name: 'Broken', key: '.canvas/broken.fig' })
      ).rejects.toThrow(mode === 'throw' ? 'disk full' : '"Broken" could not be saved')

      expect(openTabs.size).toBe(0)
      expect(createdDoc).not.toBeNull()
      if (createdDoc) expect(embedKeyOf(createdDoc)).toBeUndefined()
      await expect(
        page.open(new File([], 'broken.fig'), { save: true, key: '.canvas/broken.fig' })
      ).rejects.toThrow(DOCUMENT_NOT_OPEN)
    }
  })
})
