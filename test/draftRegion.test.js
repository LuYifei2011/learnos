import test from 'node:test'
import assert from 'node:assert/strict'
import { captureBounds, selectRegion } from '../src/draftViewport.js'

test('a reverse crop after zoom stays in the paper coordinates of the numbered draft, including erased ends', () => {
  const stroke = {
    layer: 'draft', page: 2, type: 'stroke', tool: 'pen', size: 3,
    width: 500, height: 600, paperX: -400, paperY: 500, points: [[10, 20], [300, 160]],
    clip: { bounds: [55, 45, 222, 140] },
  }
  const paper = captureBounds([stroke], 2)
  const view = { left: -380, top: 512, scale: 2 }
  const viewport = { width: 320, height: 180 }
  // The first contact is beyond the visible bottom and the final point
  // extends above the first visible line. Limit both edges independently.
  assert.deepEqual(selectRegion({ x: 300, y: 200 }, { x: 80, y: 10 }, view, paper, viewport), {
    left: -340, top: 537, width: 110, height: 65,
  })
  assert.equal(selectRegion({ x: 0, y: 10 }, { x: 30, y: 160 }, view, paper, viewport), null)
})
