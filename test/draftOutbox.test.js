import test from 'node:test'
import assert from 'node:assert/strict'
import { acknowledge, applyDrawings, beginSave, drawingEdits, restoreDrawings } from '../src/draftOutbox.js'

const first = { id: 'first', data: 'AQ==' }
const second = { id: 'second', data: 'Ag==' }
const paper = { id: 'paper', data: 'Aw==' }
const stroke = (layer, drawing) => ({ layer, page: 1, type: 'stroke', native: { id: drawing.id, count: 1 } })

test('a lost acknowledgement never drops a newer edit on the same page or resends untouched drawings', () => {
  const initial = [stroke('draft', first), stroke('question', paper)]
  const outbox = {
    revision: 0, version: 1, baseCount: 0, baseTimeline: 0, timeline: [],
    events: initial, drawings: { 'draft/1': first, 'question/1': paper },
  }
  beginSave(outbox, 'initial')
  const newer = [stroke('draft', second)]
  outbox.events = [...initial, ...newer]
  outbox.drawings = drawingEdits(newer, { key: 'draft/1', drawing: second })
  outbox.version++

  // IndexedDB now holds both the in-flight save and the next edit.
  const offline = structuredClone(outbox)
  assert.deepEqual(offline.packet.drawings, { 'draft/1': first, 'question/1': paper })
  assert.deepEqual(restoreDrawings(offline.events, {}, offline), { 'draft/1': second, 'question/1': paper })
  const next = acknowledge(offline, 1)
  assert.ok(next.dirty)
  beginSave(next, 'later')
  assert.deepEqual(next.packet.events, newer)
  assert.deepEqual(next.packet.drawings, { 'draft/1': second })
  assert.equal(next.packet.revision, 1)
})

test('web edits retire only the changed layer, even with a native save in flight or a legacy local record', () => {
  const originals = { 'draft/1': first, 'question/1': paper }
  const ink = [stroke('draft', first), stroke('question', paper)]
  const changes = [{ layer: 'draft', page: 1, type: 'undo' }, { layer: 'question', page: 1, type: 'page' }]
  const pending = drawingEdits(changes)
  assert.deepEqual(applyDrawings(originals, pending), { 'question/1': paper })
  const events = [...ink, ...changes]
  assert.deepEqual(restoreDrawings(events, {}, { packet: { drawings: originals }, drawings: pending }),
    { 'question/1': paper })
  assert.deepEqual(restoreDrawings(events, originals, { events: changes }), { 'question/1': paper })
  // A conflict copy uses the old journal, never the other tab's newer archive.
  assert.deepEqual(restoreDrawings(ink, { 'draft/1': second, 'question/1': paper }), { 'question/1': paper })
})
