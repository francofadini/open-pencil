import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/**
 * Whether `node` got its ID as this copy of the document was read. The file keeps no record of the
 * layers an instance takes from its component, so they are numbered in session 0 in the order
 * pages load, and the same ID can name another layer the next time the file is read.
 */
export function hasReadOrderId(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.id.startsWith('0:') || !node.parentId) return false
  return graph.closest(node.parentId, (ancestor) => ancestor.type === 'INSTANCE') !== undefined
}
