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
      texts: [{ name: 'Headings', fontFamily: 'Georgia', fontSize: 32 }]
    })

    // The card cowork draws counts every color and font, and notices a logo by its name.
    expect(brandKitCard(graph, 3)).toMatchObject({
      colorCount: 2,
      fonts: ['Georgia'],
      hasLogo: false
    })
    graph.createNode('FRAME', page.id, { name: 'Logo / Dark' })
    expect(brandKitCard(graph, 3)).toEqual({
      colors: ['#FF0000', '#000000'],
      colorCount: 2,
      fonts: ['Georgia'],
      fontCount: 1,
      componentCount: 3,
      hasLogo: true
    })
  })
})

describe('cowork’s left panel', () => {
  test('keeps its pixels in a narrow editor and at most half of a wide one', () => {
    expect(coworkSidebarBounds(400)).toEqual({ minimum: 45, maximum: 50 })
    expect(coworkSidebarBounds(1800)).toEqual({ minimum: 10, maximum: 50 })
    expect(coworkSidebarBounds(200)).toEqual({ minimum: 50, maximum: 50 })
  })
})
