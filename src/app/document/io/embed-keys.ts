/**
 * The key a framing page opened each document under (cowork: its path in the project, such as
 * `.canvas/flyer.fig`), which `list_documents` reports so the page's server can tell which open
 * document is which file.
 */
const keys = new WeakMap<object, string>()

export function setEmbedKey(document: object, key: string | undefined): void {
  if (key === undefined) keys.delete(document)
  else keys.set(document, key)
}

export function embedKeyOf(document: object): string | undefined {
  return keys.get(document)
}
