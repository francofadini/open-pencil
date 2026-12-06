import { messageStores } from '@open-pencil/vue/i18n'

/** A page's name in the screen's language from its number, such as "Página 2". */
export function localizedPageName(number: number): string {
  return messageStores.pages.get().pageName({ number })
}
