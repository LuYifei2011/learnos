import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutBoard } from '../src/teacherLayout.js'

test('on a narrow sheet the lower bridge fits between the equation and the next handwritten line', () => {
  const a = [25, 70, 50, 100]
  const b = [250, 70, 280, 100]
  const nextLine = [244, 111, 303, 129]
  const ink = {
    top: 70,
    bottom: 129,
    occupied: ([l, t, r, d]) => [a, b, nextLine].some(([x, y, u, v]) => l < u && r > x && t < v && d > y),
  }
  const entries = [
    { type: 'label', anchor: a, side: 'above' },
    { type: 'connect', anchor: a, to: b, side: 'above' },
    { type: 'connect', anchor: a, to: b, side: 'below' },
    { type: 'write' },
  ]
  const { items } = layoutBoard(
    entries,
    [
      [22, 22],
      [94, 21],
      [60, 21],
      [280, 45],
    ],
    1,
    320,
    ink
  )
  const [label, upper, lower, explanation] = items
  assert.ok(upper.lines[0].points[0][1] < label.text[1])
  assert.ok(lower.lines[0].points.every(([, y]) => y > 100 && y < 111))
  assert.ok(explanation.text[1] > 129 && explanation.text[1] > lower.text[3])
})
