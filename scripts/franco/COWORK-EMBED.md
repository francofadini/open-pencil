# OpenPencil for cowork

This archive holds the OpenPencil editor as cowork frames it, and the MCP bridge its agents reach
it through. Built from the `cowork` branch of `francofadini/open-pencil` by
`scripts/franco/cowork-release.sh`; `VERSION` names the commit.

- `editor/`: the editor, built for the address `/canvas-editor/` (Vite `base`). Serve every file
  under that prefix as it is, `.wasm` as `application/wasm`, with any unknown path under the prefix
  answered by `editor/index.html`. Hashed files in `editor/assets/` never change. No service worker,
  no Cloud, no usage stats.
- `bridge/`: `openpencil-mcp-http.mjs`, the MCP server with every dependency inside, and the
  WebAssembly files it loads from beside itself (`taffy.wasm`, `canvaskit.wasm`, `harfbuzz.wasm`).
  Keep them in the same folder. `openpencil-headless.mjs` beside it reads, draws, and comments on
  a design without the editor ([Without the editor](#without-the-editor)), with the fonts in
  `core/assets/`.

## Framing the editor

```
<iframe
  src="<origin>/canvas-editor/?embedder=<page origin>&profile=cowork&locale=es"
  allow="fullscreen; clipboard-read; clipboard-write">
```

- `allow="fullscreen"` lets Present fill the screen: from another origin the editor may not
  otherwise, and it then plays inside the frame. Size the frame to the area that shows it, as a
  frame taller than what shows cuts the bottom of what it presents there.
- Download is a plain download (an `<a download>` of the file), not a save dialog. A
  `sandbox`ed frame needs `allow-downloads`; in Electron the window's session decides where it
  goes (`will-download`, or the default save dialog).

- `locale` (optional, cowork only) is the page's language as a BCP 47 tag (`es`, `pt-BR`...); the
  editor uses the closest it has from the first screen. `appearance` can change it later.

- `embedder` is the page's origin: `http(s)://host[:port]`, or with `profile=cowork` also an app's
  own scheme such as `t3code://app`, compared as written with each message's origin.
- `profile=cowork` gives the trimmed editor: no tabs, Home, menus, right panel, Share, Code, or AI
  chat; the left panel is Layers | Brand Kit and can be hidden; the toolbar is Move, Hand, Comment,
  then Zoom to fit (clear of the controls floating over the canvas), Download (a menu: PNG or JPG at 2x, PDF, or SVG, of the selection, else of the page; a presentation's PDF has every slide), and Present; the desktop layout at
  any width. Right-click menus (canvas and layers) keep only the clipboard, Duplicate, Delete,
  Bring to front, Send to back, Group, Ungroup, Lock, the flips, and Set as thumbnail. Without it
  the editor is upstream's.

Talk to it with `connectOpenPencil(iframe, { save })` from `@open-pencil/embed` (this branch's
version), or post the same messages yourself: `{ openpencil: 1, id, method, params }`, answered
with `{ openpencil: 1, reply: id, result }` or `{ ..., error }`; events are
`{ openpencil: 1, event, data }`. Files travel as `File` objects.

### Page → frame (requests)

| Method | Params | What it does |
| --- | --- | --- |
| `connect` | `{}` | Answers once the frame listens. |
| `open` | `{ file: File, save?: boolean, key?: string, node?: string, discard?: boolean \| 'exported' }` | Opens the file. With `key` (cowork: the project-relative path, e.g. `.canvas/flyer.fig`) the document gets its own hidden tab; opening a key already open only shows it (the file is not read again), so the page may send an empty `File` then; an empty file for a key the frame does not have open (after a reload, say) is refused with the error `not-open` (`DOCUMENT_NOT_OPEN`, the `EmbedRequestError`'s `message`): send the real file. With `dock=chat` a file sent for a key already open is read again, or refused with `unsaved-edits` when the person's edits were kept instead, which `discard` drops ([With the chat docked below](#with-the-chat-docked-below)). With `save`, its saves go to the page's `save`, and keyed documents autosave about 3 s after the last edit. `node` is a layer to show ([Opening on a layer](#opening-on-a-layer)). |
| `create` | `{ kind: 'design' \| 'board' \| 'slides', name: string, key?: string }` | A blank document of that kind called `name`, kept by the page; the frame calls `save` with its first file at once. A key already open is only shown. |
| `showPage` | `{ id: string }` | Only with `dock=chat`: shows that page of the document in front, or in a presentation that slide, fitted. Takes an id from the last `pages`; any other, such as a presentation's page, is refused with the error `page-not-found` (`PAGE_NOT_FOUND`). |
| `chatRoom` | `{ height: number }` | Only with `dock=chat`: how many pixels of the page's bottom the app's message box floats over ([With the chat docked below](#with-the-chat-docked-below)). |
| `setTool` | `{ tool: 'hand' \| 'comment' }` | Only with `dock=chat`: switches the active tool between panning (`hand`) and leaving comments (`comment`). |
| `close` | `{ key: string }` | Closes that document's tab without saving. |
| `export` | `{}` | Answers `{ file }`: the last opened or shown document as `.fig`, and counts it as saved. With `dock=chat` it stays unsaved ([With the chat docked below](#with-the-chat-docked-below)). |
| `exportAs` | `{ format: 'png' \| 'jpg' \| 'pdf' \| 'svg' }` | Answers `{ file }`: what the person looks at, as the cowork Download menu makes it (`src/app/cowork/export.ts`): the selection, else the page (in a presentation the slide on screen, else the first one not skipped); PNG and JPG at 2x; a presentation's PDF has every slide, whatever is selected. The file is named after the layer when one is selected, else the document, with the format's extension (`Flyer.png`). When there is nothing to draw (an empty page) it is refused with the error `nothing-to-export` (`NOTHING_TO_EXPORT`). Unlike `export`, the document's saved state does not change. |
| `automation` | `{ url: 'ws(s)://…', token: string }` | Connects the editor to the MCP bridge at `url` (cowork: `ws(s)://<its origin>/canvas-bridge`) with the app token. Asking again with the same url and token takes the bridge back if another editor took it (call it when your window regains focus); a different url or token replaces the connection. |
| `publishLibrary` | `{ file: File, libraryId: string, name: string }` | Publishes the `.fig` as a library (a new revision each call), enables it in every open document and in each document opened or created later, and shows it in the Brand Kit tab (components named like a logo under Logo, the rest under Components). Answers `{ colors, colorCount, fonts, fontCount, componentCount, hasLogo }`: hex `#RRGGBB` of the first six color styles and color variables, how many there are in all, the font families its text styles and then its text layers use (each once; the text layers' from the one set largest, which the Brand Kit tab labels Titles and the next Text when the file has no text styles) and how many, how many components it publishes, and whether a component or layer is named like a logo (a word starting with "logo"). |
| `appearance` | `{ theme: 'light' \| 'dark', cssVars?: Record<'--name', string>, locale?: string }` | Sets the editor's theme and CSS custom properties on its root: cowork's theme variables, under cowork's own names (see [cowork's theme](#coworks-theme)), and any editor token by name. Variables left out of a later call are removed, and the editor's own values come back. `locale` (a BCP 47 tag) switches the editor's language at once, to the closest it has; without it the editor keeps the language it has (from `?locale=`, else the browser's). Around the design the canvas is a neutral gray that follows the theme (#F5F5F5 light, #1E1E1E dark), whatever page color the file keeps; the file is not changed. |
| `identity` | `{ name: string }` | Who the person is: the comments they write carry this name. Until it is sent (or with an empty name) they are "You" in the editor's language. |

### Frame → page

| Message | Data | Meaning |
| --- | --- | --- |
| request `save` | `{ file: File, key?: string }` | Keep this file for the document with that key. Answer `{}` once written; throw to tell the frame it was not kept. |
| event `ready` | `{}` | The frame started listening (connect again). |
| event `opened` | `{ name: string, key?: string }` | A document is shown. |
| event `edited` | `{ edited: boolean, key?: string }` | That document has, or no longer has, unsaved edits. |
| event `pages` | `{ pages: [{ id: string, name: string }], current: string, kind: 'pages' \| 'slides', key?: string }` | Only with `dock=chat`: the pages of the document in front, in order, and the one on screen; for a presentation (`kind: 'slides'`) its slides, in the deck's order. |
| event `tool` | `{ tool: 'hand' \| 'comment' }` | Only with `dock=chat`: the active tool of the document in front, once a document opens and each time it changes. |
| event `openBrandKit` | `{}` | The person clicked "Open the Brand Kit" in the Brand Kit tab. |

### Opening on a layer

`open` with `node`, a layer's id such as `481823245:138`, switches to the page that layer is on,
selects it, and fits it in the canvas clear of the controls floating over it. It works for a file
opened now and for a key already open (with an empty `File` too), in the panel and with
`layout=phone`, and changes nothing in the file: no `edited` event, no `save`.

- Call it whenever, also while the frame is hidden or has no size: `open` answers once the page is
  loaded and the layer selected, and the view lands when the frame is shown. While the frame is
  still growing, as a panel sliding open, the layer is fitted again, until its size has been still
  for about half a second or the person clicks, scrolls, or types.
- An id the document lacks, a page's id, or a layer on an internal page is ignored: the document
  opens as without `node`.
- `node` counts for that call only. A later `open` of the key without it leaves the view as the
  person has it. If the frame was never shown in between, that plain `open` also drops the layer
  still waiting (it stays selected, on its page, and the whole page is fitted instead), so do not
  follow an `open` with `node` with a plain one for the same click.
- A layer inside a component's instance has an id only while the document stays open in this frame
  (`0:…`, given as pages load), so it is ignored when the file is opened anew: name the instance or
  a frame around it.

### In cowork's phone app

The phone app shows the editor full screen in a `react-native-webview`, from `editor/` served by
the app at `http://127.0.0.1:<port>/canvas-editor/` (the build expects that prefix):

```
http://127.0.0.1:<port>/canvas-editor/?embedder=cowork-phone%3A%2F%2Fapp&profile=cowork&layout=phone&locale=es
```

- `layout=phone` (with `profile=cowork` only) keeps the phone layout, trimmed as the side panel
  is: the canvas, a bottom toolbar with Move, Hand, Comment, and a bottom drawer with only Pages
  and Layers. No undo/redo, share, file menu, presence, Properties, Code, AI chat, or Download.
  Comment cards fit the screen's width and the height the on-screen keyboard leaves visible
  (`visualViewport`). Without it the editor keeps cowork's desktop layout.
- The phone has no rulers, so a swipe from the left or top edge never draws a guide; the guides a
  file has still show.
- With `embedder=cowork-phone://app` and `window.ReactNativeWebView` present, there is no page
  around the frame: the editor posts every message to the app as
  `window.ReactNativeWebView.postMessage(JSON.stringify(message))` (read it in `onMessage` as
  `JSON.parse(event.nativeEvent.data)`), and the app sends its own with
  `injectJavaScript("window.coworkPhoneHost(" + JSON.stringify(message) + "); true;")` (a message
  object or its JSON string). The messages are the ones above, `{ openpencil: 1, … }`.
- Wait for the event `ready` before calling `window.coworkPhoneHost`: the global exists from then
  on. Then `connect`, `appearance` (theme, `cssVars`, locale), `identity` (`{ name: "Vos" }`), and
  `open`.
- Files cross as `{ name, base64 }` instead of `File`, both ways: in `open`'s and
  `publishLibrary`'s `params.file` from the app, and in the `save` request's `params.file` and
  `export`'s and `exportAs`'s `result.file` from the editor (the phone's share button asks
  `exportAs` for a PNG, JPG, PDF, or SVG and hands it to the share sheet). Answer `save` with
  `{ openpencil: 1, reply: <its id>, result: {} }` (or `error: "<reason>"`).

#### With the chat docked below

`&dock=chat`, valid only with `profile=cowork&layout=phone`, is for an app that draws its chat's
message box under or over the WebView's bottom edge and its own native Comment button. Without it
nothing in this section applies.

- There is no drawer and no bottom floating toolbar. The page adds no safe area of its own.
- To let the box float over the page, make the WebView reach under it and send `chatRoom` with how
  much of the page it covers, after `ready` and on each change. Only that height is reserved at the
  bottom: fitted designs and comment cards move up by `chatRoom`, and the canvas still draws behind
  the box; a view the person moved keeps its scale and the point at the centre of what is free.
- The editor starts in `hand` (pan) mode on every opened, created, or switched document and never
  falls back to `select` (even on Escape). Use `setTool` (`'hand'` or `'comment'`) from the native
  Comment button to toggle comment mode, and follow the `tool` event to keep the button in sync.
- Make the WebView shorter or taller at will, also animated. A design still fitted is fitted again,
  whole, to each size (a layer opened with `node` likewise); one the person zoomed or panned keeps
  its scale and the point at its centre. The earlier size gives the earlier view back.
- `pages` is sent once a document is open (after `opened`), when another comes to the front, and
  when pages are added, removed, renamed, or reordered, or another is shown. It is not repeated
  when nothing changed, such as after an `open` of the document already in front, so keep the last
  one by `key`.
- In a presentation `pages` has `kind: 'slides'` and lists every slide, also the ones presenting
  skips, as they are added, removed, or reordered. A slide's `name` is its number in the deck, `-`
  when skipped, so show your own. `current` is the slide on screen, whatever put it there, such as
  an `open` with `node`; the first one while the whole deck shows; and `""` with an empty `pages`
  when the deck has no slides. Showing a slide is not an edit: no `edited`, no `save`.
- When the file changed on the computer, send `open` again with the same `key` and the new file,
  without `close` first, which would forget the view. The document changes in place, without a
  loading screen: the page or slide on screen (by id), the zoom, the position, and a comment being
  written stay. If that page or slide is gone, the first one shows, fitted. With `node` it
  then goes to that layer. An empty file only shows the document, as ever.
- `open` with a real file for the document already open answers `{}` only once that file is what is
  on screen, and counts it as saved. An edit made from then on is the person's: `edited: true`
  follows, also when it lands before the answer, so look at the last `edited` when `{}` arrives.
- When the document has edits not saved yet, made before the call or while the file was read, the
  file is not taken: the edits stay on screen and `open` is refused with the error `unsaved-edits`
  (`UNSAVED_EDITS`, the `EmbedRequestError`'s `message`; on the phone
  `{ openpencil: 1, reply: <id>, error: "unsaved-edits" }`). `edited: true` and `save` follow as for
  any edit, so do not let that `save` replace the newer file unasked.
- Text typed so far counts as an edit even while the text is still open. Once a file is taken, a
  text still open is closed and a layer being dragged goes back, so neither goes on in the newer
  file. A layer being moved, resized, or turned is an edit only once let go.
- To open the computer's version over the person's edits, send `open` with `discard: true` beside
  the same `key` and the real file. It never answers `unsaved-edits`: edits made before the call or
  while the file is read are dropped for good (undo does not bring them back), with a drag or text
  being typed, and `edited: false` comes before the `{}` if there were any. The page, zoom, position, and a comment
  being written stay as for any newer file, and `node` works the same. If the file cannot be read,
  or the call is `interrupted`, the edits are still there. Without `dock=chat`, for a key not open
  yet, or with an empty file, `discard` changes nothing.
- When the last `export`'s file was written to the computer and no `edited: true` came after its
  answer, send a newer file with `discard: "exported"`: it drops only the edits that export has. An
  edit made since, even one whose event is still on its way or made while the file is read, is kept
  and the `open` is refused with `unsaved-edits`, so nothing is lost unseen as with `true`.
- It is refused with the error `interrupted` (`OPEN_INTERRUPTED`) when a newer `open` with a file,
  another page being shown, or `close` stopped it while the file was read: the document is not that
  file, and no edit was the reason. Send the file again unless a newer `open` replaced it.
- `save` is asked only for edits of the design on screen. A design left as it was saved, by an undo
  or a cancelled drag, is not sent, and a save still being written out when a newer file takes the
  design's place is dropped: no `save` with the old design is posted after that `open`'s `{}`. One
  posted before the `{}` may be of the old design, so do not write it and answer it with an error;
  once the file is in it is not sent again. An edit made after the file is in is saved as ever.
- `export` does not count as a save: with unsaved edits, `edited` stays true, and a newer file is
  refused with `unsaved-edits`, until a `save` the editor asks for is answered `{}`. So if the
  computer refuses the exported file, the edits are still safe.
- After an `export` with unsaved edits, expect a `save` within about 5 s while the page runs, even
  if you wrote the exported file and even if the editor had given up retrying a failed `save`. It
  can arrive while the export is still being written, so write one file at a time, in the order they
  arrive, each checked against the file time the one before left. Usually it is the same design
  again; answer it as any `save`, and `edited: false` follows. Until then the document is edited
  even if everything is undone, as the computer may have the exported file.
- The first edit an `export` may not have sends `edited: true` again, always after that `export`'s
  answer, also when it was made while the file was being written. So an `edited: true` before the
  answer is about edits the file has or that will be told again, and with none after it, writing
  the file leaves nothing of the person's behind, whatever `edited` last said. Until such an event,
  a `save` has the exported design or an older one: if you wrote the export, answer it `{}` without
  writing it.
- An export does not start a loop: once that `save` is answered `{}`, no other comes until the next
  edit. One answered with an error is retried after 5, 15, and 30 s, then not until the next edit or
  `export`. A document opened without `save` stays edited after an `export`, as none is asked.
- A file that cannot be read is answered with another error and leaves the document as it was. A
  refused `open` ignores its `node`. An empty file with `node` still only shows the layer, whatever
  is unsaved.
- Opening a comment card may move the design up to keep the card above the keyboard and the chat
  box; closing it puts the design back.

An agent's calls leave the person's selection as it was, so what the assistant drew does not stay
selected in the person's view. Agents' calls that name no document go, as upstream, to the document that agent session last
worked on, and at first to the one in front, so a person who shows another design mid-turn does
not pull the agent into it. An agent picks another document with `document_id` from
`list_documents`.

### cowork's theme

`appearance.cssVars` takes cowork's own theme variables, so cowork can pass the values it has
(any CSS color; `--radius` a length). Each paints these editor tokens
(`src/app/cowork/theme.ts`, `src/app/cowork/chrome.css`); one left out leaves its tokens as the
editor's light or dark theme has them, so send them all. The canvas around the design and its
rulers keep the editor's neutral gray.

| Variable | What it paints in the editor |
| --- | --- |
| `--background` | The left panel (Layers and Brand Kit) and every panel surface (`--color-panel`). |
| `--foreground` | Text and icons (`--color-surface`). |
| `--card` | Text fields (`--color-input`) and the selected layer row (`--color-panel-selected-muted`). |
| `--card-foreground` | Not read: text on cards is `--foreground`. |
| `--popover` | What floats over the canvas (toolbar, chips, minimap frame) and menus and dialogs. |
| `--popover-foreground` | Text and icons on those. |
| `--secondary` | Secondary panel areas (`--color-panel-secondary`). |
| `--secondary-foreground` | Not read: that text is `--foreground`. |
| `--muted` | Fields and the Layers / Brand Kit switch (`--color-panel-field`). |
| `--muted-foreground` | Muted text, section headings, idle icons (`--color-muted`). |
| `--accent` | Row and button hover (`--color-hover`). |
| `--accent-foreground` | Not read: hovered text is `--foreground`. |
| `--input` | Field hover (`--color-panel-field-hover`). |
| `--border` | Borders and dividers (`--color-border`). |
| `--ring` | Focus outlines (`--color-panel-focus`). |
| `--primary` | The active tool, Present, selected states, links (`--color-accent`, `--color-panel-selected`, `--color-primary`). The selection drawn on the canvas keeps the editor's blue. |
| `--primary-foreground` | Text and icons on `--primary` (`--color-on-accent`, `--color-on-primary`). |
| `--radius` | Corners: `--radius-lg` is it, `-sm` 4 px less, `-md` 2 px less, `-xl` 4 px more. |
| `--font-sans` | The interface font. |

## Running the bridge

```
PORT=<free port> \
OPENPENCIL_MCP_AUTH_TOKEN=<server token> \
OPENPENCIL_MCP_APP_TOKEN=<app token> \
OPENPENCIL_MCP_SOCKET=<state dir>/mcp.sock \
OPENPENCIL_MCP_DISCOVERY_PATH=<state dir>/mcp.json \
OPENPENCIL_MCP_ROOT=<an empty dir> \
OPENPENCIL_MCP_HOST=cowork \
OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE=1 \
OPENPENCIL_MCP_DISABLED_TOOLS=open_document,create_document,close_document,list_recent_documents,eval \
node bridge/openpencil-mcp-http.mjs
```

Node 22 or later, or Electron as Node (`ELECTRON_RUN_AS_NODE=1 <electron> bridge/openpencil-mcp-http.mjs`).
It listens on `127.0.0.1:$PORT` only:

- `GET /health`: `{ status: 'ok' | 'no_app', version, … }`, no token needed.
- WebSocket on any path: the editor's connection (proxy cowork's `/canvas-bridge` to `ws://127.0.0.1:$PORT/`). It registers with the app token; a newer registration closes the older editor's socket with code 4000, and that editor waits for `automation` again or for its window's focus instead of retrying.
- `/mcp`: Streamable HTTP MCP for agents, with `Authorization: Bearer <client token>`, where the
  client token is `mcpClientToken(serverToken)` from `@open-pencil/mcp` (`mcp` scope only). The
  server token works too and reaches everything (`/rpc`, `/files`): keep it inside cowork.

| Variable | Meaning |
| --- | --- |
| `PORT` | TCP port (default 7600; `0` turns TCP off). |
| `OPENPENCIL_MCP_AUTH_TOKEN` | The server token (every scope). Unset: one is made up; empty: no auth. |
| `OPENPENCIL_MCP_APP_TOKEN` | A token that can only register as the editor. |
| `OPENPENCIL_MCP_SOCKET` | Unix socket path. Set it, or it takes the desktop app's default. |
| `OPENPENCIL_MCP_DISCOVERY_PATH` | Where `mcp.json` is written. Set it, or it takes the desktop app's default and its agents land in cowork's editor. |
| `OPENPENCIL_MCP_ROOT` | The only folder file tools may touch. |
| `OPENPENCIL_MCP_HOST` | `cowork`: tailors disconnect errors so agents reopen Canvas with `panel_open_file` instead of stopping for the desktop app. |
| `OPENPENCIL_MCP_EXIT_ON_STDIN_CLOSE` | `1`: exit when stdin closes (keep a pipe open from the parent). |
| `OPENPENCIL_MCP_DISABLED_TOOLS` | Comma-separated tool names to leave out. |
| `OPENPENCIL_MCP_APP_TIMEOUT_MS`, `OPENPENCIL_MCP_SESSION_IDLE_TIMEOUT_MS`, `OPENPENCIL_MCP_SCOPE`, `OPENPENCIL_MCP_CORS_ORIGIN`, `OPENPENCIL_MCP_TOKENLESS_CLIENTS`, `OPENPENCIL_MCP_EVAL` | As upstream (`--help`). |

Not inside: the HTML engine's WebAssembly, so tools that read HTML on the server side fail;
agents' design tools run in the editor and are unaffected.

`list_documents` (through `/rpc`: `{ "command": "list_documents", "args": {} }`) gives each open
document's `key`, as the page opened it, so the server can tell whether a file is open in the
editor and send it a tool call with that document's `id`:
`{ "command": "tool", "args": { "name": "add_comment", "args": { … }, "document_id": "<id>" } }`.

## Without the editor

`ELECTRON_RUN_AS_NODE=1 <electron> bridge/openpencil-headless.mjs` (or Node 22 or later) reads one
JSON request per line on stdin and writes one answer per line on stdout, in order, until stdin
closes: `{ "id", "ok": true, "result" }`, or `{ "id", "ok": false, "reason", "message" }` with
`reason` one of `not-found`, `unreadable`, `no-page`, `no-node`, `no-thread`. It keeps the last document it
read while its file is unchanged. Fonts are the machine's, then Google Fonts and Fontsource as the
editor loads them; text in a font it cannot get is drawn in a stand-in.

| `command` | Other fields | `result` |
| --- | --- | --- |
| `pages` | `file` | `{ pages: [{ id, name }] }` |
| `render` | `file, pageId, width, output` | Writes the page as a JPG `width` pixels wide (longest side at most 4096) to `output`: `{ image: { width, height }, bounds: { x, y, width, height }, scale, missingFonts }`, `bounds` in canvas units, so an image point is `bounds.x + px / scale`; `{ image: null, missingFonts }` when the page draws nothing. |
| `renderNode` | `file, nodeId, width, height, output` | Writes that layer alone, on any page and however nested, as a PNG as large as fits in `width` by `height` (at most 4 pixels per canvas unit, longest side at most 4096) to `output`, transparent outside the layer: `{ node: { id, name, pageId, width, height }, image: { width, height }, missingFonts }`, `node`'s size in canvas units. The image also holds what the layer draws outside its box, such as a shadow, and only what the frames around it do not clip. `image` is null, with nothing written, when the layer draws nothing (hidden, say). `no-node` when the document has no such layer, or the id is a page's, the document's, on an internal page, or of a layer inside an instance (the file keeps no id for those). |
| `comments` | `file` | `{ comments }`: each thread not deleted, `{ id, number, pageId, x, y, author, text, createdAt, resolved, replies: [{ id, author, text, createdAt }] }`, `x, y` where its pin is now. |
| `comment` | `file, output, author, action` | Writes the document with the change to `output` (the caller replaces the file): `{ threadId, comments }`. `action` is `{ type: 'add', pageId, x, y, text }` (pinned on the layer under the point, as the Comment tool does), `{ type: 'reply', threadId, text }`, or `{ type: 'resolve', threadId, resolved }`. Comments carry `author` as a person's. |
