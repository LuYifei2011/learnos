import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const formula = { subject: '物理', topic: '速度', kind: 'formula', front: '平均速度 $v={{空}}$', back: '$s/t$' }

test('a viewer can mask a private image without sharing the card, attachment or ratings with the space owner', async t => {
  const { client } = await setup(t)
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  const me = await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const path = '/cards/' + id
  await assert.rejects(learner(path, { card: formula }), { status: 404 })
  await learner('/join', await teacher('/spaces/' + id + '/invite', { role: 'viewer' }))
  const image = await learner('/attachments', {
    name: '细胞.gif', dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
  })
  const mask = { x: 0.6, y: 0.2, w: 0.4, h: 0.25 }
  const card = { kind: 'image', subject: '生物', front: '遮挡处是什么结构？', back: '细胞核', imageId: image.id, masks: [mask] }
  await assert.rejects(teacher(path, { card }), { status: 404 })
  for (const masks of [[], [{ ...mask, w: 0.5 }], [{ ...mask, h: 0 }]])
    await assert.rejects(learner(path, { card: { ...card, masks } }), { status: 400 })
  const saved = await learner(path, { card })
  const url = path + '/' + saved.id
  const { revision } = await learner(url + '/review', { ...clock, revision: saved.revision, rating: 'good' })
  assert.deepEqual((await learner(path + '/list', clock)).cards[0].masks, [mask])
  const other = await teacher(path + '/list', clock)
  assert.deepEqual(other.cards, [])
  assert.deepEqual(other.recent, [])
  await assert.rejects(teacher(url + '/reviews'), { status: 404 })
  await assert.rejects(teacher(url, { revision }, 'DELETE'), { status: 404 })
  await assert.rejects(learner('/cards/' + me.spaces[0].id + '/' + saved.id + '/reviews'), { status: 404 })
  await teacher('/spaces/' + id + '/members/' + me.user.id, undefined, 'DELETE')
  await assert.rejects(learner(url + '/reviews'), { status: 404 })
  await learner('/join', await teacher('/spaces/' + id + '/invite', { role: 'viewer' }))
  assert.deepEqual((await learner(url + '/reviews')).map(r => r.rating), ['good'])
})

test('spaced recall follows local calendar days but a forgotten card waits ten full minutes across midnight', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T23:59+08:00') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/cards/' + id
  const fresh = await user(path, { card: formula })
  const review = ({ revision }, rating) => user(path + '/' + fresh.id + '/review', { ...clock, revision, rating })
  const plan = async () => (await user('/roadmap/' + id + '/day', clock)).plan
  assert.equal((await plan()).cards.fresh, 1)
  const first = await review(fresh, 'good')
  assert.equal(first.dueDate, '2026-12-02')
  await assert.rejects(review(first, 'good'), { status: 409 })
  t.mock.timers.tick(60_000)
  assert.equal((await plan()).cards.due, 1)
  assert.equal((await user(path + '/list', { timeZone: 'UTC' })).cards[0].due, false)
  const second = await review(first, 'good')
  assert.equal(second.dueDate, '2026-12-09')
  t.mock.timers.setTime(Date.parse('2026-12-09T12:00+08:00'))
  const third = await review(second, 'good')
  assert.equal(third.dueDate, '2026-12-30')
  t.mock.timers.setTime(Date.parse('2026-12-30T23:56+08:00'))
  const forgotten = await review(third, 'again')
  assert.equal((await plan()).cards.retryAt, Date.parse('2026-12-31T00:06+08:00'))
  t.mock.timers.tick(599_999)
  await assert.rejects(review(forgotten, 'good'), { status: 409 })
  t.mock.timers.tick(1)
  const retry = await review(forgotten, 'good')
  assert.equal(retry.dueDate, '2027-01-01')
  t.mock.timers.setTime(Date.parse('2027-01-01T12:00+08:00'))
  assert.equal((await review(retry, 'hard')).dueDate, '2027-01-02')
  const today = await plan()
  assert.equal(today.cards.reviewed, 1)
  assert.deepEqual(today.tasks, [])
  assert.deepEqual(await user('/study/' + id), [])
})

test('editing labels preserves spacing, changing answers resets it and stale devices cannot overwrite either', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T12:00+08:00') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/cards/' + id
  for (const front of ['速度', '{{空}} / {{空}}'])
    await assert.rejects(user(path, { card: { ...formula, front } }), { status: 400 })
  const fresh = await user(path, { card: formula })
  const url = path + '/' + fresh.id
  const review = ({ revision }) => user(url + '/review', { ...clock, revision, rating: 'good' })
  const edit = ({ revision }, card) => user(url, { revision, card }, 'PUT')
  const rated = await review(fresh)
  const topic = { ...formula, topic: '平均速度', topics: ['平均速度', ' 位移 ', '位移'] }
  await assert.rejects(edit(fresh, topic), { status: 409 })
  const renamed = await edit(rated, topic)
  const read = async () => (await user(path + '/list', clock)).cards[0]
  assert.deepEqual((await read()).topics, ['平均速度', '位移'])
  assert.equal(renamed.topic, '平均速度')
  assert.equal((await read()).dueDate, rated.dueDate)
  await assert.rejects(edit(renamed, { ...topic, topics: ['平均速度', null] }), { status: 400 })
  const changed = await edit(renamed, { ...formula, back: '$Δx/Δt$' })
  assert.equal((await read()).topics, undefined)
  await assert.rejects(review(renamed), { status: 409 })
  assert.equal((await read()).due, true)
  assert.equal((await user('/roadmap/' + id + '/day', clock)).plan.cards.reviewed, 1)
  assert.deepEqual((await user(url + '/reviews')).map(row => row.rating), ['good'])
  await assert.rejects(user(url, { revision: renamed.revision }, 'DELETE'), { status: 409 })
  await user(url, { revision: changed.revision }, 'DELETE')
  const empty = await user(path + '/list', clock)
  assert.deepEqual(empty.cards, [])
  assert.deepEqual(empty.recent, [])
  assert.equal((await user('/roadmap/' + id + '/day', clock)).plan.cards, null)
})
