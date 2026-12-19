import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const exercise = (subject, topic) => ({
  subject, title: topic, tags: [topic],
  question: { kind: '判断', mode: 'single', prompt: topic + '的判断题', options: ['对', '错'], answer: 'A' },
})

async function submit(user, item, answer) {
  const url = '/items/' + item.id
  const { revision } = await user(url, {
    saveId: item.id, revision: item.revision, state: { ...item.state, answer },
  }, 'PUT')
  await user(url + '/grade', { revision, local: true })
}

test('a viewer can keep private exam goals, reject stale edits and handle changes in shared material', async t => {
  const { client } = await setup(t)
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  const me = await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const space = '/spaces/' + id
  const path = '/roadmap/' + id + '/day'
  await assert.rejects(learner(path, clock), { status: 404 })
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  const material = await teacher(space + '/materials', exercise('物理', '弹力'))
  await teacher(space + '/materials', exercise('数学', '函数'))
  const { map, plan } = await learner(path, clock)
  const topicIds = [map.nodes.find(n => n.topic === '弹力').id]
  const goal = { id: 'exam1', name: '物理期末', date: plan.today, topicIds }
  const save = (version, exam) => learner(path, {
    ...clock, version, settings: { minutes: 25, priority: '数学', goals: [exam] },
  }, 'PUT')
  await assert.rejects(save(plan.version, { ...goal, date: '2099-02-29' }), { status: 400 })
  await assert.rejects(save(plan.version, { ...goal, topicIds: ['foreign'] }), { status: 400 })
  const saved = await save(plan.version, goal)
  assert.deepEqual(saved.plan.tasks.map(t => t.topic), ['弹力'])
  await assert.rejects(save(plan.version, { ...goal, name: '旧设置' }), { status: 409 })
  assert.deepEqual((await teacher(path, clock)).plan.goals, [])
  assert.deepEqual((await learner('/roadmap/' + me.spaces[0].id + '/day', clock)).plan.goals, [])
  await teacher(space + '/materials/' + material.id + '?revision=' + material.revision, undefined, 'DELETE')
  const result = (await learner(path, clock)).plan
  assert.equal(result.goals[0].missing, 1)
  assert.deepEqual(result.tasks, [])
  assert.deepEqual(result.settings.goals, [goal])
})

test('daily progress survives re-ranking, matches the local day and links unfinished retries', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T15:59:00Z') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id
  const read = async () => (await user(path + '/day', clock)).plan
  const subject = '物理'
  for (const topic of ['弹力', '摩擦力']) await user('/spaces/' + id + '/materials', exercise(subject, topic))
  const { map, plan } = await user(path + '/day', clock)
  const exam = { id: 'final', name: '期末', date: '2026-12-20', topicIds: map.nodes.map(n => n.id) }
  const settings = { minutes: 12, priority: '', goals: [exam] }
  await user(path + '/day', { ...clock, version: plan.version, settings }, 'PUT')
  const task = (await read()).tasks.find(t => t.topic === '弹力')
  const study = '/study/' + id
  const config = { subject, topic: task.topic, source: 'bank', primaryOnly: true, count: 1 }
  const first = await user(study, { config, taskKey: task.key })
  assert.equal((await read()).tasks.find(t => t.id === task.id).sessionId, first.session.id)
  await submit(user, first.item, 'B')
  const exclude = { subject, topic: '摩擦力', excluded: true }
  await assert.rejects(user(path + '/study', { ...exclude, timeZone: 'Invalid' }), { status: 400 })
  assert.equal((await read()).goals[0].total, 2)
  const { plan: after } = await user(path + '/study', { ...clock, ...exclude })
  assert.deepEqual(after.tasks.map(t => [t.key, t.completed]), [[task.key, 1]])
  assert.equal(after.goals[0].covered, 1)
  assert.equal(after.goals[0].weak, 1)
  assert.equal(after.goals[0].excluded, 1)

  t.mock.timers.tick(60_000)
  const next = await read()
  assert.equal(next.goals[0].days, 0)
  assert.equal(next.tasks[0].completed, 0)
  assert.equal(next.tasks[0].retryId, first.item.id)
  const retry = await user(study + '/retry', { itemIds: [first.item.id], taskKey: next.tasks[0].key })
  await user(study, { config })
  assert.equal((await read()).tasks[0].sessionId, retry.session.id)
  await submit(user, retry.item, 'A')
  assert.equal((await read()).tasks[0].completed, 1)
  t.mock.timers.tick(86_400_000)
  assert.equal((await read()).goals[0].days, -1)
})

test('the weekend budget starts at local midnight and accepts legacy single-duration edits', async t => {
  // At midnight in Tokyo it is still Friday in both Shanghai and UTC.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T14:59:00Z') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const timeZone = 'Asia/Tokyo'
  const read = async () => (await user(path, { timeZone })).plan
  const save = (version, durations) => user(path, {
    timeZone, version, settings: { priority: '', goals: [], ...durations },
  }, 'PUT')
  for (const topic of ['速度', '位移', '加速度', '时间']) {
    await user('/spaces/' + id + '/materials', exercise('物理', topic))
  }

  const { version } = await read()
  await assert.rejects(save(version, { minutes: 5, weekendMinutes: 241 }), { status: 400 })
  await save(version, { minutes: 5, weekendMinutes: 12 })
  assert.equal((await read()).tasks.length, 1)
  t.mock.timers.tick(60_000)
  const saturday = await read()
  assert.equal(saturday.tasks.length, 3)
  await save(saturday.version, { minutes: 8 })
  const legacy = await read()
  assert.equal(legacy.tasks.length, 2)
  await save(legacy.version, { minutes: 5, weekendMinutes: 12, swappedDates: [saturday.today] })
  assert.equal((await read()).tasks.length, 1)
  t.mock.timers.tick(86_400_000)
  assert.equal((await read()).tasks.length, 3)
})

test('mainland holidays and make-up Sundays allow explicit overrides without reversing legacy swaps', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T16:00:00Z') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const read = async () => (await user(path, clock)).plan
  async function save(changes) {
    const { version } = await read()
    const settings = { minutes: 20, weekendMinutes: 60, priority: '', goals: [], ...changes }
    await user(path, { ...clock, version, settings }, 'PUT')
    return (await read()).minutes
  }

  // New Year's Day is a Friday off. Jan 31 is a Sunday worked for Spring Festival.
  assert.equal(await save({}), 60)
  assert.equal(await save({ swappedDates: ['2027-01-01'] }), 60)
  assert.equal(await save({ dayOverrides: { '2027-01-01': 'work', '2027-01-31': 'rest' } }), 20)
  t.mock.timers.tick(30 * 86_400_000)
  assert.equal((await read()).minutes, 60)
  assert.equal(await save({ dayOverrides: {} }), 20)
  assert.equal(await save({ swappedDates: ['2027-01-31'] }), 20)
})
