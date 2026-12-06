import { createDocumentGraph } from '@open-pencil/core'

import { connectAutomation } from '@/app/automation/bridge/server'
import { applyCoworkAppearance } from '@/app/cowork/appearance'
import { enableBrandKit, onBrandKitFileAsked, publishBrandKit } from '@/app/cowork/brand-kit'
import { fitPageToViewport } from '@/app/document/io/browser'
import type { EmbedderIo } from '@/app/document/io/embedder'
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

/**
 * How the editor answers cowork: each design cowork names is a tab of its own, which the hidden
 * tab strip never shows, so an agent working in one keeps working there while the person looks
 * at another; agents reach the editor through the bridge cowork names; the Brand Kit is
 * published from cowork's file; and the look follows cowork's.
 */
export function coworkEmbedderIo(): EmbedderIo<EditorStore> {
  let automation: Automation | null = null
  return {
    open: async (file) => withBrandKit(await openFileInNewTab(file)),
    isOpen: (store) => getTabForStore(store) !== undefined,
    show: (store) => {
      const tab = getTabForStore(store)
      if (tab) switchTab(tab.id)
    },
    async create(kind, name) {
      // A new document's page is the gray Figma starts a design on, whichever theme cowork shows.
      const { store } = createTab(undefined, createDocumentGraph(kind, 'light'))
      store.renameDocument(name)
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
      }
    },
    onOpenBrandKit: onBrandKitFileAsked
  }
}
