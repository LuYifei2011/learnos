import test from 'node:test'
import assert from 'node:assert/strict'
import { draftMaps, projectAnnotations } from '../server/draftAnnotations.js'
import { grade } from '../server/tutor.js'
import { inkRegions, regionTarget } from '../src/inkRegions.js'

test('a superscript +1 stays separate from the tall stem immediately below it', () => {
  const width = 470
  const height = 150
  const data = new Uint8ClampedArray(width * height * 4)
  const pixel = (x, y) => {
    data[(y * width + x) * 4 + 3] = 255
  }
  for (let x = 400; x < 416; x++) pixel(x, 95)
  for (let y = 88; y < 103; y++) {
    pixel(407, y)
    pixel(422, y)
  }
  for (let y = 104; y < 136; y++) pixel(422, y)
  const targets = inkRegions({ data, width, height }).map((b) => regionTarget(b, 0.5))
  assert.ok(
    targets.some(([left, top, right, bottom]) => left === 800 && top === 176 && right === 846 && bottom === 206)
  )
})

test('grade anchors a correction to current visible ink, never model coordinates', async () => {
  // The + and 1 are in adjacent regions above a line of calculations.
  const frame = {
    layer: 'draft',
    page: 1,
    at: 8,
    final: true,
    url: 'data:image/jpeg;base64,AQ==',
    draftMap: {
      regions: [
        [800, 176, 830, 205, 814, 176],
        [844, 178, 851, 204, 850, 178],
        [440, 210, 470, 255, 455, 210],
      ],
    },
  }
  const stroke = { type: 'stroke', layer: 'draft', page: 1, at: 8 }
  const item = {
    question: { mode: 'ink' },
    state: { answer: '' },
    chat: [],
    events: [stroke, { ...stroke, page: 2, at: 9 }],
  }
  const mark = { page: 1, type: 'circle', region: ['R1', 'R2'], text: '这里应变号' }
  const annotations = [
    mark,
    { ...mark, page: 2 },
    { ...mark, page: 3 },
    { ...mark, region: 'R4' },
    { ...mark, region: ['R1', 'R3'] },
    { ...mark, region: null, x1: 400, y1: 100, x2: 600, y2: 200 },
    { ...mark, type: 'script' },
  ]
  const ai = {
    ask: () =>
      JSON.stringify({
        correct: false,
        mastery: 'review',
        reasoningValid: false,
        feedback: '检查符号',
        annotations,
      }),
  }
  const captures = [frame, { ...frame, page: 2 }, { ...frame, page: 2, final: false, at: 9 }]
  const result = await grade({ ai, item, captures, config: {} })
  assert.equal(result.annotations.length, 1)
  const circle = result.annotations[0]
  assert.equal(circle.text, mark.text)
  assert.ok(circle.x1 < 800 && circle.x2 > 851)
  assert.ok(circle.y1 < 176 && circle.y2 > 205 && circle.y2 < 220)
})

test('a correction on distant paper stays anchored after the snapshot is cropped and scaled', () => {
  const cropped = { left: -23000, top: 12000 }
  const box = { x1: 50, y1: 20, x2: 90, y2: 32, tips: [[72, 20]] }
  const region = regionTarget(box, 2, undefined, cropped)
  const frame = { page: 1, at: 7, layer: 'draft', final: true, draftMap: { regions: [region] } }
  const maps = draftMaps([frame], new Map([['draft/1', 7]]))
  const [mark] = projectAnnotations([{ page: 1, type: 'circle', region: 'R1', text: '检查符号' }], maps)
  assert.deepEqual([mark.x1, mark.x2], [-22980, -22950])
  assert.ok(mark.y1 < 12010 && mark.y2 > 12016)
})
