import test from 'node:test'
import assert from 'node:assert/strict'
import { acknowledge, applyDrawings, beginSave, draftSaver, drawingEdits, restoreDrawings } from '../src/draftOutbox.js'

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

test('a continuous stream of archives uploads the latest revision at least once per five seconds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sent = []
  const box = { revision: 0, dirty: true, version: 0 }
  const saver = draftSaver(() => box, async () => {
    sent.push(box.version)
    box.dirty = false
    return ++box.revision
  })
  // Simulate the pauses between lines of a proof.
  for (let i = 1; i <= 8; i++) {
    box.version = i
    saver.schedule(true)
    t.mock.timers.tick(600)
  }
  assert.deepEqual(sent, [])
  t.mock.timers.tick(200)
  assert.deepEqual(sent, [8])
  await saver.flush()
  box.dirty = true
  box.version++
  saver.schedule(true)
  assert.equal(await saver.flush(), 2)
  t.mock.timers.tick(10000)
  assert.deepEqual(sent, [8, 9])
})

test('submitting during autosave drains newer edits and preserves a failed packet for retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let box = { events: [], timeline: [], baseCount: 0, baseTimeline: 0, revision: 0, version: 1, dirty: true }
  const sent = []
  const upload = Promise.withResolvers()
  const saver = draftSaver(() => box, async () => {
    if (!box.packet) beginSave(box, 'save-' + box.version)
    sent.push(box.packet)
    if (sent.length === 1) await upload.promise
    if (sent.length === 2) throw new Error('offline')
    box = acknowledge(box, box.revision + 1)
  })
  saver.schedule(true)
  t.mock.timers.tick(1500)
  box.version++
  box.events = [stroke('draft', second)]
  box.drawings = { 'draft/1': second }
  saver.schedule(true)
  const submitting = saver.flush()
  upload.resolve()
  await assert.rejects(submitting, /offline/)
  assert.equal(box.dirty, true)
  assert.equal(await saver.flush(), 2)
  assert.deepEqual(sent.map(p => p.saveId), ['save-1', 'save-2', 'save-2'])
  assert.equal(sent[2], sent[1])
  assert.equal(sent[2].drawings['draft/1'], second)
  assert.equal(box.dirty, false)
})
