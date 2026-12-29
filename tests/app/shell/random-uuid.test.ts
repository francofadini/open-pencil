import { expect, test } from 'bun:test'

import { provideRandomUUID, randomUUIDFromValues } from '@/app/shell/random-uuid'

test('a page without randomUUID gets version 4 UUIDs, each its own', () => {
  const page: Partial<Pick<Crypto, 'randomUUID'>> = {}
  provideRandomUUID(page)
  const ids = Array.from({ length: 200 }, () => page.randomUUID?.())
  for (const id of ids) {
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  }
  expect(new Set(ids).size).toBe(ids.length)
})

test("the browser's own randomUUID stays", () => {
  const own = () => randomUUIDFromValues()
  const page = { randomUUID: own }
  provideRandomUUID(page)
  expect(page.randomUUID).toBe(own)
})
