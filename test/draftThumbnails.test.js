import test from 'node:test'
import assert from 'node:assert/strict'
import { draftRevision, thumbnailView } from '../src/draftThumbnails.js'
import { historyAt } from '../shared/ink.js'

test('a page jump in an old explanation previews its matching ink without rolling back the latest drafts', () => {
  const first = { page: 1, type: 'stroke' }
  const second = { page: 2, type: 'stroke' }
  const replacement = { page: 1, type: 'stroke', at: 10 }
  const log = [first, { page: 2, type: 'page' }, second, { page: 1, type: 'page' },
    { page: 1, type: 'clear' }, replacement, { page: 2, type: 'undo' }]
  const turns = [
    { source: 'reply', board: [{ page: 1, count: 1 }, { page: 2, count: 1 }] },
    { source: 'grade', board: [{ page: 1, count: 3 }] },
  ]
  const past = { source: 'reply' }
  for (const mark of [first, second]) {
    const revision = draftRevision(log, mark.page, turns, past)
    assert.equal(revision.historical, true)
    assert.deepEqual(historyAt(revision.ink, mark.page).strokes, [mark])
  }
  const current = draftRevision(log, 1, turns)
  assert.equal(current.source.source, 'grade')
  assert.deepEqual(historyAt(current.ink, 1).strokes, [replacement])
  const empty = draftRevision(log, 2, turns)
  assert.equal(empty.source, undefined)
  assert.deepEqual(historyAt(empty.ink, 2).strokes, [])
})

test('thumbnails fit clipped ink on opposite sides of the paper without fitting unused eraser paths', () => {
  const line = { size: 4, width: 400, height: 260, tool: 'pen', points: [[25, 50], [325, 50]] }
  const erase = { ...line, tool: 'eraser', paperY: 50000 }
  const left = { ...line, paperX: -32000, clip: { bounds: [75, 46, 125, 54] } }
  const right = { ...line, paperX: 32000 }
  const view = thumbnailView([left, right, erase], 384, 256)
  const x = point => (point - view.left) * view.scale
  assert.ok(x(-31925) > 0 && x(32329) < 384)
  assert.ok(x(32329) - x(-31925) > 300)
  assert.equal((50 - view.top) * view.scale, 128)
  const clipped = thumbnailView([left, erase], 384, 256)
  assert.equal((-31900 - clipped.left) * clipped.scale, 192)
  assert.equal(thumbnailView([erase], 384, 256), undefined)
})
