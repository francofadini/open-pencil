import { useTimeoutFn, watchDebounced } from '@vueuse/core'
import { ref, watch } from 'vue'

/** How long after the last edit a document saves. */
const EDIT_SAVE_DELAY_MS = 3_000
/**
 * How often a document whose room keeps its edits saves a checkpoint, and the longest any edit
 * waits for a save while editing goes on.
 */
const CHECKPOINT_INTERVAL_MS = 60_000
/** Backoff delays for retrying a background autosave after a transient failure. */
const RETRY_DELAYS_MS = [5_000, 15_000, 30_000] as const

type AutosaveOptions = {
  state: { autosaveEnabled: boolean; roomKeepsEdits: boolean }
  /** The document's content revision; rendering and layout do not advance it. */
  version: () => number
  getSavedVersion: () => number
  hasWritableSource: () => boolean
  /** Whether the document has something to save at a version not saved yet; it does unless given. */
  needsSave?: () => boolean
  saveCurrentDocument: (version: number) => Promise<void>
  /** An automatic save failed; nobody is waiting on it to say so. */
  onFailed?: (error: unknown) => void
}

export function createAutosave({
  state,
  version: currentVersion,
  getSavedVersion,
  hasWritableSource,
  needsSave = () => true,
  saveCurrentDocument,
  onFailed
}: AutosaveOptions) {
  let requestedVersion: number | null = null
  let saving: Promise<void> | null = null
  let disposed = false
  let retryAttempt = 0
  const retryDelay = ref<number>(RETRY_DELAYS_MS[0])
  // The writes whose failure is already reported: edits that join a running write share it.
  const reported = new WeakSet<Promise<void>>()

  function canSave(version: number) {
    return (
      version > getSavedVersion() && state.autosaveEnabled && hasWritableSource() && needsSave()
    )
  }

  const retryTimer = useTimeoutFn(
    () => {
      if (disposed) return
      const latest = currentVersion()
      if (canSave(latest)) saveInBackground(latest)
    },
    retryDelay,
    { immediate: false }
  )

  function clearRetry() {
    retryTimer.stop()
  }

  function resetRetry() {
    clearRetry()
    retryAttempt = 0
  }

  function scheduleRetry() {
    if (disposed || retryTimer.isPending.value || saving !== null || requestedVersion !== null) {
      return
    }
    const version = currentVersion()
    if (!canSave(version)) return
    const delay = RETRY_DELAYS_MS[retryAttempt]
    if (delay === undefined) return
    retryAttempt += 1
    retryDelay.value = delay
    retryTimer.start()
  }

  /** Tries what is not saved yet again after a while, with every retry left, unless a save is due. */
  function retryAnew() {
    resetRetry()
    scheduleRetry()
  }

  async function runSaves() {
    while (requestedVersion !== null) {
      if (disposed) return
      const version = requestedVersion
      requestedVersion = null
      if (!canSave(version)) continue
      clearRetry()
      await saveCurrentDocument(version)
      retryAttempt = 0
    }
  }

  function reportFailure(error: unknown) {
    console.warn('Autosave failed:', error)
    if (disposed) return
    onFailed?.(error)
    scheduleRetry()
  }

  /** Saves `version` with nobody waiting on it, so a failure is reported once per write. */
  function saveInBackground(version: number) {
    const write = requestSave(version)
    if (reported.has(write)) return
    reported.add(write)
    void write.catch(reportFailure)
  }

  function requestSave(version: number): Promise<void> {
    if (disposed || !canSave(version)) return Promise.resolve()
    clearRetry()
    requestedVersion = Math.max(requestedVersion ?? version, version)
    if (!saving) {
      saving = runSaves().finally(() => {
        saving = null
        if (!disposed && requestedVersion !== null) {
          saveInBackground(requestedVersion)
        }
      })
    }
    return saving
  }

  // A save that ends after an undo leaves the document unsaved with no new version to hear.
  const stop = watchDebounced(
    [currentVersion, needsSave],
    () => {
      saveInBackground(currentVersion())
    },
    {
      debounce: () => (state.roomKeepsEdits ? CHECKPOINT_INTERVAL_MS : EDIT_SAVE_DELAY_MS),
      maxWait: CHECKPOINT_INTERVAL_MS
    }
  )
  // A fresh edit resets any backoff left over from an earlier failed write.
  const stopReset = watch(currentVersion, () => {
    resetRetry()
  })
  // Edits waiting for a checkpoint are the tab's alone once the room stops keeping them.
  const stopKept = watch(
    () => state.roomKeepsEdits,
    (kept) => {
      if (!kept) saveInBackground(currentVersion())
    }
  )

  return {
    requestSave,
    retryAnew,
    disposeAutosave() {
      disposed = true
      requestedVersion = null
      clearRetry()
      stop()
      stopReset()
      stopKept()
    }
  }
}
