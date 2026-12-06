import { params } from '@nanostores/i18n'

/** Messages for the editor as cowork frames it (`?profile=cowork`): its left panel and toolbar. */
export const coworkPanelMessageDefaults = {
  /** The tab with the project's Brand Kit, a name kept in every language. */
  brandKit: 'Brand Kit',
  /** Asks cowork to open the Brand Kit's own file. */
  openBrandKit: 'Open the Brand Kit',
  /** The Brand Kit tab before the project has one. */
  noBrandKit: 'This project has no Brand Kit yet.',
  /** Under the empty Brand Kit tab: where to get one. */
  noBrandKitHint: 'The assistant can build it for you: ask for it in the chat.',
  colors: 'Colors',
  /** The Brand Kit's text styles. */
  text: 'Fonts',
  /** The Brand Kit's font for titles, when it has no text styles to name it. */
  titles: 'Titles',
  /** The Brand Kit's font for running text, when it has no text styles to name it. */
  bodyText: 'Text',
  /** The Brand Kit's logos: its components named like a logo. */
  logo: 'Logo',
  /** The Brand Kit's components, which a click places on the design. */
  components: 'Pieces',
  /** Places a Brand Kit component on the design, by its name. */
  insertComponent: 'Add to the design',
  hidePanel: 'Hide panel',
  showPanel: 'Show panel',
  /** Opens the menu that downloads the selection, else the page in front, in a format. */
  download: 'Download',
  /** A format in the download menu: PNG, JPG, PDF or SVG. */
  downloadAs: params('Download as {format}'),
  exportFailed: 'The file could not be downloaded. Try again.',
  /** A download from a page with nothing on it yet. */
  nothingToDownload: 'There is nothing to download yet.',
  /** The author of the person's comments until cowork says who they are. */
  you: 'You'
} as const
