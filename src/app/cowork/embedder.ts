import { createDocumentGraph, type Tool } from '@open-pencil/core'
import { NOTHING_TO_EXPORT, PAGE_NOT_FOUND } from '@open-pencil/embed'

import { connectAutomation } from '@/app/automation/bridge/server'
import { applyCoworkAppearance } from '@/app/cowork/appearance'
import { enableBrandKit, onBrandKitFileAsked, publishBrandKit } from '@/app/cowork/brand-kit'
import { coworkChatDock, coworkChatRoom, coworkDockFitRoom } from '@/app/cowork/dock'
import { clearDockedCanvas } from '@/app/cowork/docked-view'
import { coworkExportFile } from '@/app/cowork/export'
import { coworkPersonName } from '@/app/cowork/identity'
import { coworkPagesOf, localizedPageName, showCoworkPage } from '@/app/cowork/pages'
import { reloadCoworkDocument } from '@/app/cowork/reload'
import { fitPageToViewport } from '@/app/document/io/browser'
import { embedKeyOf } from '@/app/document/io/embed-keys'
import type { EmbeddedTool, EmbedderIo } from '@/app/document/io/embedder'
import type { EditorStore } from '@/app/editor/session'
import {
  closeTab,
  createTab,
  getActiveStore,
  getTabForStore,
  getTabsSnapshot,
  openFileInNewTab,
  switchTab
} from '@/app/tabs'
import { showOpenDocument } from '@/app/tabs/open/layer'

type Automation = { url: string; token: string; bridge: ReturnType<typeof connectAutomation> }

/** The documents open in tabs, which a newly published Brand Kit is enabled in. */
function openDocuments(): EditorStore[] {
  return getTabsSnapshot()
    .filter((tab) => tab.kind === 'document')
    .map((tab) => tab.store)
}

/** Enables the Brand Kit in a document cowork shows; a failure leaves the document as it was. */
async function withBrandKit(store: EditorStore): Promise<EditorStore> {
  await enableBrandKit(store).catch((error: unknown) => {
    console.warn('[cowork] The Brand Kit could not be enabled', error)
  })
  return store
}

/** Shows a page, or a slide, the app picked from the `pages` it was told. */
async function showPage({ id }: { id: string }) {
  if (!(await showCoworkPage(getActiveStore(), id))) throw new Error(PAGE_NOT_FOUND)
  return {}
}

const DOCK_TOOLS: Record<EmbeddedTool, Tool> = {
  hand: 'HAND',
  comment: 'COMMENT'
}

/** The active tool of a docked phone editor (`hand` or `comment`). */
export function coworkToolOf(store: Pick<EditorStore, 'state'>): EmbeddedTool {
  return store.state.activeTool === 'COMMENT' ? 'comment' : 'hand'
}

/** Switches the active tool in a docked phone editor (`hand` or `comment`). */
export function setCoworkTool(store: Pick<EditorStore, 'setTool'>, tool: EmbeddedTool): void {
  store.setTool(DOCK_TOOLS[tool])
}

/** Keeps the design clear of the app's message box, which floats over `height`. */
function chatRoom({ height }: { height: number }) {
  const covered = height - coworkChatRoom.value
  if (covered === 0) return {}
  coworkChatRoom.value = height
  for (const store of openDocuments()) {
    store.setViewportChrome(coworkDockFitRoom.value)
    clearDockedCanvas(store, covered)
  }
  return {}
}

/** Picks the active tool from the app's native Comment toggle (`hand` or `comment`). */
function setTool({ tool }: { tool: EmbeddedTool }) {
  setCoworkTool(getActiveStore(), tool)
  return {}
}

/**
 * How the editor answers cowork: each design cowork names is a tab of its own, which the hidden
 * tab strip never shows. An agent session keeps working on the design it last worked on (at first
 * the one in front), so the person can look at another mid-turn without the agent following;
 * agents reach the editor through the bridge cowork names; the Brand Kit is published from
 * cowork's file; the look follows cowork's; and comments carry the name cowork gives.
 */
export function coworkEmbedderIo(): EmbedderIo<EditorStore> {
  let automation: Automation | null = null
  return {
    open: async (file, options) =>
      withBrandKit(
        await openFileInNewTab(file, {
          onDocumentReady: options?.onDocumentReady,
          node: options?.node,
          skipPresentationWhenHidden: true
        })
      ),
    isOpen: (store) => getTabForStore(store) !== undefined,
    findByKey: (key) =>
      getTabsSnapshot().find((tab) => tab.kind === 'document' && embedKeyOf(tab.store) === key)
        ?.store ?? null,
    show: (store) => {
      const tab = getTabForStore(store)
      if (tab) switchTab(tab.id)
    },
    focus: showOpenDocument,
    reload: coworkChatDock ? reloadCoworkDocument : undefined,
    pagesOf: coworkChatDock ? coworkPagesOf : undefined,
    toolOf: coworkChatDock ? coworkToolOf : undefined,
    async create(kind, name, options) {
      // A new document's page is the gray Figma starts a design on, whichever theme cowork shows.
      const graph = createDocumentGraph(kind, 'light')
      // Its first page is named in the screen's language, as the editor names pages it adds.
      const [page] = graph.getPages()
      if (page) graph.updateNode(page.id, { name: localizedPageName(1) })
      const { store } = createTab(undefined, graph)
      store.renameDocument(name)
      options?.onDocumentReady?.(store)
      // A deck opens on its first slide, fitted once its canvas has a size.
      if (store.state.focusedSlideId !== null) {
        void store.canvasReady.then(() => fitPageToViewport(store))
      }
      return withBrandKit(store)
    },
    async close(store) {
      const tab = getTabForStore(store)
      if (tab) await closeTab(tab.id, 'discard')
    },
    extras: {
      automation({ url, token }) {
        if (automation?.url === url && automation.token === token) {
          automation.bridge.reclaim()
          return {}
        }
        automation?.bridge.disconnect()
        automation = { url, token, bridge: connectAutomation(getActiveStore, token, url) }
        return {}
      },
      async publishLibrary(params) {
        const { card } = await publishBrandKit(params, openDocuments())
        return card
      },
      async appearance(params) {
        await applyCoworkAppearance(params)
        return {}
      },
      identity({ name }) {
        coworkPersonName.value = name
        return {}
      },
      async exportAs({ format }) {
        const file = await coworkExportFile(getActiveStore(), format)
        if (!file) throw new Error(NOTHING_TO_EXPORT)
        return { file }
      },
      // Only the app that draws the chat below has its own page list and tool control.
      showPage: coworkChatDock ? showPage : undefined,
      chatRoom: coworkChatDock ? chatRoom : undefined,
      setTool: coworkChatDock ? setTool : undefined
    },
    onOpenBrandKit: onBrandKitFileAsked
  }
}
