import test from 'node:test'
import assert from 'node:assert/strict'
import { collectSamples } from '../src/pen.js'
import { nativeEvents, nativePaper } from '../src/nativeInk.js'
import { historyAt } from '../shared/ink.js'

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

test('editing a native layer preserves older web work, earlier review versions and sibling pages', () => {
  const stroke = x => ({ tool: 'pen', color: '#273149', points: [[x, 10, 0.5, 0]], size: 2 })
  const web = { layer: 'draft', page: 2, type: 'stroke', at: 1, ...stroke(10), width: 300, height: 400,
    paperX: -150, paperY: -80 }
  const log = [web, { ...web, page: 1 }]
  const open = (flatten = false) => nativePaper(log, historyAt(log, 2).strokes, 'draft', 2, flatten)
  log.push(...nativeEvents(open(), { id: 'original', strokes: [stroke(20), stroke(30)] }, 2))
  const saved = log.length
  const changed = nativeEvents(open(), { id: 'edited', strokes: [stroke(30)] }, 3)
  log.push(...changed)
  assert.deepEqual(historyAt(log, 2, saved).strokes.map(s => s.points[0][0]), [10, 20, 30])
  assert.deepEqual(historyAt(log, 2).strokes.map(s => s.points[0][0]), [10, 30])
  assert.equal(historyAt(log, 1).strokes.length, 1)
  assert.equal(open().left, -150)
  assert.deepEqual(open().backdrop, [web])
  assert.equal(open().request.id, 'edited')
  assert.equal(open(true).backdrop.length, 2)
  log.push(...nativeEvents(open(), { id: 'erased', strokes: [] }, 4))
  assert.deepEqual(historyAt(log, 2).strokes, [web])
  log.push({ layer: 'draft', page: 2, type: 'redo', at: 5 })
  assert.equal(open().request.id, undefined)
  assert.equal(open().backdrop.length, 2)
})

test('a partial erase changes replay even when the centerline has not moved', () => {
  const path = { tool: 'pen', size: 2, color: '#273149', points: [[10, 15, 0.5, 0], [100, 15, 0.5, 50]] }
  const end = { ...path, points: [[150, 35, 0.6, 0]] }
  const open = log => nativePaper(log, historyAt(log, 1).strokes, 'draft', 1)
  const log = nativeEvents(open([]), { id: 'initial', strokes: [path, end] }, 1)
  const clip = {
    rule: 'nonzero', bounds: [10, 14, 35, 16],
    path: [['M', 10, 14], ['L', 35, 14], ['L', 35, 16], ['L', 10, 16], ['Z']],
  }
  const erased = nativeEvents(open(log), { id: 'erased', strokes: [{ ...path, clip }, end] }, 2)
  assert.equal(historyAt(log, 1).strokes[0].clip, undefined)
  const result = open([...log, ...erased])
  assert.equal(result.request.id, 'erased')
  assert.equal(result.previous.length, 2)
  assert.deepEqual(result.previous[0].clip, clip)
  assert.deepEqual(result.previous[1].points, end.points)
})
