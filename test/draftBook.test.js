import test from 'node:test'
import assert from 'node:assert/strict'
import { draftBook, historyAt, validOrder } from '../shared/ink.js'
import { hasInk } from '../shared/worksheet.js'
import { pageChange } from '../src/draftBook.js'
import { teachingContext } from '../server/teaching.js'
import { submission } from '../server/tutor.js'

const stroke = { layer: 'draft', page: 1, type: 'stroke', tool: 'pen', at: 4 }
const sheet = page => ({ layer: 'draft', page, type: 'page', at: 5 })

test('reordering and deleting legacy sheets preserves the original slot and excludes deleted ink from grading', () => {
  const log = [stroke, sheet(3)]
  const move = pageChange(log, draftBook(log), 3, 'move', 1, 2)
  log.push(...move.changes)
  assert.deepEqual(draftBook(log).order, [2,3,1])
  log.push(...pageChange(log, draftBook(log), 3, 'delete', 1).changes)
  assert.equal(hasInk({}, log), false)
  const crop = { layer: 'draft', page: 1, url: 'data:image/png;base64,YQ==' }
  const result = submission({ state: {}, question: {}, events: log }, [crop])
  assert.deepEqual(result.captures, [])
  const data = { chat: [] }
  const targets = teachingContext({}, result, data, { grade: true })
  assert.equal(targets.page, 2)
  assert.deepEqual(data.draftPageOrder, [2,3])
  assert.deepEqual([...result.counts.keys()], [2,3])
  const restored = pageChange(log, draftBook(structuredClone(log)), 3, 'restore')
  log.push(...restored.changes)
  assert.equal(restored.page, 1)
  assert.deepEqual(draftBook(log).order, [2,3,1])
  assert.equal(hasInk({}, log), true)
})

test('double-sided edits on a duplicate retain only visible strokes and use independent native checkpoints', () => {
  const source = { ...stroke, native: { id: 'old', count: 1 } }
  const drawings = { 'draft/1': { id: 'old', data: 'a' } }
  const log = [stroke, { ...stroke, type: 'clear' }, source]
  const { changes, edit } = pageChange(log, draftBook(log), 1, 'duplicate', 1, 1, drawings)
  log.push(...changes, { ...stroke, type: 'undo' })
  assert.equal(historyAt(log, 1).strokes.length, 0)
  assert.deepEqual(historyAt(log, 2).strokes, [changes[0]])
  assert.notEqual(edit.drawing.id, source.native.id)
  assert.equal(edit.drawing.id, changes[0].native.id)
  assert.equal(edit.key, 'draft/2')
})

test('the eighth slot can be recycled without allowing undo to reveal erased history', () => {
  const log = [stroke, sheet(8)]
  assert.equal(pageChange(log, draftBook(log), 8, 'insert', 8, 8), undefined)
  log.push(...pageChange(log, draftBook(log), 8, 'delete', 1).changes)
  log.push(...pageChange(log, draftBook(log), 8, 'insert', 8, 0).changes)
  log.push({ ...stroke, type: 'undo' })
  assert.equal(hasInk({}, log), false)
  assert.deepEqual(draftBook(log).removed, [])
  assert.equal(historyAt(log, 1).canRedo, false)
  for (const order of [[], [1,1], [9], [1.5], [0]]) assert.equal(validOrder(order), false)
})
