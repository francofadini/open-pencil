import { randomHex } from '@open-pencil/std/random'

/** A version 4 UUID made with `crypto.getRandomValues`, which every page has. */
export function randomUUIDFromValues(): ReturnType<Crypto['randomUUID']> {
  const hex = randomHex(16)
  const variant = '89ab'[Number.parseInt(hex[16], 16) % 4]
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`
}

/**
 * Gives `target` a `randomUUID` where the browser left it out; one it has stays. Browsers offer it
 * only on secure pages, and cowork opens the editor over plain HTTP when its computer is another
 * one: there, sending a comment failed without a word.
 */
export function provideRandomUUID(target: Partial<Pick<Crypto, 'randomUUID'>> = crypto): void {
  target.randomUUID ??= randomUUIDFromValues
}
