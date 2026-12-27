// cowork's phone app draws its chat's message box under the editor and a pill over the editor's
// bottom right corner (`&dock=chat`). The editor then has no drawer, and its toolbar sits in the
// bottom left corner, level with the pill; everything keeps clear of that strip.
import { FIT_INSETS, SELECTION_INSETS, type ViewportInsets } from '@open-pencil/core'

import type { AppEditorState } from '@/app/editor/session/types'
import { appRuntimeConfig } from '@/app/runtime/config'

/** Whether cowork's phone app docks its chat at the editor's bottom edge. */
export const coworkChatDock = appRuntimeConfig.dock === 'chat'

/**
 * Whether a newer version of the document is taking its place under the docked chat, which leaves
 * what the person was doing as it was: no loading screen, and an open comment stays open.
 */
export function isDockedReload({ preparation }: Pick<AppEditorState, 'preparation'>): boolean {
  return coworkChatDock && preparation?.kind === 'document-reload'
}

/** Where the toolbar sits, in pixels from the page's left and bottom edges. */
export const COWORK_DOCK_CORNER = { left: 10, bottom: 8 } as const
/** How tall the toolbar is, in pixels (`h-11` in `MobileToolbar.vue`). */
const TOOLBAR_HEIGHT = 44
/** The strip along the bottom edge the toolbar and the app's pill take, in pixels. */
export const COWORK_DOCK_ROOM = COWORK_DOCK_CORNER.bottom + TOOLBAR_HEIGHT

/** Room around a fitted design: less than Figma's, since a chat can leave the canvas half a screen. */
const DOCKED_FIT_MARGIN = 16
/** Room above it, where the names of top-level frames show. */
const DOCKED_FIT_MARGIN_TOP = 24

/** The chrome that makes a fit with `insets` leave the docked margins, clear of the strip. */
function dockedRoom(insets: ViewportInsets): ViewportInsets {
  return {
    left: DOCKED_FIT_MARGIN - insets.left,
    right: DOCKED_FIT_MARGIN - insets.right,
    top: DOCKED_FIT_MARGIN_TOP - insets.top,
    bottom: DOCKED_FIT_MARGIN + COWORK_DOCK_ROOM - insets.bottom
  }
}

/** The viewport chrome for fitting a page over the dock. */
export const COWORK_DOCK_FIT_ROOM = dockedRoom(FIT_INSETS)
/** The viewport chrome for fitting a layer over the dock. */
export const COWORK_DOCK_LAYER_ROOM = dockedRoom(SELECTION_INSETS)
