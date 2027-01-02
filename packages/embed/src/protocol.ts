import * as v from 'valibot'

/** The protocol's version, carried by every message as its `openpencil` field. */
export const EMBED_PROTOCOL_VERSION = 1

const fileSchema = v.instance(File)
const noParamsSchema = v.optional(v.object({}), {})
const noResultSchema = v.optional(v.object({}), {})
/**
 * The page's own name for a document, such as the path it keeps the file at: a document opened or
 * created with one is a tab of its own, and every save and event about it carries it.
 */
const keySchema = v.optional(v.string())
/** The tools a docked phone host can switch between (`hand` to pan, `comment` to comment). */
const dockToolSchema = v.picklist(['hand', 'comment'])

/** The error `open` answers when the page sends an empty file for a key the frame does not have. */
export const DOCUMENT_NOT_OPEN = 'not-open'

/**
 * The error `open` answers when a file sent for a document already open was not taken because the
 * document has edits not saved yet, made before it was sent or while it was read; they are kept.
 */
export const UNSAVED_EDITS = 'unsaved-edits'

/**
 * The error `open` answers when something else took the place of a file sent for a document already
 * open while it was read, such as a newer `open`, another page being shown, or the document closing.
 */
export const OPEN_INTERRUPTED = 'interrupted'

/** The error `exportAs` answers when what it would take, the selection or the page, is empty. */
export const NOTHING_TO_EXPORT = 'nothing-to-export'

/** The error `showPage` answers for an ID that is no page, or slide, of the document shown. */
export const PAGE_NOT_FOUND = 'page-not-found'

/** A request's arguments and the answer it expects. */
export type MethodSpec = {
  params: v.GenericSchema<unknown, object>
  result: v.GenericSchema<unknown, object>
}
export type MethodSpecs = Record<string, MethodSpec>
export type EventSpecs = Record<string, v.GenericSchema<unknown, object>>

/** What the page asks of the frame. */
export const frameMethods = {
  /**
   * Answers once the frame listens, which is how the page knows it does. Every frame answers it,
   * whatever else it can do.
   */
  connect: { params: noParamsSchema, result: noResultSchema },
  /**
   * Opens `file` in the frame. With `save`, the document is the page's: saving it, from the
   * menu, the keyboard, autosave, or before closing, asks the page's `save` to keep the file.
   * With a `key` the frame already has open, it shows that document instead; an empty `file` with
   * a key it does not have is refused with `DOCUMENT_NOT_OPEN`, so the page sends the real file.
   * A frame that reads a real file sent for such a key refuses it with `UNSAVED_EDITS` when it kept
   * the document's edits instead, and with `OPEN_INTERRUPTED` when something else took its place.
   * With `discard`, it takes the file and drops those edits; with `discard: 'exported'`, only the
   * ones the last `export` answered already has, and later ones are still kept and refuse it.
   * With `node`, a layer's ID, the frame then shows that layer's page with the layer selected and
   * fitted in the canvas, as soon as the frame is visible; an ID the document lacks is ignored.
   */
  open: {
    params: v.object({
      file: fileSchema,
      save: v.optional(v.boolean(), false),
      key: keySchema,
      node: v.optional(v.string()),
      discard: v.optional(v.union([v.boolean(), v.literal('exported')]), false)
    }),
    result: noResultSchema
  },
  /** The open document as a `.fig` file, which the frame then counts as saved, as a download. */
  export: { params: noParamsSchema, result: v.object({ file: fileSchema }) },
  /**
   * What the person looks at as a picture or a document, as the cowork profile's Download menu
   * makes it: the selection, else the page (a presentation's slide on screen), PNG and JPG at
   * twice their size, and a presentation's PDF with every slide. Refused with `NOTHING_TO_EXPORT`
   * when that is empty.
   */
  exportAs: {
    params: v.object({ format: v.picklist(['png', 'jpg', 'pdf', 'svg']) }),
    result: v.object({ file: fileSchema })
  },
  /**
   * Starts an empty document of `kind`, named `name`, which the page keeps as `open` with `save`
   * does: the frame asks the page's `save` for its first file at once.
   */
  create: {
    params: v.object({
      kind: v.picklist(['design', 'board', 'slides']),
      name: v.pipe(v.string(), v.trim(), v.nonEmpty()),
      key: keySchema
    }),
    result: noResultSchema
  },
  /**
   * Shows the page `id` of the document in front, or in a presentation the slide `id`, fitted;
   * refused with `PAGE_NOT_FOUND`.
   */
  showPage: { params: v.object({ id: v.string() }), result: noResultSchema },
  /** Keeps `height` pixels of the page's bottom clear for the app's message box floating there. */
  chatRoom: { params: v.object({ height: v.number() }), result: noResultSchema },
  /** Picks the active tool in a docked phone editor (`hand` to pan, `comment` to comment). */
  setTool: { params: v.object({ tool: dockToolSchema }), result: noResultSchema },
  /** Closes the document the page opened or created with `key`, without saving it again. */
  close: { params: v.object({ key: v.string() }), result: noResultSchema },
  /**
   * Connects the frame's automation to an MCP bridge at `url` (`ws:` or `wss:`) with the app's
   * `token`, so agents edit the document in front. Asking again with the same bridge reconnects
   * only when another frame took the bridge over.
   */
  automation: {
    params: v.object({
      url: v.pipe(v.string(), v.regex(/^wss?:\/\//)),
      token: v.pipe(v.string(), v.nonEmpty())
    }),
    result: noResultSchema
  },
  /**
   * Publishes `file` as the library `libraryId`, called `name`, as a new revision each time, and
   * enables it in every open document.
   */
  publishLibrary: {
    params: v.object({
      file: fileSchema,
      libraryId: v.pipe(v.string(), v.nonEmpty()),
      name: v.pipe(v.string(), v.nonEmpty())
    }),
    /** What was published, enough for the page to draw a card of the library. */
    result: v.object({
      /** Hex colors (`#RRGGBB`) of the first color styles and variables, at most six. */
      colors: v.array(v.string()),
      colorCount: v.number(),
      /** Font families the text styles use, each once. */
      fonts: v.array(v.string()),
      fontCount: v.number(),
      componentCount: v.number(),
      /** Whether a component or layer is named like a logo. */
      hasLogo: v.boolean()
    })
  },
  /**
   * Follows the page's look: its light or dark theme and, optionally, CSS custom properties such
   * as `--font-sans` or an accent color, set on the frame's root element.
   */
  appearance: {
    params: v.object({
      theme: v.picklist(['light', 'dark']),
      cssVars: v.optional(v.record(v.pipe(v.string(), v.regex(/^--[\w-]+$/)), v.string())),
      /** The page's language as a BCP 47 tag, such as `es` or `pt-BR`; the closest the frame has. */
      locale: v.optional(v.string())
    }),
    result: noResultSchema
  },
  /** Who the person is, so the comments they write carry their name instead of "You". */
  identity: {
    params: v.object({ name: v.pipe(v.string(), v.trim()) }),
    result: noResultSchema
  }
} satisfies MethodSpecs

/** What the frame asks of the page. */
export const pageMethods = {
  /** Keeps the document's file. The frame counts the document saved once this answers. */
  save: { params: v.object({ file: fileSchema, key: keySchema }), result: noResultSchema }
} satisfies MethodSpecs

/** What the frame tells the page. */
export const frameEvents = {
  /**
   * The frame has started listening, said once in case the page connected before it loaded: the
   * page then asks `connect` again.
   */
  ready: v.object({}),
  /** The frame shows a document, by its name. */
  opened: v.object({ name: v.string(), key: keySchema }),
  /** The open document's edits are, or are no longer, unsaved. */
  edited: v.object({ edited: v.boolean(), key: keySchema }),
  /**
   * The pages of the document shown, or a presentation's slides (`kind`), and the one on screen,
   * once it opens and each time either changes; a frame with a page list of its own does not say
   * it. A presentation left without slides has none, and an empty `current`.
   */
  pages: v.object({
    pages: v.array(v.object({ id: v.string(), name: v.string() })),
    current: v.string(),
    kind: v.picklist(['pages', 'slides']),
    key: keySchema
  }),
  /**
   * The active tool of the document shown (`hand` or `comment`), once a document opens and each
   * time it changes; a frame with a toolbar of its own does not say it.
   */
  tool: v.object({ tool: dockToolSchema }),
  /** The person asked to open the Brand Kit's own file, which the page keeps. */
  openBrandKit: v.object({})
} satisfies EventSpecs

export type FrameMethods = typeof frameMethods
export type PageMethods = typeof pageMethods
export type FrameEvents = typeof frameEvents
