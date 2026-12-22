import { describe, expect, test } from 'bun:test'

import { Window } from 'happy-dom'

import { asDouble } from '@open-pencil/test-support/doubles'

import { BOOT_NOTICE_ID, renderSupportNotice } from '@/app/shell/support/render'

function createNoticeDocument(): Document {
  const window = new Window()
  window.document.body.innerHTML = '<div id="app"></div>'
  return asDouble<Document>(window.document)
}

describe('renderSupportNotice', () => {
  test('omits the nav element when the notice has no links', () => {
    const doc = createNoticeDocument()
    renderSupportNotice(
      {
        heading: "cowork couldn't start",
        paragraphs: ['Something failed while the app was loading.'],
        details: ['Error: boom'],
        links: []
      },
      doc
    )

    const notice = doc.getElementById(BOOT_NOTICE_ID)
    expect(notice).not.toBeNull()
    expect(notice?.querySelector('nav')).toBeNull()
    expect(notice?.querySelector('h1')?.textContent).toBe("cowork couldn't start")
  })

  test('renders links inside nav when present', () => {
    const doc = createNoticeDocument()
    renderSupportNotice(
      {
        heading: 'Update WebView2 to run cowork',
        paragraphs: ['Install the latest runtime.'],
        details: [],
        links: [{ label: 'Download WebView2', url: 'https://developer.microsoft.com/webview2/' }]
      },
      doc
    )

    const links = doc.querySelectorAll(`#${BOOT_NOTICE_ID} nav a`)
    expect(links).toHaveLength(1)
    expect(links[0]?.textContent).toBe('Download WebView2')
  })
})
