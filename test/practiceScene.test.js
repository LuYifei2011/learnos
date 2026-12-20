import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, withBank } from '../fixtures/server.js'
import {
  clearPracticeScene, deskLayout, initialPracticeLayout, practiceScene, readPracticeScene, restorePracticeScene, savePracticeLayout,
} from '../src/practiceScene.js'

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

function deviceStorage(t) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key),
  } })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  })
}

test('an unsent question belongs to one learner and exercise, and a delivered answer retires the pending prompt', t => {
  deviceStorage(t)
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

test('the chosen layout follows a learner to new questions without carrying over the reading position or tutor text', t => {
  deviceStorage(t)
  const item = { id: 'a', position: 0, chat: [] }
  const next = { id: 'b', position: 1, chat: [] }
  const session = { id: 's', userId: 'me', spaceId: 'home', items: [item, next] }
  const layout = {
    ...initialPracticeLayout(session), questionExpanded: true,
    questionFloating: { draft: true, chat: true, positions: { chat: { x: .7, y: .2 } } },
    questionFront: 'draft',
    floating: { question: false, chat: true, positions: { chat: { x: .2, y: .8 } } },
  }
  const reading = {
    split: { top: 412, width: 560, range: 970 },
    stacked: { top: 212, width: 834, range: 780 },
    question: { top: 88, width: 960, range: 320 },
  }
  const scene = practiceScene(session, item)
  scene.save({ ...layout, reading, message: '请看这一步' })
  savePracticeLayout(session, scene)
  assert.deepEqual(practiceScene(session, item).reading, reading)
  const subsequent = practiceScene(session, next)
  assert.deepEqual(initialPracticeLayout(session, subsequent), layout)
  assert.equal(subsequent.message, '')
  assert.equal(subsequent.reading.split, undefined)
  assert.equal(subsequent.reading.stacked, undefined)
  assert.equal(subsequent.reading.question, undefined)
  clearPracticeScene()
  assert.equal(readPracticeScene('me', 'home'), undefined)
  assert.deepEqual(initialPracticeLayout({ ...session, id: 'new' }), layout)
  assert.equal(initialPracticeLayout({ ...session, userId: 'another' }).questionExpanded, false)
  assert.equal(initialPracticeLayout({ ...session, spaceId: 'class' }).questionExpanded, false)
  savePracticeLayout(session, { ...layout, questionExpanded: false, expanded: true })
  assert.equal(initialPracticeLayout(session).expanded, true)
  savePracticeLayout(session, { ...layout, questionExpanded: false })
  assert.equal(initialPracticeLayout(session).expanded, false)
  assert.equal(initialPracticeLayout(session).questionExpanded, false)
})

test('split preferences migrate the old width and keep both directions scoped to one learner and space', t => {
  deviceStorage(t)
  localStorage.setItem('divider', '64')
  const session = { userId: 'me', spaceId: 'home' }
  const layout = initialPracticeLayout(session)
  assert.equal(layout.panes.columns, 64)
  const panes = { direction: 'rows', columns: 41, rows: 62 }
  savePracticeLayout(session, { ...layout, panes })
  assert.deepEqual(initialPracticeLayout(session).panes, panes)
  assert.deepEqual(initialPracticeLayout({ ...session, userId: 'other' }).panes, layout.panes)
  assert.deepEqual(initialPracticeLayout({ ...session, spaceId: 'class' }).panes, layout.panes)
  const triple = { ...panes, direction: 'triple', question: 36, paper: 55, leftHanded: true, pairParts: true }
  savePracticeLayout(session, { ...layout, panes: triple })
  assert.deepEqual(initialPracticeLayout(session).panes, triple)
  assert.deepEqual(initialPracticeLayout({ ...session, spaceId: 'class' }).panes, layout.panes)
  const invalid = { panes: { direction: 'obsolete', columns: 41, rows: 102 } }
  assert.deepEqual(initialPracticeLayout(session, invalid).panes, { direction: 'auto', columns: 41, rows: 50 })
})

test('detached answer sheets restore the four independent panels and reject broken window preferences', t => {
  deviceStorage(t)
  const session = { userId: 'me', spaceId: 'home' }
  const layout = initialPracticeLayout(session)
  assert.ok(!layout.panes.separate)
  const desk = {
    ...deskLayout(), order: ['answer', 'question', 'chat', 'draft'], columns: 46, rows: 53,
    detached: ['answer', 'question'], front: 'answer', draft: true, chat: true,
    positions: { answer: { x: .1, y: .8 }, question: { x: .9, y: .05 } },
    sizes: { answer: { width: 560, height: 510 }, question: { width: 480, height: 290 } },
  }
  const panes = { ...layout.panes, separate: true, desk }
  savePracticeLayout(session, { ...layout, panes })
  assert.deepEqual(initialPracticeLayout(session).panes, panes)
  assert.deepEqual(initialPracticeLayout({ ...session, spaceId: 'other' }).panes, layout.panes)
  const invalid = deskLayout({ order: ['draft', 'draft'], detached: ['other', 'chat', 'chat'], columns: 250,
    positions: { answer: { x: 3, y: -1 } }, sizes: { answer: { width: 0, height: -1 } } })
  assert.deepEqual(invalid.order, ['question', 'answer', 'draft', 'chat'])
  assert.deepEqual(invalid.detached, ['chat'])
  assert.equal(invalid.columns, 50)
  assert.deepEqual(invalid.positions.answer, { x: 1, y: 0 })
  assert.equal(invalid.sizes, undefined)
})

test('an old bookmark opens its own panel without replacing the next exercise with a full-screen tutor', t => {
  deviceStorage(t)
  const item = { id: 'old', position: 0, chat: [] }
  const session = { id: 's', userId: 'me', spaceId: 'home', items: [item] }
  const bookmark = {
    userId: 'me', spaceId: 'home', session: 's', item: 'old', position: 0, expanded: true, tab: 'chat', scrollTop: 310,
    floating: { question: true, chat: true, positions: { question: { x: 0, y: .1 } } }, front: 'question',
  }
  localStorage.setItem('ipad/practice', JSON.stringify(bookmark))
  savePracticeLayout(session, { ...initialPracticeLayout(session), questionExpanded: true })
  const scene = practiceScene(session, item)
  assert.equal(scene.expanded, true)
  assert.equal(scene.tab, 'chat')
  assert.equal(scene.questionExpanded, false)
  assert.equal(scene.questionFloating.draft, false)
  assert.deepEqual(scene.floating, bookmark.floating)
  assert.equal(scene.scrollTop, 310)
  savePracticeLayout(session, scene)
  assert.equal(initialPracticeLayout(session).questionExpanded, true)
})
