import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  applyBoundPaintColor,
  copiesComponentPaints,
  paintBindingTarget,
  recordWrittenBoundPaints
} from '@open-pencil/scene-graph/variables'

/**
 * A saved bound paint is Figma's cache of its variable, edits included, and stays as saved until
 * the color its variable gives the layer changes, so the colors the variables give now count as
 * the ones last applied. A layer an instance copies from its component, with paints the instance
 * does not override, shows its variables in the instance's own context instead, so it takes their
 * colors once occurrence hierarchy and modes are available.
 */
export function applyDocumentPaintBindings(
  graph: SceneGraph,
  materialized: readonly SceneNode[]
): void {
  for (const node of materialized) {
    recordWrittenBoundPaints(graph, node, { fills: node.fills, strokes: node.strokes })
    for (const field of Object.keys(node.boundVariables)) {
      const target = paintBindingTarget(field)
      if (target && copiesComponentPaints(graph, node, target.list))
        applyBoundPaintColor(graph, node, field)
      else if (target) showVariableColor(graph, node, field, target)
    }
  }
}

/** Gives a saved bound paint its variable's RGB, keeping the paint's own opacity. */
function showVariableColor(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  { list, index }: NonNullable<ReturnType<typeof paintBindingTarget>>
): void {
  const color = graph.resolveColorVariableForNode(node.id, node.boundVariables[field])
  const paint = node[list].at(index)
  if (!color || !paint) return
  const { r, g, b } = paint.color
  if (Math.max(Math.abs(r - color.r), Math.abs(g - color.g), Math.abs(b - color.b)) < 1e-3) return
  const next = { ...color, a: 1 }
  const changes =
    list === 'fills'
      ? { fills: node.fills.map((p, i) => (i === index ? { ...p, color: next } : p)) }
      : { strokes: node.strokes.map((p, i) => (i === index ? { ...p, color: next } : p)) }
  graph.applyComponentDerivedDuring(() => graph.updateNode(node.id, changes))
}
