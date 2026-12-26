// cowork's headless OpenPencil: reads, draws, and comments on a `.fig` without the editor, for
// the phone. One JSON request per line on stdin, one JSON answer per line on stdout, in order;
// the process ends when stdin closes. Built into `bridge/openpencil-headless.mjs`.
import { stat, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'

import { uniq } from 'es-toolkit'
import * as v from 'valibot'

import { getPageColor } from '@open-pencil/core/figma-api'
import { hasReadOrderId, pendingFigPageOfNode } from '@open-pencil/core/io/formats/fig'
import { exportBounds, headlessRenderNodes } from '@open-pencil/core/io/formats/raster'
import { prepareGraphFonts } from '@open-pencil/core/text'
import type { CommentThread, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  commentPosition,
  commentThreadNumbers,
  commentTimestamp,
  createCommentReply,
  createCommentThread,
  editCommentThread,
  findLiveCommentThread,
  liveReplies,
  readComments,
  replyToCommentThread,
  resolveCommentThread,
  writeComments
} from '@open-pencil/scene-graph/comments'
import { imageSize } from '@open-pencil/scene-graph/images'
import { errorMessage } from '@open-pencil/std/errors'

import {
  loadDocument,
  loadDocumentPage,
  measureTextHeadlessly,
  writeFigDocument
} from '#cli/headless'

/** The longest side of a drawn page or layer, in pixels. */
const MAX_SIDE = 4096

/** The most pixels a layer drawn alone takes per canvas unit, however small it is. */
const MAX_NODE_SCALE = 4

const commentTextSchema = v.pipe(v.string(), v.trim(), v.minLength(1))

const coworkActionSchema = v.variant('type', [
  v.object({
    type: v.literal('add'),
    pageId: v.string(),
    x: v.number(),
    y: v.number(),
    text: commentTextSchema
  }),
  v.object({ type: v.literal('reply'), threadId: v.string(), text: commentTextSchema }),
  v.object({ type: v.literal('resolve'), threadId: v.string(), resolved: v.boolean() })
])

const coworkRequestSchema = v.variant('command', [
  v.object({ command: v.literal('pages'), file: v.string() }),
  v.object({
    command: v.literal('render'),
    file: v.string(),
    pageId: v.string(),
    width: v.pipe(v.number(), v.minValue(1)),
    output: v.string()
  }),
  v.object({
    command: v.literal('renderNode'),
    file: v.string(),
    nodeId: v.string(),
    width: v.pipe(v.number(), v.minValue(1)),
    height: v.pipe(v.number(), v.minValue(1)),
    output: v.string()
  }),
  v.object({ command: v.literal('comments'), file: v.string() }),
  v.object({
    command: v.literal('comment'),
    file: v.string(),
    output: v.string(),
    author: commentTextSchema,
    action: coworkActionSchema
  })
])

/** Each line's `id`, echoed in its answer. */
const envelopeSchema = v.looseObject({ id: v.optional(v.union([v.number(), v.string()])) })

export type CoworkAction = v.InferOutput<typeof coworkActionSchema>
export type CoworkRequest = v.InferOutput<typeof coworkRequestSchema>

/** A failure the caller can name to the person: the file is missing, broken, or lacks the page, layer, or thread. */
export class CoworkFailureError extends Error {
  override name = 'CoworkFailureError'
  constructor(readonly reason: 'not-found' | 'unreadable' | 'no-page' | 'no-node' | 'no-thread') {
    super(reason)
  }
}

export interface CoworkThread {
  id: string
  number: number
  pageId: string
  /** Where the pin is now, in canvas units. */
  x: number
  y: number
  author: string
  text: string
  createdAt: string
  resolved: boolean
  replies: Array<{ id: string; author: string; text: string; createdAt: string }>
}

/** The last document read, kept while its file is unchanged: a view asks for it several times. */
let cached: { file: string; version: string; graph: SceneGraph } | null = null

async function open(file: string): Promise<SceneGraph> {
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) throw new CoworkFailureError('not-found')
  const version = `${info.mtimeMs}:${info.size}`
  if (cached?.file === file && cached.version === version) return cached.graph
  const graph = await loadDocument(file).catch(() => {
    throw new CoworkFailureError('unreadable')
  })
  cached = { file, version, graph }
  return graph
}

function pageOf(graph: SceneGraph, pageId: string) {
  const page = graph.getPages().find((candidate) => candidate.id === pageId)
  if (!page) throw new CoworkFailureError('no-page')
  return page
}

/** The live threads, numbered as the editor numbers them, with each pin where it is now. */
async function threadsOf(graph: SceneGraph): Promise<CoworkThread[]> {
  const threads = readComments(graph)
  const numbers = commentThreadNumbers(threads)
  const live = threads.filter((thread) => !thread.deleted)
  for (const pageId of new Set(live.map((thread) => thread.pageId))) {
    if (graph.getNode(pageId)) await loadDocumentPage(graph, pageId)
  }
  return live.map((thread) => {
    const at = commentPosition(graph, thread)
    return {
      id: thread.id,
      number: numbers.get(thread.id) ?? 0,
      pageId: thread.pageId,
      x: at.x,
      y: at.y,
      author: thread.author,
      text: thread.text,
      createdAt: thread.createdAt,
      resolved: thread.resolved,
      replies: liveReplies(thread).map(({ id, author, text, createdAt }) => ({
        id,
        author,
        text,
        createdAt
      }))
    }
  })
}

/**
 * Draws a page to a JPG `width` pixels wide (its longest side at most 4096) at `output`; null
 * when the page draws nothing. `bounds` is what the image covers, in canvas units, so a point
 * of the image is `bounds.x + px / scale`.
 */
async function render(graph: SceneGraph, pageId: string, width: number, output: string) {
  const page = pageOf(graph, pageId)
  await loadDocumentPage(graph, page.id)
  const ids = [...page.childIds]
  const missingFonts = await loadFonts(graph, ids)
  const bounds = ids.length > 0 ? exportBounds(graph, ids) : null
  if (!bounds) return { image: null, missingFonts }
  const w = bounds.maxX - bounds.minX
  const h = bounds.maxY - bounds.minY
  const scale = Math.min(width / w, MAX_SIDE / Math.max(w, h))
  const bytes = await headlessRenderNodes(graph, page.id, ids, {
    scale,
    format: 'JPG',
    quality: 85,
    // A JPG has no transparency: the page's own colour fills between frames, as in the editor.
    background: getPageColor(page)
  })
  if (!bytes) return { image: null, missingFonts }
  await writeFile(output, bytes)
  return {
    image: { width: Math.ceil(w * scale), height: Math.ceil(h * scale) },
    bounds: { x: bounds.minX, y: bounds.minY, width: w, height: h },
    scale,
    missingFonts
  }
}

/**
 * The layer `nodeId` and its page, loading only the page the file keeps it on. Pages, the document,
 * and what an internal page holds are no layers to draw.
 */
async function layerOf(graph: SceneGraph, nodeId: string): Promise<[SceneNode, SceneNode]> {
  const pageId = graph.pageOf(nodeId) ?? (await pendingFigPageOfNode(graph, nodeId))
  const page = graph.getPages().find((candidate) => candidate.id === pageId)
  if (!page || page.id === nodeId) throw new CoworkFailureError('no-node')
  await loadDocumentPage(graph, page.id)
  const node = graph.getNode(nodeId)
  if (!node || hasReadOrderId(graph, node)) throw new CoworkFailureError('no-node')
  return [node, page]
}

/** The fonts of the layers under `ids`, loaded; answers the ones that could not be. */
async function loadFonts(graph: SceneGraph, ids: string[]): Promise<string[]> {
  const fonts = await prepareGraphFonts(graph, ids)
  return uniq(fonts.issues.map((face) => `${face.family} ${face.name}`.trim()))
}

/**
 * Draws one layer alone to a PNG at `output`, as large as fits in `width` by `height`; the image is
 * null when the layer draws nothing. What it draws outside its box, such as a shadow, is in it.
 */
async function renderNode(
  graph: SceneGraph,
  nodeId: string,
  { width, height, output }: { width: number; height: number; output: string }
) {
  const [layer, page] = await layerOf(graph, nodeId)
  const missingFonts = await loadFonts(graph, [layer.id])
  const node = {
    id: layer.id,
    name: layer.name,
    pageId: page.id,
    width: layer.width,
    height: layer.height
  }
  // A text counts by its ink, as it does when it is drawn.
  await measureTextHeadlessly()
  const bounds = exportBounds(graph, [layer.id])
  const w = bounds ? bounds.maxX - bounds.minX : 0
  const h = bounds ? bounds.maxY - bounds.minY : 0
  if (w <= 0 || h <= 0) return { node, image: null, missingFonts }
  // A hair under the exact fit, as a side a rounding error over a whole pixel takes another one.
  const fit = Math.min(Math.floor(width) / w, Math.floor(height) / h, MAX_SIDE / Math.max(w, h))
  const scale = Math.min(fit * (1 - 1e-9), MAX_NODE_SCALE)
  const bytes = await headlessRenderNodes(graph, page.id, [layer.id], { scale, format: 'PNG' })
  const image = bytes ? imageSize(bytes) : null
  if (!bytes || !image) return { node, image: null, missingFonts }
  await writeFile(output, bytes)
  return { node, image: { width: image.width, height: image.height }, missingFonts }
}

/** Changes the comments as `action` says and writes the whole document to `output`. */
async function comment(
  graph: SceneGraph,
  output: string,
  authorName: string,
  action: CoworkAction
) {
  const author = { name: authorName }
  const now = commentTimestamp()
  const threads = readComments(graph)
  let threadId: string
  let next: CommentThread[]
  if (action.type === 'add') {
    const page = pageOf(graph, action.pageId)
    await loadDocumentPage(graph, page.id)
    const thread = createCommentThread(graph, {
      pageId: page.id,
      at: { x: action.x, y: action.y },
      author,
      text: action.text,
      now
    })
    threadId = thread.id
    next = [...threads, thread]
  } else {
    if (!findLiveCommentThread(threads, action.threadId)) throw new CoworkFailureError('no-thread')
    threadId = action.threadId
    next = editCommentThread(threads, threadId, now, (thread) =>
      action.type === 'reply'
        ? replyToCommentThread(thread, createCommentReply(author, action.text, now))
        : resolveCommentThread(thread, action.resolved, now)
    )
  }
  writeComments(graph, next)
  await writeFigDocument(graph, output)
  return { threadId, comments: await threadsOf(graph) }
}

export async function runCoworkRequest(request: CoworkRequest): Promise<unknown> {
  const graph = await open(request.file)
  switch (request.command) {
    case 'pages':
      return { pages: graph.getPages().map((page) => ({ id: page.id, name: page.name })) }
    case 'render':
      return render(graph, request.pageId, request.width, request.output)
    case 'renderNode':
      return renderNode(graph, request.nodeId, request)
    case 'comments':
      return { comments: await threadsOf(graph) }
    default: {
      // The graph now holds the change; the next request reads the file the caller keeps.
      cached = null
      return comment(graph, request.output, request.author, request.action)
    }
  }
}

/** Answers requests from stdin, one at a time, until it closes. */
export async function serveCoworkHeadless(): Promise<void> {
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line.trim()) continue
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), envelopeSchema), line)
    const id = parsed.success ? (parsed.output.id ?? null) : null
    try {
      const request = v.parse(coworkRequestSchema, parsed.success ? parsed.output : null)
      const result = await runCoworkRequest(request)
      process.stdout.write(`${JSON.stringify({ id, ok: true, result })}\n`)
    } catch (error) {
      const reason = error instanceof CoworkFailureError ? error.reason : 'unreadable'
      const message = errorMessage(error)
      process.stdout.write(`${JSON.stringify({ id, ok: false, reason, message })}\n`)
    }
  }
}
