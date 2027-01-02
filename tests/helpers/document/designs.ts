import { SceneGraph } from '@open-pencil/scene-graph'
import { createShaderPaint, withShaderPaints } from '@open-pencil/scene-graph/shaders'

/** The next turn of the event loop, also while a test holds the clock still. */
const { setImmediate: soon } = globalThis
export const nextTurn = () =>
  new Promise<void>((resolve) => {
    soon(resolve)
  })

/** A design with a frame on each of its pages, whose IDs `names` keeps from one read to the next. */
export function design(names: string[], from?: SceneGraph) {
  const graph = from ? copyOf(from) : new SceneGraph()
  const pages = graph.getPages()
  names.forEach((name, index) => {
    const page = pages.at(index) ?? graph.addPage(name)
    graph.updateNode(page.id, { name })
    if (page.childIds.length === 0) {
      graph.createNode('FRAME', page.id, { x: 40 * index, width: 300, height: 200 })
    }
  })
  for (const page of pages.slice(names.length)) graph.deleteNode(page.id)
  return graph
}

/** `from` read again: the same layers under the same IDs. */
export function copyOf(from: SceneGraph): SceneGraph {
  const graph = new SceneGraph()
  graph.rootId = from.rootId
  graph.documentKind = from.documentKind
  graph.nodes = new Map([...from.nodes].map(([id, node]) => [id, structuredClone(node)]))
  return graph
}

/** `imported` with a shader on its first page whose frame it never saved. */
export function withShader(imported: SceneGraph) {
  const [cover] = imported.getPages()
  const node = imported.createNode('RECTANGLE', cover.id, { width: 40, height: 20 })
  const { paint, shader } = createShaderPaint({ components: [{ type: 'Aurora' }] })
  imported.updateNode(node.id, {
    fills: [paint],
    pluginData: withShaderPaints(node, [paint], [shader])
  })
  return { imported, image: shader.image }
}
