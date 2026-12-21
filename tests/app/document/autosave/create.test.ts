import { describe, expect, jest, test } from 'bun:test'

import { nextTick, reactive, ref } from 'vue'

import { createDeferred } from '@open-pencil/std/async'

import { createAutosave } from '@/app/document/autosave/create'

function setup(
  saveCurrentDocument: (version: number) => Promise<void>,
  report: { onFailed?: (error: unknown) => void } = {}
) {
  const state = reactive({ autosaveEnabled: true, roomKeepsEdits: false })
  const version = ref(0)
  let savedVersion = 0
  let writable = true
  const autosave = createAutosave({
    state,
    version: () => version.value,
    getSavedVersion: () => savedVersion,
    hasWritableSource: () => writable,
    saveCurrentDocument: async (version) => {
      await saveCurrentDocument(version)
      savedVersion = version
    },
    ...report
  })
  return {
    state,
    version,
    autosave,
    setWritable: (value: boolean) => {
      writable = value
    }
  }
}

describe('document autosave', () => {
  test('skips saved versions and documents without writable sources', async () => {
    const versions: number[] = []
    const { version, autosave, setWritable } = setup(async (saved) => {
      versions.push(saved)
    })

    await autosave.requestSave(0)
    setWritable(false)
    version.value = 1
    await autosave.requestSave(1)
    expect(versions).toEqual([])

    setWritable(true)
    await autosave.requestSave(1)
    version.value = 0
    await autosave.requestSave(0)
    await autosave.requestSave(1)
    expect(versions).toEqual([1])
    autosave.disposeAutosave()
  })

  test('coalesces 100 edits during an in-flight save into the latest version', async () => {
    const firstSave = createDeferred<undefined>()
    const started: number[] = []
    const { version, autosave } = setup(async (saved) => {
      started.push(saved)
      if (started.length === 1) await firstSave.promise
    })

    version.value = 1
    const pending = autosave.requestSave(1)
    await Promise.resolve()
    for (let next = 2; next <= 101; next++) {
      version.value = next
      void autosave.requestSave(next)
    }
    firstSave.resolve(undefined)
    await pending

    expect(started).toEqual([1, 101])
    autosave.disposeAutosave()
  })

  test('retries the current version after a failed save', async () => {
    let attempts = 0
    const { version, autosave } = setup(async () => {
      attempts++
      if (attempts === 1) throw new Error('write failed')
    })
    version.value = 1

    await expect(autosave.requestSave(1)).rejects.toThrow('write failed')
    await autosave.requestSave(1)

    expect(attempts).toBe(2)
    autosave.disposeAutosave()
  })

  test('preserves a newer requested version when the active save fails', async () => {
    const firstSave = createDeferred<undefined>()
    const started: number[] = []
    const { version, autosave } = setup(async (saved) => {
      started.push(saved)
      if (saved === 1) {
        await firstSave.promise
        throw new Error('write failed')
      }
    })

    version.value = 1
    const failed = autosave.requestSave(1)
    await Promise.resolve()
    version.value = 2
    void autosave.requestSave(2)
    firstSave.resolve(undefined)
    await expect(failed).rejects.toThrow('write failed')
    await Promise.resolve()

    expect(started).toEqual([1, 2])
    autosave.disposeAutosave()
  })

  test('saves shortly after editing stops, or within a minute while it goes on', async () => {
    jest.useFakeTimers()
    try {
      const versions: number[] = []
      const { version, autosave } = setup(async (saved) => {
        versions.push(saved)
      })
      version.value = 1
      await nextTick()
      jest.advanceTimersByTime(3_000)
      await Promise.resolve()
      expect(versions).toEqual([1])

      // An edit every two seconds never leaves a three-second pause.
      for (let next = 2; next <= 31; next++) {
        version.value = next
        await nextTick()
        jest.advanceTimersByTime(2_000)
        await Promise.resolve()
      }
      // A minute after the first unsaved edit, the 31st, made two seconds earlier, is saved.
      expect(versions).toEqual([1, 31])
      autosave.disposeAutosave()
    } finally {
      jest.useRealTimers()
    }
  })

  test('saves a checkpoint a minute after the last edit while the room keeps the edits', async () => {
    jest.useFakeTimers()
    try {
      const versions: number[] = []
      const { state, version, autosave } = setup(async (saved) => {
        versions.push(saved)
      })
      state.roomKeepsEdits = true
      version.value = 1
      await nextTick()
      jest.advanceTimersByTime(59_000)
      await Promise.resolve()
      expect(versions).toEqual([])
      jest.advanceTimersByTime(1_000)
      await Promise.resolve()
      expect(versions).toEqual([1])
      autosave.disposeAutosave()
    } finally {
      jest.useRealTimers()
    }
  })

  test('saves at once when the room stops keeping the edits', async () => {
    jest.useFakeTimers()
    try {
      const versions: number[] = []
      const { state, version, autosave } = setup(async (saved) => {
        versions.push(saved)
      })
      state.roomKeepsEdits = true
      version.value = 1
      await nextTick()
      jest.advanceTimersByTime(5_000)
      await Promise.resolve()
      expect(versions).toEqual([])
      state.roomKeepsEdits = false
      await nextTick()
      await Promise.resolve()
      expect(versions).toEqual([1])
      autosave.disposeAutosave()
    } finally {
      jest.useRealTimers()
    }
  })

  test('reports an edit’s failed save once, and not the next edit’s save', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const events: string[] = []
      const wrote = createDeferred<number>()
      let fail = true
      const { version, autosave } = setup(
        async (saved) => {
          if (fail) throw new Error(`write ${saved} failed`)
          wrote.resolve(saved)
        },
        { onFailed: (error) => events.push(error instanceof Error ? error.message : 'unknown') }
      )
      version.value = 1
      await nextTick()
      jest.advanceTimersByTime(3_000)
      await Promise.resolve()
      await Promise.resolve()
      expect(events).toEqual(['write 1 failed'])

      fail = false
      version.value = 2
      await nextTick()
      jest.advanceTimersByTime(3_000)
      expect(await wrote.promise).toBe(2)
      expect(events).toEqual(['write 1 failed'])
      autosave.disposeAutosave()
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })

  test('reports a failed write once when a later edit joined it', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const failed: unknown[] = []
      const reported = createDeferred<undefined>()
      const held = createDeferred<undefined>()
      const wrote = createDeferred<number>()
      const { version, autosave } = setup(
        async (saved) => {
          if (saved === 1) {
            await held.promise
            throw new Error('write 1 failed')
          }
          wrote.resolve(saved)
        },
        {
          onFailed: (error) => {
            failed.push(error)
            reported.resolve(undefined)
          }
        }
      )
      version.value = 1
      await nextTick()
      jest.advanceTimersByTime(3_000)
      // Revision 2 is due while revision 1 is still writing.
      version.value = 2
      await nextTick()
      jest.advanceTimersByTime(3_000)
      held.resolve(undefined)
      // Every caller that joined the write hears its rejection before this resumes.
      await reported.promise
      expect(await wrote.promise).toBe(2)
      expect(failed).toHaveLength(1)
      autosave.disposeAutosave()
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })

  test('reports nothing for a save its caller awaits, or after it is disposed', async () => {
    jest.useFakeTimers()
    const warned = createDeferred<undefined>()
    let warnings = 0
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {
      warnings += 1
      warned.resolve(undefined)
    })
    try {
      const failed: unknown[] = []
      const held = createDeferred<undefined>()
      const { version, autosave } = setup(
        async (saved) => {
          if (saved === 2) await held.promise
          throw new Error('write failed')
        },
        { onFailed: (error) => failed.push(error) }
      )
      version.value = 1
      await expect(autosave.requestSave(1)).rejects.toThrow('write failed')

      // An edit's save that fails once the document closed.
      version.value = 2
      await nextTick()
      jest.advanceTimersByTime(3_000)
      autosave.disposeAutosave()
      held.resolve(undefined)
      // The write's failure is logged even after disposal, so this waits for it to be reported.
      await warned.promise
      expect(failed).toEqual([])
      expect(warnings).toBe(1)
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })

  test('retries a failed background autosave with bounded backoff and stops once saved', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const attempts: number[] = []
      const { version, autosave } = setup(async (saved) => {
        attempts.push(saved)
        if (attempts.length <= 2) throw new Error('transient error')
      })

      version.value = 1
      await nextTick()
      // Initial debounced save at 3 s fails.
      jest.advanceTimersByTime(3_000)
      await Promise.resolve()
      await Promise.resolve()
      expect(attempts).toEqual([1])

      // Retry #1 after 5 s also fails.
      jest.advanceTimersByTime(4_999)
      await Promise.resolve()
      expect(attempts).toEqual([1])
      jest.advanceTimersByTime(1)
      await Promise.resolve()
      await Promise.resolve()
      expect(attempts).toEqual([1, 1])

      // Retry #2 after 15 s succeeds.
      jest.advanceTimersByTime(15_000)
      await Promise.resolve()
      await Promise.resolve()
      expect(attempts).toEqual([1, 1, 1])

      // No further retries after success.
      jest.advanceTimersByTime(60_000)
      await Promise.resolve()
      expect(attempts).toEqual([1, 1, 1])

      autosave.disposeAutosave()
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })

  test('bounds background retries after repeated failures and cancels them on dispose', async () => {
    jest.useFakeTimers()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      let attempts = 0
      const first = setup(async () => {
        attempts += 1
        throw new Error('always failing')
      })
      first.version.value = 1
      await nextTick()
      jest.advanceTimersByTime(3_000)
      await Promise.resolve()
      await Promise.resolve()
      // 3 bounded retries: 5 s, 15 s, 30 s.
      for (const delay of [5_000, 15_000, 30_000, 60_000]) {
        jest.advanceTimersByTime(delay)
        await Promise.resolve()
        await Promise.resolve()
      }
      expect(attempts).toBe(4)
      first.autosave.disposeAutosave()

      // Disposing while a retry timer is armed cancels the retry.
      let disposedAttempts = 0
      const second = setup(async () => {
        disposedAttempts += 1
        throw new Error('fail once')
      })
      second.version.value = 1
      await nextTick()
      jest.advanceTimersByTime(3_000)
      await Promise.resolve()
      await Promise.resolve()
      expect(disposedAttempts).toBe(1)

      second.autosave.disposeAutosave()
      jest.advanceTimersByTime(60_000)
      await Promise.resolve()
      expect(disposedAttempts).toBe(1)
    } finally {
      warn.mockRestore()
      jest.useRealTimers()
    }
  })
})
