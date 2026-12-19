import test from 'node:test'
import assert from 'node:assert/strict'
import { zoomTarget } from '../src/questionZoom.js'
import { anchorStroke, questionPlacement } from '../src/questionInk.js'

test('a moving pinch keeps the point on the paper under both fingers, including at the zoom limit', () => {
  const panel = { scrollLeft: 275, scrollTop: 320 }
  const frame = { left: 54, top: 110 }
  // The current paper scale is 2. The previous midpoint is over (210, 285).
  const origin = { left: frame.left - panel.scrollLeft, top: frame.top - panel.scrollTop }
  const dx = -33, dy = 47
  const x = origin.left + 210 * 2 + dx, y = origin.top + 285 * 2 + dy
  for (const [factor, expected] of [[1.5, 3], [10, 4], [1, 2], [0.25, 1]]) {
    const next = zoomTarget(panel, origin, 2, { x, y, dx, dy, factor })
    assert.equal(next.zoom, expected)
    assert.equal(frame.left - next.left + 210 * next.zoom, x)
    assert.equal(frame.top - next.top + 285 * next.zoom, y)
  }
})

test('a mark below the choices follows only the reading layout when pinched, panned and exported', () => {
  const plane = { dataset: { zoom: '3' } }
  let top = -310, bottom = 160
  const page = {
    closest: () => plane,
    getBoundingClientRect: () => ({ left: -75, top, width: 480 * plane.dataset.zoom }),
    querySelector: () => ({ lastElementChild: {
      getBoundingClientRect: () => ({ bottom: top + bottom * plane.dataset.zoom }),
    } }),
  }
  const mark = { width: 480, height: 520, points: [[165, 185]], size: 2 }
  anchorStroke(mark, page)
  top = 100
  plane.dataset.zoom = '1'
  assert.deepEqual(questionPlacement(page)(mark), { x: 0, y: 0, scale: 1, bottom: 187 })
  bottom = 260
  plane.dataset.zoom = '1.5'
  assert.deepEqual(questionPlacement(page)(mark), { x: 0, y: 100, scale: 1, bottom: 287 })
})

test('slow pinching keeps the same focal point even when the browser truncates every scroll', () => {
  const panel = { scrollLeft: 0, scrollTop: 0 }
  let previous, zoom = 1
  for (let i = 1; i <= 60; i++) {
    const origin = { left: 18 - panel.scrollLeft, top: 70 - panel.scrollTop }
    const next = zoomTarget(panel, origin, zoom, { x: 597, y: 413, factor: (1 + i / 60) / zoom }, previous)
    zoom = next.zoom
    panel.scrollLeft = Math.floor(next.left)
    panel.scrollTop = Math.floor(next.top)
    previous = { ...next, ...panel }
  }
  assert.ok(Math.abs(panel.scrollLeft - 579) <= 1)
  assert.ok(Math.abs(panel.scrollTop - 343) <= 1)
})
