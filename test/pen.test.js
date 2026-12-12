import test from 'node:test'
import assert from 'node:assert/strict'
import { collectSamples } from '../src/pen.js'

test('zoomed pen input saves every real sample and replaces a predicted tip on a sharp turn', () => {
  const rect = { left: 30, top: 10, width: 400, height: 300 }
  const stroke = { width: 200, height: 150, points: [] }
  const pen = { stroke, origin: 100, kind: 'pen', live: {} }
  const point = (clientX, clientY, timeStamp, pressure) => ({ clientX, clientY, timeStamp, pressure })
  collectSamples({ type: 'pointerdown', ...point(50, 20, 100, 0.2) }, pen, rect)
  collectSamples({
    type: 'pointermove',
    ...point(80, 20, 108, 0.7),
    getCoalescedEvents: () => [point(72, 20, 104, 0.6), point(80, 20, 108, 0.7)],
    getPredictedEvents: () => [point(90, 20, 116, 0.7), point(180, 20, 123, 0.7)],
  }, pen, rect)
  assert.deepEqual(pen.live.tip, [30, 5])
  collectSamples({ type: 'pointermove', ...point(80, 32, 116, 0.35) }, pen, rect)
  assert.equal(pen.live.tip, undefined)
  collectSamples({ type: 'pointerup', ...point(80, 40, 120, 0) }, pen, rect)
  assert.deepEqual(stroke.points, [
    [10, 5, 0.2, 0], [21, 5, 0.6, 4], [25, 5, 0.7, 8], [25, 11, 0.35, 16], [25, 15, 0.35, 20],
  ])
})
