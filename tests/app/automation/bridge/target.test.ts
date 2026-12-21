import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createAutomationCommandHandlers } from '@/app/automation/bridge/handlers'
import {
  forgetSessionDocument,
  rememberSessionDocument,
  selectedTabNotDocumentError,
  withSessionDocument
} from '@/app/automation/bridge/target'
import {
  closeTab,
  createHomeTab,
  createTab,
  getActiveStore,
  getActiveTabId,
  getTabsSnapshot
} from '@/app/tabs'

const { handleRequest } = createAutomationCommandHandlers(makeFigmaFromStore)

function request(command: string, args: Record<string, unknown> = {}) {
  return handleRequest(getActiveStore(), command, args) as Promise<{
    ok: boolean
    result: unknown
    target?: { documentId: string }
  }>
}

beforeEach(() => {
  // The automation FigmaAPI reads the viewport size from the window.
  Object.assign(globalThis, { window: { innerWidth: 1024, innerHeight: 768 } })
})

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

// Home carries an empty editor the window never shows as a design: an agent's edits there were
// reported as done and could never be seen.
describe('automation while the selected tab is Home', () => {
  test('lists only the documents', async () => {
    const doc = createTab()
    const home = createHomeTab()

    const response = await request('list_documents')

    const { documents } = response.result as { documents: { id: string }[] }
    const ids = documents.map((entry) => entry.id)
    expect(ids).toContain(doc.id)
    expect(ids).not.toContain(home.id)
  })

  test('a call that names no document fails and names the open ones', async () => {
    const doc = createTab()
    const home = createHomeTab()

    await expect(request('eval', { code: 'figma.createRectangle()' })).rejects.toThrow(doc.id)
    expect(home.store.graph.getChildren(home.store.state.currentPageId)).toHaveLength(0)
  })

  test('a call naming Home finds no document', async () => {
    const home = createHomeTab()

    await expect(request('selection', { document_id: home.id })).rejects.toThrow(home.id)
  })

  test('a call naming a document works on it', async () => {
    const doc = createTab()
    createHomeTab()

    const response = await request('eval', {
      document_id: doc.id,
      code: 'figma.createRectangle(); return figma.currentPage.children.length'
    })

    expect(response.result).toBe(1)
    expect(response.target?.documentId).toBe(doc.id)
  })

  test('create_document opens a document and works on it', async () => {
    createHomeTab()

    const response = await request('create_document')

    expect(response.result).toEqual({ created: true })
    expect(response.target?.documentId).toBe(getActiveTabId())
  })

  test('create_document names the document it opens', async () => {
    createHomeTab()

    await request('create_document', { name: 'Landing page' })

    expect(getActiveStore().state.documentName).toBe('Landing page')
  })

  test('create_document refuses a blank name rather than leave the document unnamed', async () => {
    createHomeTab()

    await expect(request('create_document', { name: '   ' })).rejects.toThrow()
  })

  test('create_document sent without arguments still creates one', async () => {
    createHomeTab()

    const response = (await handleRequest(getActiveStore(), 'create_document', undefined)) as {
      target?: { documentId: string }
    }

    expect(response.target?.documentId).toBe(getActiveTabId())
  })

  test('uses cowork-specific guidance when no design is open or the session design closed', async () => {
    const home = createHomeTab()
    for (const tab of getTabsSnapshot()) {
      if (tab.kind === 'document') await closeTab(tab.id, 'discard')
    }

    expect(selectedTabNotDocumentError(home, { cowork: true }).message).toBe(
      "No design is open in Canvas. Call panel_open_file with the design's path (e.g. .canvas/Design Name.fig) to open it, then call list_documents."
    )
    expect(selectedTabNotDocumentError(home, { cowork: false }).message).toContain(
      'Create one with create_document'
    )

    const doc = createTab()
    doc.store.renameDocument('Boceto')
    rememberSessionDocument('cowork-session', { documentId: doc.id, documentName: 'Boceto' })
    await closeTab(doc.id, 'discard')

    try {
      expect(() => withSessionDocument('cowork-session', {}, { cowork: true })).toThrow(
        'The design "Boceto" was closed. Call panel_open_file with its path to reopen it, or pass document_id from list_documents to work on another open design.'
      )
      expect(() => withSessionDocument('cowork-session', {}, { cowork: false })).toThrow(
        'The document this session worked on, "Boceto", is closed.'
      )
    } finally {
      forgetSessionDocument('cowork-session')
    }
  })
})
