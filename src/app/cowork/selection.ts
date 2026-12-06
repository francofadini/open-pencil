import type { EditorStore } from '@/app/editor/active-store'

/**
 * Runs an agent's call and gives the person back the selection they had: in cowork the assistant
 * draws on its own, and what it worked on must not stay selected, with its sizes and ruler marks,
 * in the person's view. Layers the call removed drop out of it.
 */
export async function keepingPersonSelection<T>(store: EditorStore, run: () => Promise<T>) {
  const before = [...store.state.selectedIds]
  try {
    return await run()
  } finally {
    const kept = before.filter((id) => store.graph.getNode(id))
    const now = store.state.selectedIds
    if (now.size !== kept.length || kept.some((id) => !now.has(id))) {
      if (kept.length > 0) store.select(kept)
      else store.clearSelection()
    }
  }
}
