import { afterEach, describe, expect, test } from 'bun:test'

import { FIT_INSETS, offeredTool, SELECTION_INSETS } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { settle } from '@open-pencil/test-support/embed/windows'

import {
  coworkChatRoom,
  coworkDockFitRoom,
  coworkDockLayerRoom,
  coworkDockRoom
} from '@/app/cowork/dock'
import { coworkToolOf, setCoworkTool } from '@/app/cowork/embedder'
import { shapeCoworkDocument } from '@/app/cowork/profile'
import type { EmbeddedTool } from '@/app/document/io/embedder'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

import { connectBridge } from '#tests/helpers/document/embedder'

const FILE = new File(['design'], 'design.fig')

describe('cowork docked chat room and tool', () => {
  const stores: EditorStore[] = []

  function makeStore() {
    const store = createEditorStore(new SceneGraph())
    stores.push(store)
    return store
  }

  afterEach(() => {
    coworkChatRoom.value = 0
    while (stores.length > 0) stores.pop()?.dispose()
  })

  test('coworkDockRoom reserves only coworkChatRoom, with no floating toolbar height', () => {
    coworkChatRoom.value = 0
    expect(coworkDockRoom.value).toBe(0)
    expect(coworkDockFitRoom.value.bottom).toBe(16 - FIT_INSETS.bottom)
    expect(coworkDockLayerRoom.value.bottom).toBe(16 - SELECTION_INSETS.bottom)

    coworkChatRoom.value = 112
    expect(coworkDockRoom.value).toBe(112)
    expect(coworkDockFitRoom.value.bottom).toBe(16 + 112 - FIT_INSETS.bottom)
    expect(coworkDockLayerRoom.value.bottom).toBe(16 + 112 - SELECTION_INSETS.bottom)
  })

  test('dock=chat starts in hand, refuses select, and resets to hand instead of select', () => {
    const store = makeStore()
    shapeCoworkDocument(store, true, true)
    expect(store.state.activeTool).toBe('HAND')

    store.setTool('SELECT')
    expect(store.state.activeTool).toBe('HAND')

    setCoworkTool(store, 'comment')
    expect(store.state.activeTool).toBe('COMMENT')

    // Any reset to the default tool (such as Escape after commenting) returns to HAND.
    store.setTool(offeredTool(store.state, 'SELECT'))
    expect(store.state.activeTool).toBe('HAND')

    store.replaceGraph(new SceneGraph())
    expect(store.state.activeTool).toBe('HAND')
  })

  test('non-docked cowork profile keeps select and resets to select', () => {
    const store = makeStore()
    shapeCoworkDocument(store, true, false)
    expect(store.state.activeTool).toBe('SELECT')

    store.setTool('COMMENT')
    expect(store.state.activeTool).toBe('COMMENT')

    store.setTool(offeredTool(store.state, 'SELECT'))
    expect(store.state.activeTool).toBe('SELECT')
  })

  test('embed bridge emits tool on attach and syncs setTool and resets to hand', async () => {
    const store = makeStore()
    shapeCoworkDocument(store, true, true)
    const heard: EmbeddedTool[] = []

    const page = await connectBridge<EditorStore>({
      open: async (_file, options) => {
        options?.onDocumentReady?.(store)
        return store
      },
      isOpen: () => true,
      toolOf: coworkToolOf,
      extras: {
        setTool: ({ tool }) => {
          setCoworkTool(store, tool)
          return {}
        }
      }
    })
    page.on('tool', ({ tool }) => heard.push(tool))

    await page.open(FILE, { key: 'design' })
    await settle()
    expect(heard).toEqual(['hand'])

    await page.request('setTool', { tool: 'comment' })
    await settle()
    expect(store.state.activeTool).toBe('COMMENT')
    expect(heard).toEqual(['hand', 'comment'])

    store.setTool(offeredTool(store.state, 'SELECT'))
    await settle()
    expect(store.state.activeTool).toBe('HAND')
    expect(heard).toEqual(['hand', 'comment', 'hand'])

    await page.request('setTool', { tool: 'comment' })
    await settle()
    await page.request('setTool', { tool: 'hand' })
    await settle()
    expect(store.state.activeTool).toBe('HAND')
    expect(heard).toEqual(['hand', 'comment', 'hand', 'comment', 'hand'])

    await expect(page.request('setTool', { tool: 'select' as EmbeddedTool })).rejects.toThrow(
      'setTool got bad arguments'
    )
  })
})
