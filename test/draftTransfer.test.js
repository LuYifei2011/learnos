import test from 'node:test'
import assert from 'node:assert/strict'
import { draftBook, historyAt } from '../shared/ink.js'
import { lassoIndices, pasteInk } from '../src/draftTransfer.js'
import { nativePaper } from '../src/nativeInk.js'
import { strokeBounds } from '../src/draftViewport.js'

const mark = {
  type: 'stroke', tool: 'pen', size: 2, color: '#123456', layer: 'draft', page: 1, at: 1,
  paperX: -400, paperY: 25, width: 500, height: 600, points: [[5,5,.5,0],[20,10,.5,4]],
}

test('freehand selection uses paper coordinates and keeps web erasures local to the copy', async () => {
  const log = [mark, { ...mark, paperX: 0 }, { ...mark, tool: 'eraser' }, { ...mark, page: 2 }]
  const indices = lassoIndices(historyAt(log, 1).strokes, [
    { x: -400, y: 25 }, { x: -350, y: 25 }, { x: -385, y: 50 }, { x: -400, y: 46 },
  ])
  assert.deepEqual(indices, [0])
  const { changes } = await pasteInk({ log, book: draftBook(log), page: 1, indices, target: 2 })
  const [old, copy, eraser] = historyAt(log.concat(changes), 2).strokes
  assert.ok(strokeBounds(copy).top > strokeBounds(old).bottom)
  assert.ok(eraser.clip.bounds[1] + eraser.paperY > strokeBounds(old).bottom)
  assert.equal(copy.color, mark.color)
  assert.equal(mark.paperX, -400)
})

test('a native append indexes only the editable suffix and retains the original target layer', async () => {
  const tag = id => ({ id, count: 1, left: -400, width: 500 })
  const log = [mark, { ...mark, native: tag('source') }, { ...mark, page: 2, native: tag('target') }]
  const drawings = Object.fromEntries(['source', 'target'].map((id,i) =>
    ['draft/' + (i + 1), { id, data: id, left: -400, top: 25 }]))
  const bridge = { postMessage(msg) {
    assert.deepEqual(msg.indices, [0])
    assert.equal(msg.prior, 1)
    assert.equal(msg.target, 'target')
    return { data: 'combined', strokes: [{ ...mark, points: [[10,60,.5,0]] }] }
  }}
  const { changes, edit } = await pasteInk({ log, book: draftBook(log), drawings, bridge, page: 1, indices: [1], target: 2 })
  const journal = log.concat(changes)
  const paper = nativePaper(journal, historyAt(journal, 2).strokes, 'draft', 2)
  assert.equal(paper.previous.length, 2)
  assert.equal(paper.request.id, edit.drawing.id)
  assert.equal(edit.drawing.data, 'combined')
  assert.equal(edit.key, 'draft/2')
  await assert.rejects(pasteInk({ log, book: draftBook(log), drawings, bridge, page: 1, indices: [0], target: 2 }))
})
