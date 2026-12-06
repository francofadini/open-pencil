import { describe, expect, test } from 'bun:test'

import { createDocumentGraph } from '@open-pencil/core'
import { slideRows } from '@open-pencil/scene-graph/slides'

import { coworkExportTarget, type CoworkExportFormat } from '@/app/cowork/export'

function view(kind: 'design' | 'slides', options: { selected?: boolean; focused?: boolean } = {}) {
  const graph = createDocumentGraph(kind, 'light')
  const pageId = graph.getPages()[0].id
  const [first] = slideRows(graph, pageId).flat()
  const parent = first?.id ?? pageId
  const layer = graph.createNode('RECTANGLE', parent, { name: 'Box', width: 10, height: 10 })
  const second = first?.parentId ? graph.createNode('SLIDE', first.parentId, {}) : null
  return {
    view: {
      graph,
      state: {
        selectedIds: new Set(options.selected ? [layer.id] : []),
        currentPageId: pageId,
        focusedSlideId: options.focused && second ? second.id : null
      }
    },
    pageId,
    layer: layer.id,
    first: first?.id,
    second: second?.id
  }
}

describe("cowork's download target", () => {
  const cases: Array<{
    name: string
    kind: 'design' | 'slides'
    format: CoworkExportFormat
    selected?: boolean
    focused?: boolean
    expected: (made: ReturnType<typeof view>) => unknown
  }> = [
    {
      name: "a presentation's PDF is the whole document, whatever is selected",
      kind: 'slides',
      format: 'pdf',
      selected: true,
      expected: () => ({ scope: 'document' })
    },
    {
      name: 'the selection beats the page',
      kind: 'design',
      format: 'png',
      selected: true,
      expected: ({ layer }) => ({ scope: 'selection', nodeIds: [layer] })
    },
    {
      name: 'no selection takes the page',
      kind: 'design',
      format: 'svg',
      expected: ({ pageId }) => ({ scope: 'page', pageId })
    },
    {
      name: 'a presentation without a selection takes its first slide',
      kind: 'slides',
      format: 'png',
      expected: ({ first }) => ({ scope: 'node', nodeId: first })
    },
    {
      name: 'a presentation takes the slide on screen',
      kind: 'slides',
      format: 'jpg',
      focused: true,
      expected: ({ second }) => ({ scope: 'node', nodeId: second })
    }
  ]

  for (const { name, kind, format, selected, focused, expected } of cases) {
    test(name, () => {
      const made = view(kind, { selected, focused })
      expect(coworkExportTarget(made.view, format)).toEqual(expected(made))
    })
  }
})
