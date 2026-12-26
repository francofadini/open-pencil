import type { RenderVersions } from '@open-pencil/core'
import { errorMessage } from '@open-pencil/std/errors'

import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { AppSwitchPageOptions } from '@/app/editor/session/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

/** `promise`, or undefined as soon as `signal` aborts. */
export function awaitOrSkip<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
  if (!signal) return promise
  if (signal.aborted) return Promise.resolve(undefined)
  return new Promise<T | undefined>((resolve, reject) => {
    const onAbort = () => resolve(undefined)
    signal.addEventListener('abort', onAbort, { once: true })
    void promise
      .then((value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
        return undefined
      })
      .catch((error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        if (signal.aborted) resolve(undefined)
        else reject(error)
      })
  })
}

/**
 * Waits for a committed page switch to place its view and draw its first frame, unless presentation
 * waiting is skipped or the skip signal aborts (for example when an embedded frame is hidden).
 * Returns false if rendering failed and was reported on `preparation`.
 */
export async function awaitCommittedPagePresentation(
  preparationController: EditorPreparationController,
  preparation: EditorPreparationHandle,
  versions: RenderVersions,
  pageName: string | null,
  options: Pick<
    AppSwitchPageOptions,
    'beforePresentation' | 'skipPresentationWait' | 'skipPresentationSignal'
  >
): Promise<boolean> {
  const skipSignal = options.skipPresentationSignal
  if (options.skipPresentationWait === true || skipSignal?.aborted === true) return true
  preparation.update({ phase: 'preparing-render', detail: pageName })
  const before = options.beforePresentation?.()
  if (before) await awaitOrSkip(before, skipSignal)
  preparation.signal.throwIfAborted()
  if (skipSignal?.aborted) return true
  try {
    await awaitOrSkip(
      preparationController.waitForPresentation(preparation.id, versions),
      skipSignal
    )
  } catch (error) {
    preparation.signal.throwIfAborted()
    // The page is in by now: a canvas that cannot show it fails the render, not the
    // switch, so an open that waits on it keeps its document.
    preparation.fail({ code: 'render-failed', message: errorMessage(error), retryable: true })
    toast.error(notificationMessages.get().operationFailed({ error: errorMessage(error) }))
    return false
  }
  preparation.signal.throwIfAborted()
  return true
}
