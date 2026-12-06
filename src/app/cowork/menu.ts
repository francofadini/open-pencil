import type { EditorCommandId } from '@open-pencil/vue/editor/commands'
import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'

/**
 * What cowork's right-click menus keep, on the canvas and in the layers panel: the clipboard,
 * duplicate and delete, front and back, group, lock, flip, and the presentation's thumbnail.
 * The Comment tool's menu keeps Lock and hiding comments, and a guide's keeps Remove guide.
 */
const COWORK_MENU_TEST_IDS: ReadonlySet<string> = new Set([
  'context-copy',
  'context-cut',
  'context-paste',
  'context-paste-to-replace',
  'context-remove-guide',
  'context-hide-comments'
])
const COWORK_MENU_COMMANDS: ReadonlySet<EditorCommandId> = new Set<EditorCommandId>([
  'selection.duplicate',
  'selection.delete',
  'selection.bringToFront',
  'selection.sendToBack',
  'selection.group',
  'selection.ungroup',
  'selection.toggleLock',
  'selection.flipHorizontal',
  'selection.flipVertical',
  'selection.setAsThumbnail',
  'selection.restoreDefaultThumbnail'
])

function kept(entry: MenuEntry): boolean {
  if (entry.separator) return true
  if (entry.id) return COWORK_MENU_COMMANDS.has(entry.id)
  return entry.testId !== undefined && COWORK_MENU_TEST_IDS.has(entry.testId)
}

/** `entries` with only cowork's items, a separator only between two groups that are left. */
export function coworkContextMenu(entries: readonly MenuEntry[]): MenuEntry[] {
  const menu: MenuEntry[] = []
  for (const entry of entries.filter(kept)) {
    if (entry.separator && (menu.length === 0 || menu.at(-1)?.separator)) continue
    menu.push(entry)
  }
  if (menu.at(-1)?.separator) menu.pop()
  return menu
}
