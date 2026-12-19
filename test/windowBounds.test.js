import assert from 'node:assert/strict'
import test from 'node:test'
import { initialPracticeLayout } from '../src/practiceScene.js'
import { resizeWindow } from '../src/windowBounds.js'

const frame = {
  size: { width: 400, height: 360 },
  position: { x: .25, y: .75 },
  bounds: { width: 1040, height: 680 },
  minimum: { width: 300, height: 200 },
}

function edges({ size, position }) {
  const left = Math.round(position.x * (frame.bounds.width - size.width))
  const top = Math.round(position.y * (frame.bounds.height - size.height))
  return [left, top, left + size.width, top + size.height]
}

test('dragging a window edge keeps the opposite edge fixed even at the desktop and minimum size limits', () => {
  assert.deepEqual(edges(frame), [160, 240, 560, 600])
  const drag = (edge, dx, dy) => edges(resizeWindow({ ...frame, edge }, dx, dy))
  assert.deepEqual(drag('se', 650, -230), [160, 240, 1040, 440])
  assert.deepEqual(drag('w', -300, 20), [0, 240, 560, 600])
  assert.deepEqual(drag('n', 10, 45), [160, 285, 560, 600])
  assert.deepEqual(drag('e', -300, -100), [160, 240, 460, 600])
  assert.deepEqual(drag('s', -50, -50), [160, 240, 560, 550])
})

test('a window filling the desktop can shrink again without losing the anchored corner', () => {
  const full = resizeWindow({ ...frame, position: { x: 0, y: 0 }, edge: 'se' }, 900, 900)
  assert.deepEqual(edges(full), [0, 0, 1040, 680])
  const smaller = resizeWindow({ ...frame, ...full, edge: 'w' }, 100, 0)
  assert.deepEqual(edges(smaller), [100, 0, 1040, 680])
})

test('adjusting height in portrait keeps a temporarily clipped landscape width', () => {
  const rotated = {
    ...frame, edge: 's',
    preferred: { width: 920, height: 360 },
    bounds: { width: 400, height: 850 },
  }
  const resized = resizeWindow(rotated, 25, 70)
  assert.deepEqual(resized.size, { width: 920, height: 430 })
})

test('stored tutor sizes stay independent across both fullscreen layouts and bad dimensions are ignored', () => {
  const wide = { width: 560, height: 360 }
  const tall = { width: 370, height: 640 }
  const saved = {
    floating: { sizes: { chat: wide, question: { width: -50, height: 400 }, draft: tall } },
    questionFloating: { sizes: { chat: tall, draft: { width: '300', height: 280 } } },
  }
  const layout = initialPracticeLayout({}, saved)
  assert.deepEqual(layout.floating.sizes, { chat: wide })
  assert.deepEqual(layout.questionFloating.sizes, { chat: tall })
})
