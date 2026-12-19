import test from 'node:test'
import assert from 'node:assert/strict'
import { collectSamples, fitCircle } from '../src/pen.js'
import { expandNativeEdit, layoutQuestion, nativeEvents, nativePaper } from '../src/nativeInk.js'
import { anchorNativeChanges, questionPlacement } from '../src/questionInk.js'
import { strokeBounds } from '../src/draftViewport.js'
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

test('a compass transfers the measured length across zoom and sweeps only the chosen arc past ±π', () => {
  let compass
  function gesture(width, ...samples) {
    const stroke = { width, height: width, paperX: -30, paperY: 10, points: [] }
    const drag = { stroke, shape: 'compass', compass, origin: 0 }
    samples.forEach(([clientX, clientY], i) => {
      const type = i === samples.length - 1 ? 'pointerup' : i ? 'pointermove' : 'pointerdown'
      collectSamples({ type, clientX, clientY, timeStamp: i * 40 }, drag, { left: 0, top: 0, width: 400, height: 400 })
    })
    compass = drag.guide
    return stroke.points
  }
  assert.deepEqual(gesture(400, [30, 30], [60, 70]), [])
  assert.deepEqual(gesture(200, [200, 200], [200, 200]), [])
  const arc = gesture(200, [140, 120], [150, 200], [110, 320])
  assert.deepEqual(arc[0].slice(0, 2), [70, 60])
  assert.deepEqual(arc.at(-1).slice(0, 2), [70, 140])
  assert.ok(arc.some(([x]) => x < 50.2))
  assert.ok(arc.every(([x, y]) => x <= 70 && Math.abs(Math.hypot(x - 100, y - 100) - 50) < 0.01))
})

test('a zoomed circle replaces its preview and keeps the entire circle beyond the visible draft', () => {
  const rect = { left: 30, top: 10, width: 400, height: 300 }
  const stroke = { width: 200, height: 150, paperX: -100, paperY: 20, size: 1, points: [] }
  const drag = { stroke, shape: 'circle', origin: 100 }
  collectSamples({ clientX: 50, clientY: 50, timeStamp: 100 }, drag, rect)
  assert.equal(stroke.points.length, 0)
  collectSamples({ clientX: 180, clientY: 200, timeStamp: 120 }, drag, rect)
  collectSamples({ clientX: 110, clientY: 130, timeStamp: 250 }, drag, rect)
  fitCircle(stroke, drag.center, drag.end)
  const { points, paperX, paperY } = stroke
  assert.deepEqual(points[0].slice(0, 2), points.at(-1).slice(0, 2))
  assert.equal(points.at(-1)[3], 150)
  for (const [x, y] of points) {
    assert.ok(x >= 0 && y >= 0 && x <= stroke.width && y <= stroke.height)
    assert.ok(Math.abs(Math.hypot(x + paperX + 90, y + paperY - 40) - 50) < 0.01)
  }
  const bounds = strokeBounds(stroke)
  assert.ok(bounds.left <= -140 && bounds.right >= -40 && bounds.top <= -10 && bounds.bottom >= 90)
})

test('editing a native layer preserves older web work, earlier review versions and sibling pages', () => {
  const stroke = x => ({ tool: 'pen', color: '#273149', points: [[x, 10, 0.5, 0]], size: 2 })
  const web = { layer: 'draft', page: 2, type: 'stroke', at: 1, ...stroke(10), width: 300, height: 400,
    paperX: -150, paperY: -80 }
  const log = [web, { ...web, page: 1 }]
  const open = (flatten = false) => nativePaper(log, historyAt(log, 2).strokes, 'draft', 2, flatten)
  log.push(...nativeEvents(open(), { id: 'original', strokes: [stroke(20), stroke(30)] }, 2))
  // Earlier archives stored only the ID and stroke count.
  log.at(-1).native = { id: 'original', count: 2 }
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

test('an extended draft reopens in PencilKit coordinates after a masked first stroke, append and erase', () => {
  const log = []
  const open = () => nativePaper(log, historyAt(log, 1).strokes, 'draft', 1)
  const paper = open()
  paper.left = -100.5
  paper.request.width = 480
  const wide = {
    tool: 'pen', size: 2, color: '#273149', points: [[-32000.5, 15, 0.5, 0], [1200.5, 15, 0.5, 50]],
    clip: {
      rule: 'evenodd', bounds: [-32000, 14, 1200, 16],
      path: [['M', -32000, 14], ['L', 1200, 14], ['Q', 1201, 15, 1200, 16],
        ['C', 0.1, 16, -30000, 16, -32000, 16], ['Z']],
    },
  }
  log.push(...nativeEvents(paper, { id: 'a', strokes: [wide] }, 1))
  assert.deepEqual(strokeBounds(log[0]), { left: -32100.5, top: 14, right: 1099.5, bottom: 16 })
  const { paperX, clip: { path: [move, line, quad, cubic] } } = log[0]
  assert.deepEqual([paperX + move[1], paperX + line[1], paperX + quad[1], paperX + quad[3]],
    [-32100.5, 1099.5, 1100.5, 1099.5])
  assert.deepEqual([paperX + cubic[3], paperX + cubic[5], cubic[6]], [-30100.5, -32100.5, 16])
  const reopened = open()
  assert.equal(reopened.left, -100.5)
  assert.equal(reopened.request.width, 480)
  assert.deepEqual(reopened.previous[0].points, wide.points)
  assert.deepEqual(reopened.previous[0].clip.bounds, wide.clip.bounds)
  assert.ok(Math.abs(reopened.previous[0].clip.path[3][1] - 0.1) < 1e-9)

  const right = { tool: 'pen', size: 2, color: '#273149', points: [[32500, 20, 0.5, 0]] }
  log.push(...nativeEvents(reopened, { id: 'b', append: true, strokes: [...reopened.previous, right] }, 2))
  assert.equal(log.length, 2)
  assert.deepEqual(strokeBounds(log[1]), { left: 32397.5, top: 18, right: 32401.5, bottom: 22 })
  assert.deepEqual(open().previous[1].points, right.points)
  const restored = structuredClone(wide)
  restored.clip.path[0][1] -= 0.01
  restored.clip.bounds[0] -= 0.01
  const erase = nativeEvents(open(), { id: 'c', strokes: [restored] }, 3)
  assert.deepEqual(erase.map(e => e.type), ['undo'])
  log.push(...erase)
  assert.equal(open().request.id, 'c')
  assert.equal(open().request.width, 480)
  assert.deepEqual(open().previous[0].points, wide.points)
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

test('a late pen-up follows a rewrapped question, remains erasable and preserves earlier replay', () => {
  // Mark under the final option. Wrapping moves the option's bottom from
  // 80 to 120 as the user halves the panel width before pen-up is received.
  const content = {
    style: { width: '' }, clientWidth: 300,
    getBoundingClientRect() { return { top: 0, left: 0, width: parseFloat(this.style.width) || this.clientWidth } },
    querySelector() {
      return { lastElementChild: { getBoundingClientRect: () => ({
        bottom: this.getBoundingClientRect().width === 600 ? 80 : 120,
      }) } }
    },
  }
  const dot = (x, y) => ({ tool: 'pen', size: 2, color: '#273149', points: [[x, y, 0.5, 0]] })
  const web = { layer: 'question', page: 1, type: 'stroke', width: 600, height: 250, at: 1, ...dot(5, 5) }
  const journal = [web]
  const open = () => nativePaper(journal, historyAt(journal, 1).strokes, 'question', 1)
  const paper = open()
  layoutQuestion(paper, 600, 250, questionPlacement(content))
  const top = dot(10, 10)
  const additions = nativeEvents(paper, { id: 'wide', strokes: [top, dot(400, 120)] }, 2)
  anchorNativeChanges([additions[1]], content, 600)
  assert.equal(content.style.width, '')
  journal.push(...additions)
  const before = structuredClone(journal)
  const narrow = open()
  layoutQuestion(narrow, 300, 260, questionPlacement(content))
  assert.deepEqual(narrow.request.placements, [[1, 0, 0], [0.5, 0, 80]])
  assert.deepEqual(narrow.backdrop, [web])
  assert.deepEqual(journal, before)
  // Erasing the lower mark must leave the other native mark editable even
  // though that first stroke is still recorded at the original page width.
  journal.push(...nativeEvents(narrow, { id: 'narrow', strokes: [top] }, 3))
  assert.deepEqual(historyAt(journal, 1, before.length).strokes, before)
  const reopened = open()
  assert.equal(reopened.request.width, 300)
  assert.equal(reopened.request.id, 'narrow')
  assert.deepEqual(reopened.previous.map(stroke => stroke.points), [top.points])
  assert.deepEqual(reopened.backdrop, [web])
})

test('after writing in portrait, landscape projects from the edited archive exactly once', () => {
  const content = {
    style: {}, clientWidth: 400,
    getBoundingClientRect() { return { top: 0, left: 0, width: this.clientWidth } },
    querySelector() {
      return { lastElementChild: { getBoundingClientRect: () => ({ bottom: this.clientWidth === 400 ? 180 : 120 }) } }
    },
  }
  const journal = []
  const open = width => {
    content.clientWidth = width
    const paper = nativePaper(journal, historyAt(journal, 1).strokes, 'question', 1)
    layoutQuestion(paper, width, 400, questionPlacement(content))
    return paper
  }
  const edit = (paper, id, strokes) => {
    const events = nativeEvents(paper, { id, strokes }, journal.length + 1)
    anchorNativeChanges(events, content, paper.request.width)
    journal.push(...events)
  }
  const dot = (x, y, size) => ({ tool: 'pen', color: '#273149', points: [[x, y, 0.5, 0]], size })
  edit(open(800), 'first', [dot(100, 200, 4)])
  // Older versions did not tag question dimensions explicitly.
  journal[0].native = { id: 'first', count: 1 }
  const portrait = open(400)
  assert.deepEqual(portrait.request.placements, [[0.5, 0, 120]])
  edit(portrait, 'second', [dot(50, 220, 2), dot(200, 260, 2)])
  assert.equal(open(400).request.placements, undefined)
  const landscape = open(800)
  assert.deepEqual(landscape.request.placements, [[2, 0, -240], [2, 0, -240]])
  edit(landscape, 'third', [dot(100, 200, 4), dot(400, 280, 4), dot(500, 280, 2)])
  assert.equal(open(800).request.placements, undefined)
  assert.deepEqual(open(400).request.placements, Array(3).fill([0.5, 0, 120]))
  assert.deepEqual(historyAt(journal, 1, 1).strokes[0].points, [[100, 200, 0.5, 0]])
})

test('a native tail replacement, undo and append replay like full snapshots and never drop the locked layer', () => {
  const dot = x => ({ tool: 'pen', size: 2, color: '#273149', points: [[x, 5, 0.5, 0]] })
  const locked = { ...dot(0), type: 'stroke', layer: 'draft', page: 1, at: 1, width: 800, height: 1200 }
  const log = [locked]
  let strokes = []
  const updates = [
    { id: 'a', strokes: [dot(5), dot(10), dot(12)] },
    { id: 'b', keep: 1, strokes: [dot(8), dot(12)] },
    { id: 'c', keep: 2, strokes: [] },
    { id: 'd', append: true, strokes: [dot(28)] },
    { id: 'e', keep: 0, strokes: [] },
  ]
  for (const change of updates) {
    const paper = nativePaper(log, historyAt(log, 1).strokes, 'draft', 1)
    const result = expandNativeEdit(paper.previous, change)
    const events = nativeEvents(paper, result, log.length)
    assert.deepEqual(events, nativeEvents(paper, { id: change.id, strokes: result.strokes }, log.length))
    log.push(...events)
    const after = historyAt(log, 1).strokes
    assert.equal(after[0], locked)
    const retained = change.append ? strokes : strokes.slice(0, change.keep ?? 0)
    strokes = retained.concat(change.strokes)
    assert.deepEqual(nativePaper(log, after, 'draft', 1).previous.map(s => s.points), strokes.map(s => s.points))
  }
  assert.throws(() => expandNativeEdit([], { keep: 1, strokes: [] }))
})

test('a long draft keeps late strokes visible without stretching the original sheet or its backdrop', () => {
  const paper = nativePaper([], [], 'draft', 1)
  const deep = { tool: 'pen', size: 4, color: '#000000', points: [[10,32000,.5,0],[20,32020,.5,8]] }
  const log = nativeEvents(paper, { id: 'late', strokes: [deep] }, 10)
  assert.ok(strokeBounds(log[0]).bottom > 32020)
  const reopened = nativePaper(log, historyAt(log, 1).strokes, 'draft', 1)
  assert.equal(reopened.request.height, paper.request.height)
  assert.deepEqual(reopened.previous[0].points, deep.points)
})
