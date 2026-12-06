import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { figThumbnailSize } from '#cli-tests/helpers/fig'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { SceneGraph } from '@open-pencil/scene-graph'
import { readComments } from '@open-pencil/scene-graph/comments'
import { imageSize } from '@open-pencil/scene-graph/images'

import { runCoworkRequest, type CoworkThread } from '#cli/cowork/headless'
import { loadDocument } from '#cli/headless'

setDefaultTimeout(30_000)

/** A design of two pages: a 400 × 200 frame at (100, 50), and a page with one rectangle. */
async function writeDesign() {
  const graph = new SceneGraph()
  const [first] = graph.getPages()
  first.name = 'Desktop'
  graph.createNode('FRAME', first.id, {
    name: 'Home',
    x: 100,
    y: 50,
    width: 400,
    height: 200,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0.5, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const second = graph.addPage('Phone')
  graph.createNode('RECTANGLE', second.id, { name: 'Card', width: 50, height: 80 })
  const dir = await mkdtemp(join(tmpdir(), 'open-pencil-cowork-'))
  const file = join(dir, 'design.fig')
  await Bun.write(file, (await new IORegistry(BUILTIN_IO_FORMATS).writeDocument('fig', graph)).data)
  return { dir, file }
}

test('lists pages and draws one to the width asked, with the canvas area it covers', async () => {
  const { dir, file } = await writeDesign()
  const { pages } = (await runCoworkRequest({ command: 'pages', file })) as {
    pages: Array<{ id: string; name: string }>
  }
  expect(pages.map((page) => page.name)).toEqual(['Desktop', 'Phone'])

  const output = join(dir, 'page.jpg')
  const drawn = (await runCoworkRequest({
    command: 'render',
    file,
    pageId: pages[0].id,
    width: 800,
    output
  })) as { image: { width: number; height: number }; bounds: unknown; scale: number }
  expect(drawn.bounds).toEqual({ x: 100, y: 50, width: 400, height: 200 })
  expect(drawn.scale).toBe(2)
  expect(drawn.image).toEqual({ width: 800, height: 400 })
  expect(imageSize(new Uint8Array(await readFile(output)))).toEqual({ width: 800, height: 400 })
})

test('adds, answers, resolves and reopens a comment through the file', async () => {
  const { dir, file } = await writeDesign()
  const original = await loadDocument(file)
  const [desktop, phone] = original.getPages()
  const frameId = desktop.childIds[0]

  const output = join(dir, 'next.fig')
  const added = (await runCoworkRequest({
    command: 'comment',
    file,
    output,
    author: 'You',
    action: { type: 'add', pageId: desktop.id, x: 300, y: 100, text: 'Bigger title' }
  })) as { threadId: string; comments: CoworkThread[] }
  expect(added.comments).toEqual([
    expect.objectContaining({ id: added.threadId, number: 1, x: 300, y: 100, author: 'You' })
  ])

  // The new file keeps the comment on the frame under it, as a person's own, and the other page.
  const written = await loadDocument(output)
  const [thread] = readComments(written)
  expect(thread).toMatchObject({ nodeId: frameId, text: 'Bigger title', author: 'You' })
  expect(thread.agent).toBeUndefined()
  expect(written.getPages().map((page) => page.id)).toEqual([desktop.id, phone.id])
  expect(figThumbnailSize(new Uint8Array(await readFile(output))).width).toBeGreaterThan(0)

  const reply = (await runCoworkRequest({
    command: 'comment',
    file: output,
    output,
    author: 'You',
    action: { type: 'reply', threadId: added.threadId, text: 'Done' }
  })) as { comments: CoworkThread[] }
  expect(reply.comments[0].replies.map((entry) => entry.text)).toEqual(['Done'])

  for (const resolved of [true, false]) {
    await runCoworkRequest({
      command: 'comment',
      file: output,
      output,
      author: 'You',
      action: { type: 'resolve', threadId: added.threadId, resolved }
    })
    const read = (await runCoworkRequest({ command: 'comments', file: output })) as {
      comments: CoworkThread[]
    }
    expect(read.comments[0].resolved).toBe(resolved)
  }
})

test('names what is wrong with the file or the request', async () => {
  const { dir, file } = await writeDesign()
  await expect(
    runCoworkRequest({ command: 'pages', file: join(dir, 'missing.fig') })
  ).rejects.toMatchObject({ reason: 'not-found' })
  await expect(
    runCoworkRequest({
      command: 'comment',
      file,
      output: join(dir, 'x.fig'),
      author: 'You',
      action: { type: 'resolve', threadId: 'nope', resolved: true }
    })
  ).rejects.toMatchObject({ reason: 'no-thread' })
})
