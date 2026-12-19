import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, withBank } from '../fixtures/server.js'
import { clearPracticeScene, practiceScene, readPracticeScene, restorePracticeScene } from '../src/practiceScene.js'

test('a cold launch resumes the same opened item even if the server cursor moved, without generating a new one', async t => {
  const { client } = await setup(t)
  const api = client()
  const { user, spaces } = await withBank(api)
  const spaceId = spaces[0].id
  const path = '/study/' + spaceId
  const { session } = await api(path, { config: { source: 'bank', subject: '数学', count: 3 } })
  const open = position => api('/practice/' + session.id + '/open', { position })
  const { item } = await open(1)
  const saved = { userId: user.id, spaceId, session: session.id, position: 1, item: item.id }
  await open(0)
  const sessions = await api(path)
  for (const patch of [{ userId: 'another' }, { spaceId: 'another' }, { position: 2 }, { item: 'another' }]) {
    assert.equal(await restorePracticeScene({ ...saved, ...patch }, sessions, assert.fail), undefined)
  }
  assert.equal((await restorePracticeScene(saved, sessions, api)).item.id, item.id)
  assert.equal((await api(path))[0].items.length, 2)
  const graded = { ...sessions[0], submittedAt: Date.now() }
  assert.equal(await restorePracticeScene(saved, [graded], assert.fail), undefined)
})

test('an unsent question belongs to one learner and exercise, and a delivered answer retires the pending prompt', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key),
  } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  })
  const item = { id: 'question', position: 0, chat: [] }
  const session = { id: 'session', userId: 'me', spaceId: 'home', items: [item] }
  const draft = practiceScene(session, item)
  const attachments = [{ id: 'abc-123', name: '附件.png', mime: 'image/png' }]
  draft.save({ tab: 'chat', message: '这里为什么？', attachments, selection: { page: 2 }, request: 'pending' })
  draft.save({ focus: true, scrollTop: 128 })
  assert.equal(readPracticeScene('other', 'home'), undefined)
  assert.equal(readPracticeScene('me', 'other'), undefined)
  assert.equal(practiceScene({ ...session, id: 'other' }, item).message, '')
  const restored = practiceScene(session, item)
  assert.equal(restored.message, '这里为什么？')
  assert.deepEqual(restored.attachments, attachments)
  assert.equal(restored.selection.page, 2)
  assert.equal(restored.scrollTop, 128)
  const delivered = practiceScene(session, { ...item, chat: [{ requestId: 'pending' }] })
  assert.equal(delivered.message, '')
  assert.deepEqual(delivered.attachments, [])
  assert.equal(delivered.selection, undefined)
  clearPracticeScene()
  assert.equal(readPracticeScene('me', 'home'), undefined)
})
