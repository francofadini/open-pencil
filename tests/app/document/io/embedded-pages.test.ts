import { describe, expect, test } from 'bun:test'

import { shallowRef, type ShallowRef } from 'vue'

import { settle } from '@open-pencil/test-support/embed/windows'

import type { EmbeddedDocument, EmbeddedPages } from '@/app/document/io/embedder'

import { connectBridge, makeStubDocument, tabStateIo } from '#tests/helpers/document/embedder'

describe('a page that lists the document’s pages itself', () => {
  async function pagesHarness() {
    const openTabs = new Set<EmbeddedDocument>()
    const shownPages = new Map<EmbeddedDocument, ShallowRef<EmbeddedPages | null>>()
    const reloaded: string[] = []
    const page = await connectBridge({
      ...tabStateIo(openTabs),
      open: async (file, options) => {
        const document = makeStubDocument(file.name)
        openTabs.add(document)
        shownPages.set(document, shallowRef<EmbeddedPages | null>(null))
        options?.onDocumentReady?.(document)
        await settle()
        setPages(document, { pages: [{ id: '0:1', name: 'Cover' }], current: '0:1', kind: 'pages' })
        return document
      },
      reload: async (_document, file) => {
        reloaded.push(await file.text())
      },
      pagesOf: (document) => shownPages.get(document)?.value ?? null
    })
    const setPages = (document: EmbeddedDocument, pages: EmbeddedPages | null) => {
      const shown = shownPages.get(document)
      if (shown) shown.value = pages
    }
    const heard: string[] = []
    page.on('pages', ({ key, pages, current }) =>
      heard.push(`${key}: ${pages.map(({ name }) => name).join(', ')} @ ${current}`)
    )
    const open = (key: string, text = 'design') =>
      page.open(new File([text], `${key}.fig`), { save: true, key })
    return { page, open, heard, setPages, documents: () => [...openTabs], reloaded }
  }

  test('hears them once the document is in and when they change, never twice the same', async () => {
    const { open, heard, setPages, documents } = await pagesHarness()
    await open('a')
    await settle()
    expect(heard).toEqual(['a: Cover @ 0:1'])

    const [document] = documents()
    setPages(document, { pages: [{ id: '0:1', name: 'Cover' }], current: '0:1', kind: 'pages' })
    setPages(document, null)
    await settle()
    setPages(document, { pages: [{ id: '0:1', name: 'Cover' }], current: '0:1', kind: 'pages' })
    await settle()
    expect(heard).toHaveLength(1)

    setPages(document, {
      pages: [
        { id: '0:1', name: 'Cover' },
        { id: '0:2', name: 'Map' }
      ],
      current: '0:2',
      kind: 'pages'
    })
    await settle()
    expect(heard.slice(1)).toEqual(['a: Cover, Map @ 0:2'])
  })

  test('hears only the document in front, and again when another comes to the front', async () => {
    const { open, heard, setPages, documents } = await pagesHarness()
    await open('a')
    await open('b')
    await settle()
    const [first] = documents()
    setPages(first, { pages: [{ id: '0:1', name: 'Renamed' }], current: '0:1', kind: 'pages' })
    await settle()
    expect(heard).toEqual(['a: Cover @ 0:1', 'b: Cover @ 0:1'])
    await open('a', '')
    await settle()
    expect(heard.at(-1)).toBe('a: Renamed @ 0:1')
  })

  test('sends a changed file under a key already open, and none to only show it', async () => {
    const { open, reloaded, documents } = await pagesHarness()
    await open('a')
    await open('a', 'changed')
    await open('a', '')
    expect(reloaded).toEqual(['changed'])
    expect(documents()).toHaveLength(1)
  })
})
