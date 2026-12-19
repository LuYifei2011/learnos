import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutBoard, expandBridges, paintGaps } from '../src/teacherLayout.js'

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

test('a crowded equation opens only the blank line above it and keeps subsequent marks aligned', () => {
  const earlier = [0, 10, 300, 40],
    equation = [0, 58, 300, 80],
    last = [0, 155, 300, 180]
  const ink = {
    top: 10,
    bottom: 180,
    ranges: [
      [10, 40],
      [58, 80],
      [155, 180],
    ],
    occupied: ([l, t, r, d]) => [earlier, equation, last].some(([x, y, u, v]) => l < u && r > x && t < v && d > y),
  }
  const a = [20, 58, 36, 80],
    b = [220, 58, 240, 80]
  const entries = [
    { type: 'circle', anchor: [20, 155, 36, 180] },
    { type: 'connect', anchor: a, to: b, side: 'above' },
    { type: 'connect', anchor: a, to: b, side: 'below' },
    { type: 'strike', anchor: a },
  ]
  const {
    items: [mark, upper, lower, strike],
    gaps,
  } = layoutBoard(entries, [[], [92, 22], [92, 22]], 1, 320, ink)
  assert.equal(gaps.length, 1)
  const [{ at, height }] = gaps
  assert.ok(at > 40 && at < 58 && height > 0)
  assert.ok(upper.text[1] > 40 && upper.lines[0].points.every(([, y]) => y < 58 + height))
  assert.ok(lower.lines[0].points.every(([, y]) => y > 80 + height) && lower.text[3] < 155 + height)
  assert.deepEqual(strike.lines[0].points, [
    [20, 69 + height],
    [36, 69 + height],
  ])
  assert.equal((mark.circle[1] + mark.circle[3]) / 2, 167.5 + height)
  assert.deepEqual(a, [20, 58, 36, 80])

  // The same whitespace inside an annotated figure belongs to the figure.
  const figure = {
    type: 'path',
    anchor: [0, 10, 300, 80],
    points: [
      [0, 0],
      [0, 1],
    ],
  }
  const protectedSheet = layoutBoard([...entries, figure], [[], [92, 22], [92, 22]], 1, 320, ink)
  assert.equal(protectedSheet.gaps.length, 0)
  assert.equal(protectedSheet.items[1].lines.length, 0)
  assert.ok(protectedSheet.items[1].text[1] > 180)
})

test('a continuous drawing cannot be cut to fit an arrow, so the full explanation follows the drawing', () => {
  const ink = {
    top: 10,
    bottom: 120,
    ranges: [[10, 120]],
    occupied: ([, t, , d]) => d > 10 && t < 120,
  }
  const entries = [
    { type: 'connect', anchor: [30, 50, 60, 70], to: [140, 50, 180, 70], side: 'above' },
    { type: 'write' },
  ]
  const {
    items: [bridge, next],
    gaps,
  } = layoutBoard(
    entries,
    [
      [40, 18, 210, 58],
      [150, 24],
    ],
    1,
    300,
    ink
  )
  assert.equal(gaps.length, 0)
  assert.equal(bridge.lines.length, 0)
  assert.ok(bridge.text[1] > 120 && next.text[1] > bridge.text[1] + 58)
})

const reaction = {
  changes: [{ values: [0, -1] }, { values: [-1, 0] }],
  electrons: 2,
  links: [
    { anchor: [22, 61, 43, 84], to: [234, 61, 248, 84] },
    { anchor: [151, 61, 167, 84], to: [285, 61, 307, 84] },
  ],
}
function paper(boxes) {
  return {
    top: 28,
    bottom: 132,
    boxes,
    ranges: boxes.map(([, y, , bottom]) => [y, bottom]),
    occupied: ([l, t, r, d]) => boxes.some(([x, y, u, v]) => l < u && r > x && t < v && d > y),
  }
}

test('a side calculation stays still when space for both bridges is inserted locally', () => {
  const ink = paper([
    [22, 28, 307, 50],
    [22, 61, 307, 84],
    [22, 92, 307, 125],
    [335, 27, 375, 132],
  ])
  const entries = expandBridges([
    { type: 'strike', anchor: [335, 27, 375, 132] },
    { type: 'circle', anchor: [22, 92, 41, 125] },
    { type: 'redox', reaction },
  ])
  const {
    gaps,
    items: [aside, mark, gain, loss],
  } = layoutBoard(entries, [[], [], [105, 22, 210, 132], [104, 22]], 1, 450, ink)
  assert.equal(gain.lines.length, 1)
  assert.equal(loss.lines.length, 1)
  assert.equal(aside.lines[0].points[0][1], 79.5)
  // Track sample pixels in the composited canvas, including a non-unit device scale.
  const source = { width: 900, height: 600 }
  const samples = [
    [700, 160],
    [48, 140],
    [60, 217],
  ]
  const painted = []
  paintGaps(
    {
      drawImage(_, x, y, w, h, dx, dy) {
        for (const [i, [u, v]] of samples.entries()) {
          if (u >= x && u < x + w && v >= y && v < y + h) painted[i] = [dx + u - x, dy + v - y]
        }
      },
    },
    source,
    2,
    gaps
  )
  assert.deepEqual(painted[0], samples[0])
  assert.ok(gain.text[1] > 50 && gain.lines[0].points[0][1] < painted[1][1] / 2)
  assert.ok(loss.lines[0].points[0][1] > painted[1][1] / 2 && loss.text[3] < painted[2][1] / 2)
  assert.equal(mark.circle[1] + mark.circle[3], painted[2][1])
})

test('if only one bridge fits, reserve one complete redrawn equation with no orphan arrow', () => {
  const ink = paper([[22, 61, 307, 132]])
  const entries = expandBridges([{ type: 'redox', reaction }, { type: 'write' }])
  const {
    items: [gain, loss, conclusion],
  } = layoutBoard(
    entries,
    [
      [92, 22, 240, 136],
      [95, 22],
      [160, 22],
    ],
    1,
    450,
    ink
  )
  assert.equal(gain.lines.length + loss.lines.length, 0)
  assert.ok(gain.text[1] > 132)
  assert.equal(gain.text[3] - gain.text[1], 136)
  assert.equal(loss.text, undefined)
  assert.ok(conclusion.text[1] > gain.text[3])
})
