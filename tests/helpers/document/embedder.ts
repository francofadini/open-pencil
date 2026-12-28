import { reactive } from 'vue'

import { connectOpenPencil } from '@open-pencil/embed'
import { FakeWindow, pair } from '@open-pencil/test-support/embed/windows'

import {
  startEmbedderBridge,
  type EmbeddedDocument,
  type EmbedderIo
} from '@/app/document/io/embedder'

/** The origins of the page and of the frame in it. */
export const PAGE = 'https://host.example'
export const APP = 'https://design.example'

/** An unedited document called `name`, as the bridge sees it. */
export function makeStubDocument(
  name: string,
  overrides: Partial<EmbeddedDocument> = {}
): EmbeddedDocument {
  return {
    state: reactive({ documentName: name, documentKind: 'design', autosaveEnabled: false }),
    hasUnsavedChanges: () => false,
    saveFigFile: async () => true,
    saveFigFileCopy: async () => true,
    snapshotFigFile: async () => ({ bytes: new Uint8Array(), isEditedSince: () => false }),
    setKeptDocumentSource: () => undefined,
    ...overrides
  }
}

/** The tabs in `openTabs`, those brought to the front noted in `shown`. */
export function tabStateIo(openTabs: Set<EmbeddedDocument>, shown?: EmbeddedDocument[]) {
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

/** A page connected to a frame answering through `io`. */
export async function connectBridge<Document extends EmbeddedDocument>(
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
