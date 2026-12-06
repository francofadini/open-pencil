import { computed, shallowRef, type ComputedRef } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

/** The person's name as cowork gives it with `identity`; empty until it does. */
export const coworkPersonName = shallowRef('')

/** Who writes the comments in cowork: the name cowork gives, else "You" in the screen's language. */
export function useCoworkPersonName(): ComputedRef<string> {
  const cowork = useMessages('panels/cowork')
  return computed(() => coworkPersonName.value || cowork.value.you)
}
