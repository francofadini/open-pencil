// A page that frames the browser app can hand it a document and keep it, through
// `@open-pencil/embed`: it names its own origin with `?embedder=<origin>`, opens a file, hears when
// the document's edits are unsaved, and keeps the file each time the document is saved, or asks
// for it. Cloud embeds speak the same protocol (`src/views/embed/EmbedView.vue`).
import { isEqual } from 'es-toolkit'
import type * as v from 'valibot'
import { shallowRef, watch, type ShallowRef } from 'vue'

import {
  DOCUMENT_NOT_OPEN,
  serveEmbedder,
  type EmbedHandlers,
  type EmbedListener,
  type EmbedPeer,
  type FrameEvents,
  type FrameMethods
} from '@open-pencil/embed'
import type { DocumentKind } from '@open-pencil/scene-graph'

import { embedKeyOf, setEmbedKey } from '@/app/document/io/embed-keys'
import { documentFileName } from '@/app/document/io/names'
import type { DocumentKeeper, DocumentSnapshot } from '@/app/document/io/types'

/** The open document as the bridge sees it: its edited state, and the ways it saves. */
export interface EmbeddedDocument {
  readonly state: { documentName: string; documentKind: DocumentKind; autosaveEnabled: boolean }
  hasUnsavedChanges: () => boolean
  saveFigFile: () => Promise<boolean>
  saveFigFileCopy: (write: (data: Uint8Array) => Promise<void>) => Promise<boolean>
  /** The document's file, leaving its edits unsaved. */
  snapshotFigFile: () => Promise<DocumentSnapshot>
  setKeptDocumentSource: (keeper: DocumentKeeper) => void
}

/** Requests a host answers beyond opening and exporting, such as the cowork profile's. */
export type EmbedderExtras = Pick<
  EmbedHandlers<FrameMethods>,
  | 'automation'
  | 'publishLibrary'
  | 'appearance'
  | 'identity'
  | 'exportAs'
  | 'showPage'
  | 'chatRoom'
  | 'setTool'
>

export interface EmbedderOpenOptions<Document extends EmbeddedDocument> {
  /**
   * Called as soon as the imported document is applied to its tab, before waiting for page
   * presentation, so the bridge can bind its keeper, autosave, and embed key immediately.
   */
  onDocumentReady?: (document: Document) => void
  /** The layer to open the document on, selected and fitted; an ID it lacks is ignored. */
  node?: string
}

/** A document's pages, or a presentation's slides, in order, and the one on screen. */
export type EmbeddedPages = Omit<v.InferOutput<FrameEvents['pages']>, 'key'>

/** The active tool of a docked phone editor (`hand` or `comment`). */
export type EmbeddedTool = v.InferOutput<FrameEvents['tool']>['tool']

export interface EmbedderIo<Document extends EmbeddedDocument> {
  open: (file: File, options?: EmbedderOpenOptions<Document>) => Promise<Document>
  /** Whether the document's tab is still open. */
  isOpen: (document: Document) => boolean
  /** Finds an open document tab already carrying `key`, preventing duplicate tabs. */
  findByKey?: (key: string) => Document | null
  /** Brings the document's tab to the front; without it, a key opened again opens anew. */
  show?: (document: Document) => void
  /**
   * Selects and fits the layer `node` of an open document just brought to the front, once the
   * frame is visible; without a layer, or with one the document lacks, leaves the view as it is
   * and drops a layer asked for before and not shown yet.
   */
  focus?: (document: Document, node: string | undefined) => Promise<void>
  /**
   * Shows `file`, sent again under an open document's key, in place of what the document holds;
   * without it, a file for a key already open is not read. Rejects unless the document then holds
   * that file, with `UNSAVED_EDITS` when it kept the person's edits instead (what `hasEdits`
   * says), which `discard` drops. The page then replaces what it keeps, so it is asked to keep
   * only edits.
   */
  reload?: (
    document: Document,
    file: File,
    options: { discard: boolean; hasEdits: () => boolean }
  ) => Promise<void>
  /**
   * The document's pages or slides, read reactively, for a page that lists them itself;
   * null while they are still loading. Without it, the page is not told them.
   */
  pagesOf?: (document: Document) => EmbeddedPages | null
  /**
   * The document's active tool, read reactively, for a page that draws the tool control itself.
   * Without it, the page is not told the tool.
   */
  toolOf?: (document: Document) => EmbeddedTool
  /** An empty document of `kind` called `name`, in a tab of its own; without it, `create` is refused. */
  create?: (
    kind: DocumentKind,
    name: string,
    options?: EmbedderOpenOptions<Document>
  ) => Promise<Document>
  /** Closes the document's tab, discarding what is unsaved; without it, `close` is refused. */
  close?: (document: Document) => Promise<void>
  extras?: EmbedderExtras
  /** Hears the person ask for the Brand Kit's file; returns a function that stops. */
  onOpenBrandKit?: (listener: () => void) => () => void
}

/** A frame the bridge talks from: the window it listens on and the page around it. */
export type EmbedderFrame = EmbedListener & { parent: EmbedPeer }

type Shown<Document> = {
  document: Document
  /** The last `export` the page was answered, where edits stay unsaved after one. */
  exported: ShallowRef<DocumentSnapshot | null>
  stopWatching: () => void
}

type Discard = v.InferOutput<FrameMethods['open']['params']>['discard']

/**
 * Starts answering the page at `origin`; returns a function that stops it. A document the page
 * names with a key keeps its own tab and is watched for as long as it is open, so the page hears
 * which one each save and edit is about; one opened without a key replaces the last such one.
 */
export function startEmbedderBridge<Document extends EmbeddedDocument>(
  origin: string,
  frame: EmbedderFrame,
  io: EmbedderIo<Document>
) {
  /** The page's documents by key, the one it opened without a key under `undefined`. */
  const documents = new Map<string | undefined, Shown<Document>>()
  /** In-flight keyed opens so concurrent opens for the same key share one tab instead of duplicating. */
  const opening = new Map<string, Promise<Document | null>>()
  /** Keys whose `close` arrived while their open was still in flight. */
  const closingWhileOpening = new Set<string>()
  /** The document the page last opened or showed, which `export` answers. */
  const latest: ShallowRef<Document | null> = shallowRef(null)
  let stopped = false

  function forget(key: string | undefined) {
    documents.get(key)?.stopWatching()
    documents.delete(key)
  }

  function track(key: string | undefined, document: Document, save: boolean) {
    // Opening a file may reuse an untouched tab another key held, which no longer shows that one.
    for (const [other, shown] of documents) if (shown.document === document) forget(other)
    forget(key)
    if (save) {
      document.setKeptDocumentSource({
        keep: async (kept) => {
          await connection.request('save', { file: kept, key })
        },
        replacesDocument: io.reload !== undefined
      })
      // The page keeps the file, so edits reach it as they are made, as with a file on disk.
      if (key !== undefined) document.state.autosaveEnabled = true
    }
    const exported = shallowRef<DocumentSnapshot | null>(null)
    // Edits an export has stay unsaved, so the first one it does not have is told as well.
    const stopWatching = watch(
      () => {
        const edited = document.hasUnsavedChanges()
        return [edited, edited && exported.value?.isEditedSince() ? exported.value : null] as const
      },
      ([edited, editedSince], [wasEdited, wasEditedSince]) => {
        if (edited === wasEdited && (!editedSince || editedSince === wasEditedSince)) return
        connection.tell('edited', { edited, key })
      }
    )
    documents.set(key, { document, exported, stopWatching })
    setEmbedKey(document, key)
    latest.value = document
    connection.tell('opened', { name: document.state.documentName, key })
  }

  /** Follows edits made since `snapshot`, telling one made while it was written after the answer. */
  async function noteExport(
    document: Document,
    snapshot: DocumentSnapshot,
    answered: Promise<unknown>
  ) {
    await answered
    for (const shown of documents.values()) {
      if (shown.document === document) shown.exported.value = snapshot
    }
  }

  /** The open document the page keeps under `key`, or null when it has none or its tab closed. */
  function openDocument(key: string | undefined): Document | null {
    const shown = documents.get(key)
    if (shown) {
      if (io.isOpen(shown.document)) return shown.document
      forget(key)
    }
    if (key !== undefined && io.findByKey) {
      const found = io.findByKey(key)
      if (found && io.isOpen(found)) return found
    }
    return null
  }

  async function awaitOpening(key: string): Promise<Document | null> {
    let result: Document | null = null
    while (opening.has(key)) {
      result = (await opening.get(key)) ?? null
      if (stopped) return null
    }
    return result
  }

  async function showExistingKeyed(
    key: string,
    save: boolean,
    { file, node, discard = false }: { file?: File; node?: string; discard?: Discard } = {}
  ): Promise<boolean> {
    if (!io.show) return false
    const waited = await awaitOpening(key)
    if (stopped) return true
    const existing = (waited && io.isOpen(waited) ? waited : null) ?? openDocument(key)
    if (!existing) return false
    if (!documents.has(key)) track(key, existing, save)
    io.show(existing)
    latest.value = existing
    if (file && file.size > 0) {
      const exported = discard === 'exported' ? documents.get(key)?.exported.value : null
      await io.reload?.(existing, file, {
        discard: discard === true,
        hasEdits: () => existing.hasUnsavedChanges() && (exported?.isEditedSince() ?? true)
      })
    }
    await io.focus?.(existing, node)
    return true
  }

  function discardTracked(key: string | undefined, doc: Document): void {
    if (documents.get(key)?.document === doc) forget(key)
    setEmbedKey(doc, undefined)
    if (latest.value === doc) latest.value = null
  }

  function isClosingKey(key: string | undefined): boolean {
    return stopped || (key !== undefined && closingWhileOpening.has(key))
  }

  async function discardAndClose(key: string | undefined, doc: Document): Promise<void> {
    discardTracked(key, doc)
    if (io.close && io.isOpen(doc)) await io.close(doc)
  }

  function startKeyedOpen(key: string | undefined): ((document: Document | null) => void) | null {
    if (key === undefined) return null
    let finish: ((document: Document | null) => void) | null = null
    const inFlight = new Promise<Document | null>((resolve) => {
      finish = resolve
    })
    opening.set(key, inFlight)
    return (result) => {
      if (opening.get(key) === inFlight) {
        opening.delete(key)
        closingWhileOpening.delete(key)
      }
      finish?.(result)
    }
  }

  const connection = serveEmbedder({
    origin,
    listener: frame,
    page: frame.parent,
    handlers: {
      async open({ file, save, key, node, discard }) {
        if (key !== undefined && io.show) {
          for (;;) {
            if (await showExistingKeyed(key, save, { file, node, discard })) return {}
            if (!opening.has(key)) break
          }
        }
        // An empty file stands for a document the page thinks is open; reading it would show a
        // broken design, so the page is told to send the file itself.
        if (key !== undefined && file.size === 0) throw new Error(DOCUMENT_NOT_OPEN)

        const finishOpening = startKeyedOpen(key)
        let readyDoc: Document | null = null
        let tracked = false
        let outcome: Document | null = null

        try {
          const opened = await io.open(file, {
            node,
            onDocumentReady: (doc) => {
              readyDoc = doc
              if (isClosingKey(key)) return
              if (!tracked) {
                tracked = true
                track(key, doc, save)
              }
            }
          })
          if (stopped) return {}
          if (key !== undefined && closingWhileOpening.has(key)) {
            await discardAndClose(key, opened)
            return {}
          }
          if (!tracked || opened !== readyDoc) track(key, opened, save)
          outcome = opened
          return {}
        } catch (error) {
          if (readyDoc !== null) discardTracked(key, readyDoc)
          throw error
        } finally {
          finishOpening?.(outcome)
        }
      },
      async create({ kind, name, key }) {
        if (!io.create) throw new Error('create is not available')
        if (key !== undefined && io.show) {
          for (;;) {
            if (await showExistingKeyed(key, true)) return {}
            if (!opening.has(key)) break
          }
        }

        const finishOpening = startKeyedOpen(key)
        let readyDoc: Document | null = null
        let createdDoc: Document | null = null
        let tracked = false
        let outcome: Document | null = null

        try {
          const created = await io.create(kind, name, {
            onDocumentReady: (doc) => {
              readyDoc = doc
              if (isClosingKey(key) || tracked) return
              tracked = true
              track(key, doc, true)
            }
          })
          createdDoc = created
          if (isClosingKey(key)) {
            await discardAndClose(key, created)
            return {}
          }
          if (!tracked || created !== readyDoc) track(key, created, true)
          // The page gets the new document's first file now, not after its first edit.
          const saved = await created.saveFigFile()
          if (isClosingKey(key)) {
            await discardAndClose(key, created)
            return {}
          }
          if (!saved) throw new Error(`"${name}" could not be saved`)
          outcome = created
          return {}
        } catch (error) {
          const docToDiscard = createdDoc ?? readyDoc
          if (docToDiscard !== null) {
            await discardAndClose(key, docToDiscard).catch(() => undefined)
          }
          throw error
        } finally {
          finishOpening?.(outcome)
        }
      },
      async close({ key }) {
        if (!io.close) throw new Error('close is not available')
        if (key !== undefined && opening.has(key)) {
          closingWhileOpening.add(key)
        }
        const open = openDocument(key)
        forget(key)
        if (open) {
          setEmbedKey(open, undefined)
          await io.close(open)
        }
        if (latest.value === open) latest.value = null
        return {}
      },
      async export(_params, answered) {
        const open = latest.value && io.isOpen(latest.value) ? latest.value : null
        if (!open) throw new Error('No document is open')
        const name = documentFileName(open.state.documentName, open.state.documentKind)
        const fileOf = (bytes: Uint8Array) =>
          new File([Uint8Array.from(bytes)], name, { type: 'application/octet-stream' })
        // A page that puts newer files in the document's place may fail to keep this one, and
        // edits counted as saved would then give way to the newer file: only its `save` counts.
        if (io.reload) {
          const snapshot = await open.snapshotFigFile()
          void noteExport(open, snapshot, answered)
          return { file: fileOf(snapshot.bytes) }
        }
        const written: File[] = []
        await open.saveFigFileCopy(async (bytes) => {
          written.push(fileOf(bytes))
        })
        const file = written.at(0)
        if (!file) throw new Error('The document could not be saved')
        return { file }
      },
      ...io.extras
    }
  })
  /** The document whose pages the page was told last, and what it was told. */
  let told: { document: Document; pages: EmbeddedPages } | null = null
  const stopWatchingPages = watch(
    () => {
      const document = latest.value
      const pages = document && io.pagesOf?.(document)
      return document && pages ? { document, pages } : null
    },
    (shown) => {
      // A closed document is not held on to, and its pages are told again if it opens again.
      if (!latest.value) told = null
      if (!shown) return
      if (told?.document === shown.document && isEqual(told.pages, shown.pages)) return
      told = shown
      connection.tell('pages', { ...shown.pages, key: embedKeyOf(shown.document) })
    }
  )
  /** The tool the page was told last, so the same one is not repeated. */
  let toldTool: EmbeddedTool | null = null
  const stopWatchingTool = io.toolOf
    ? watch(
        () => {
          const document = latest.value
          return document ? (io.toolOf?.(document) ?? null) : null
        },
        (tool) => {
          if (!tool) {
            toldTool = null
            return
          }
          if (tool === toldTool) return
          toldTool = tool
          connection.tell('tool', { tool })
        },
        { immediate: true }
      )
    : undefined
  const stopHearingBrandKit = io.onOpenBrandKit?.(() => connection.tell('openBrandKit', {}))

  return () => {
    stopped = true
    for (const [key, shown] of documents) {
      setEmbedKey(shown.document, undefined)
      forget(key)
    }
    closingWhileOpening.clear()
    stopWatchingPages()
    stopWatchingTool?.()
    stopHearingBrandKit?.()
    connection.close()
  }
}
