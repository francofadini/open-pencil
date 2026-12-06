import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { brandKitCard, brandKitSummary } from '@/app/cowork/brand-kit'
import { coworkSidebarBounds } from '@/app/cowork/profile'

describe('the Brand Kit tab', () => {
  test('lists color styles, then color variables, and text styles, by name', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const style = graph.createNode('RECTANGLE', page.id, {
      name: 'Brand/Clay',
      sharedStyleType: 'FILL',
      internalOnly: true,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL'
        }
      ]
    })
    style.source.id = 'style:clay'
    const heading = graph.createNode('TEXT', page.id, {
      name: 'Headings',
      sharedStyleType: 'TEXT',
      internalOnly: true,
      fontFamily: 'Georgia',
      fontSize: 32
    })
    heading.source.id = 'style:headings'
    const collection = graph.createCollection('Brand')
    graph.createVariable('color/ink', 'COLOR', collection.id, { r: 0, g: 0, b: 0, a: 1 })
    graph.createVariable('spacing', 'FLOAT', collection.id, 8)

    expect(brandKitSummary(graph)).toEqual({
      colors: [
        { name: 'Brand/Clay', hex: '#FF0000' },
        { name: 'color/ink', hex: '#000000' }
      ],
      texts: [{ name: 'Headings', fontFamily: 'Georgia', fontSize: 32 }],
      fonts: ['Georgia']
    })

    // The card cowork draws counts every color and font, and notices a logo by its name.
    expect(brandKitCard(graph, 3)).toMatchObject({
      colorCount: 2,
      fonts: ['Georgia'],
      hasLogo: false
    })
    graph.createNode('FRAME', page.id, { name: 'Logo / Dark' })
    // Fonts of text layers count too, as a kit drawn without text styles has them.
    graph.createNode('TEXT', page.id, {
      name: 'Body',
      fontFamily: 'DM Sans',
      fontSize: 16,
      styleRuns: [{ start: 0, length: 2, style: { fontFamily: 'Fraunces', fontSize: 48 } }]
    })
    expect(brandKitCard(graph, 3)).toEqual({
      colors: ['#FF0000', '#000000'],
      colorCount: 2,
      fonts: ['Georgia', 'Fraunces', 'DM Sans'],
      fontCount: 3,
      componentCount: 3,
      hasLogo: true
    })
  })
})

describe('cowork’s left panel', () => {
  test('starts at 200 px, keeps 180 px, and takes at most 35% of the editor', () => {
    expect(coworkSidebarBounds(1000)).toEqual({ minimum: 18, maximum: 35, preferred: 20 })
    // A 540 px panel: about a third for the panel, the rest for the canvas and its toolbar.
    const panel = coworkSidebarBounds(540)
    expect(panel.minimum).toBeCloseTo(33.33)
    expect([panel.maximum, panel.preferred]).toEqual([35, 35])
    expect(coworkSidebarBounds(400)).toEqual({ minimum: 35, maximum: 35, preferred: 35 })
  })
})
