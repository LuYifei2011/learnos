import assert from 'node:assert/strict'
import test from 'node:test'
import { pageTransition } from '../src/pageHistory.js'

const home = { userId: 'student', spaceId: 'personal', page: 'practice' }
const first = { ...home, session: 's1', position: 0 }

test('Back from a practice returns to the launcher or filtered list, never the previous question', () => {
  for (const page of ['practice', 'history', 'mistakes']) {
    const list = { ...home, page, index: 4 }
    const opened = pageTransition(list, null, first)
    assert.ok(opened.push)
    const moved = pageTransition(opened.state, null, { ...first, position: 1 })
    assert.equal(moved.push, false)
    assert.equal(moved.state.index, list.index + 1)
    assert.equal(moved.state.origin, page)
    const reloaded = pageTransition(null, moved.state, { ...first, position: 1 })
    assert.equal(reloaded.state.origin, page)
    assert.ok(pageTransition(moved.state, null, home).push)
    assert.ok(pageTransition(moved.state, null, { ...first, session: 's2' }).push)
  }
})

test('a restored answer sheet keeps its own origin, but another learner or space cannot inherit it', () => {
  const saved = { ...first, origin: 'mistakes', index: 3 }
  assert.equal(pageTransition(saved, null, first).state.origin, 'mistakes')
  const other = { ...home, userId: 'other' }
  const switched = pageTransition(saved, null, other)
  assert.equal(switched.push, false)
  assert.equal(switched.state.origin, undefined)
  assert.equal(pageTransition(null, saved, { ...first, spaceId: 'class' }).state.origin, undefined)
  assert.equal(pageTransition(null, saved, home).state.origin, undefined)
})
