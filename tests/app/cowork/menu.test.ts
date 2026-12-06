import { describe, expect, test } from 'bun:test'

import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'

import { coworkContextMenu } from '@/app/cowork/menu'

const separator: MenuEntry = { separator: true }

describe("cowork's right-click menu", () => {
  test('keeps its own items and a separator only between groups that are left', () => {
    const menu = coworkContextMenu([
      { label: 'Copy', testId: 'context-copy' },
      { label: 'Paste as layers', testId: 'context-paste-as-layers' },
      { label: 'Duplicate', id: 'selection.duplicate' },
      separator,
      { label: 'Bring forward', id: 'selection.bringForward' },
      separator,
      { label: 'Group', id: 'selection.group' },
      { label: 'Flatten', id: 'selection.flatten' },
      separator,
      { label: 'Copy/Paste as', sub: [] }
    ])
    expect(menu.map((entry) => (entry.separator ? '-' : entry.label))).toEqual([
      'Copy',
      'Duplicate',
      '-',
      'Group'
    ])
  })
})
