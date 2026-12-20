import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const pick = (index, count = 1) => ({ index, count, why: '先验证基础' })
const reply = (items, minutes = 20) => ({ summary: '优先补弱', minutes, items })

async function prepare(t, generate) {
  const calls = []
  const { client, db } = await setup(t, () => ({
    ready: () => true,
    async ask(_, { prompt }) {
      const data = JSON.parse(prompt)
      calls.push(data)
      return JSON.stringify(await generate(data))
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const read = async () => (await user(path, clock)).plan
  const save = async ({ version, settings }, patch) =>
    (await user(path, { ...clock, version, settings: { ...settings, ...patch } }, 'PUT')).plan
  const coach = async ({ today, version, coach }, action, request) => (await user(path + '/coach', {
    today, version, action, request, id: coach.draft?.id, ...clock,
  })).plan
  const materials = []
  for (const [subject, topic] of [['物理', '速度'], ['化学', '配平'], ['物理', '速度变化']]) {
    materials.push(await user('/spaces/' + id + '/materials', {
      subject, title: '私密资料', tags: [topic],
      question: { kind: '判断', mode: 'single', prompt: '私密题干' + topic, options: ['对', '错'], answer: 'A' },
    }))
  }
  return { read, save, coach, calls, user, id, materials, db }
}

test('planner uses scoped indexes, caps time and separates preview, acceptance and settings', async t => {
  const { read, save, coach, calls } = await prepare(t, () => reply([pick(1, 99), pick(0)], 9))
  const initial = await read()
  const topicIds = initial.tasks.filter(t => t.subject === '物理').map(t => t.id)
  const plan = await save(initial, { goals: [{ id: 'private_goal', name: '私密考试', date: initial.today, topicIds }] })
  await assert.rejects(coach(plan, 'auto'), { status: 400 })
  assert.equal(calls.length, 0)
  const preview = await coach(plan, 'preview', '只学九分钟')
  assert.deepEqual(preview.tasks, plan.tasks)
  assert.equal(calls[0].request, '只学九分钟')
  assert.doesNotMatch(JSON.stringify(calls), /私密|private_goal|配平/)
  assert.deepEqual((await read()).coach.draft, preview.coach.draft)
  const accepted = await coach(preview, 'accept')
  assert.deepEqual(accepted.tasks.map(t => t.topic), [calls[0].choices[1].topic])
  assert.equal(accepted.tasks[0].minutes, 8)
  assert.deepEqual(accepted.settings, plan.settings)
  await assert.rejects(coach(preview, 'accept'), { status: 409 })
  assert.deepEqual((await read()).tasks, accepted.tasks)
  assert.equal(calls.length, 1)
})

test('automatic generation is single-flight, persists across reloads and never applies a stale response', async t => {
  const gate = Promise.withResolvers(), started = Promise.withResolvers()
  const { read, save, coach, calls } = await prepare(t, async () => {
    started.resolve()
    await gate.promise
    return reply([pick(1)])
  })
  const plan = await save(await read(), { autoPlan: true })
  const first = coach(plan, 'auto')
  await started.promise
  const second = coach(plan, 'auto')
  gate.resolve()
  for (const result of await Promise.all([first, second, coach(plan, 'auto')]))
    assert.equal(result.tasks[0].topic, calls[0].choices[1].topic)
  assert.equal(calls.length, 1)
  const draft = await coach(await read(), 'preview')
  await save(draft, { autoPlan: false })
  await assert.rejects(coach(draft, 'accept'), { status: 409 })
  assert.equal((await read()).coach.applied, undefined)
})

test('invalid output and edits midway through generation preserve the current assignment', async t => {
  let hook = () => reply([pick(0), pick(0)])
  const { read, save, coach, calls } = await prepare(t, () => hook())
  const plan = await save(await read(), { autoPlan: true })
  await assert.rejects(coach(plan, 'auto'), { status: 502 })
  assert.deepEqual((await coach(plan, 'auto')).tasks, plan.tasks)
  assert.equal(calls.length, 1)
  hook = async () => {
    await save(plan, { minutes: 5, weekendMinutes: 5 })
    return reply([pick(0)])
  }
  await assert.rejects(coach(plan, 'preview'), { status: 409 })
  assert.equal((await read()).minutes, 5)
})

test('lessons, scoped cards and practice share a budget and track real activity without leaking content', async t => {
  const { read, save, coach, calls, user, id } = await prepare(t, data => {
    if (!data.choices) return { text: '先看速度。', question: '速度的单位是什么？' }
    const choose = category => data.choices.find(c => c.category === category).index
    return reply([pick(choose('continue')), pick(choose('recall'), 8), pick(choose('unseen'), 3)], 14)
  })
  const create = (subject, topic) => user('/cards/' + id, {
    card: { kind: 'basic', subject, topic, front: '私人卡面', back: '私人卡背' },
  })
  const card = await create('物理', '速度')
  await create('化学', '配平')
  const lesson = await user('/lessons/' + id, { ...clock, subject: '物理', topic: '速度', materials: [] })
  const initial = await read()
  const topicIds = initial.tasks.filter(t => t.subject === '物理').map(t => t.id)
  const plan = await save(initial, { goals: [{ id: 'goal', name: '考试', date: initial.today, topicIds }] })
  const preview = await coach(plan, 'preview')
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /私人|配平|单位/)
  const applied = await coach(preview, 'accept')
  assert.deepEqual(applied.tasks.map(t => t.minutes), [8, 1, 4])
  assert.equal(applied.tasks[0].lessonId, lesson.id)
  assert.deepEqual(applied.tasks[1].remainingIds, [card.id])
  await user('/cards/' + id + '/' + card.id + '/review', { ...clock, revision: card.revision, rating: 'good' })
  assert.equal((await read()).tasks[1].completed, 1)
  await user('/roadmap/' + id + '/study', { ...clock, subject: '物理', topic: '速度', excluded: true })
  assert.ok((await read()).tasks.every(t => !t.activity))
})

async function submit(user, id, index, elapsed, answer = 'B') {
  const material = await user('/spaces/' + id + '/materials', {
    subject: '物理', title: '练习' + index, tags: ['速度'],
    question: { kind: '判断', mode: 'single', prompt: '运动情境' + index, options: ['对', '错'], answer: 'A' },
  })
  const { item } = await user('/study/' + id, { materialId: material.id, config: { count: 1 } })
  const path = '/items/' + item.id
  const { revision } = await user(path, {
    saveId: item.id, revision: item.revision, state: { ...item.state, elapsed, answer },
  }, 'PUT')
  await user(path + '/grade', { revision, local: true })
}

test('a personalized estimate, two mistakes and a partial assignment lead to a confirmed change only', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T15:59:00Z') })
  const { read, coach, user, id, calls } = await prepare(t, ({ choices, locked }) => {
    const category = locked.length ? 'teach' : 'mistake'
    return reply([pick(choices.find(c => c.topic === '速度' && c.category === category).index, 3)], 30)
  })
  for (const [index, minutes] of [5, 6, 30].entries()) await submit(user, id, index, minutes * 60000)
  t.mock.timers.tick(60000)
  const initial = await coach(await coach(await read(), 'preview'), 'accept')
  assert.equal(initial.tasks[0].minutes, 18)
  await submit(user, id, 4, 120000)
  const stale = await coach(await read(), 'preview')
  t.mock.timers.tick(1000)
  await submit(user, id, 5, 120000)
  await assert.rejects(coach(stale, 'accept'), { status: 409 })
  const current = await read()
  assert.ok(current.coach.adjustment)
  const next = await coach(current, 'preview')
  assert.equal(calls.at(-1).reserved, 10)
  assert.equal(next.tasks.length, 1)
  const accepted = await coach(next, 'accept')
  assert.equal(accepted.tasks[0].completed, 2)
  assert.equal(accepted.tasks[1].activity, 'lesson')
  assert.equal(accepted.coach.adjustment, undefined)
})

test('a four-week strategy informs subsequent days without replacing today or overriding manual preferences', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T12:00:00+08:00') })
  const { user, id, read, save, calls, coach } = await prepare(t, data => data.future ? {
    review: '需要更多验证', weeks: data.future.map(() => ({ priority: '化学', goal: '复测两个薄弱点' })),
  } : reply([pick(data.choices.find(c => c.topic === '速度').index)]))
  const path = '/roadmap/' + id + '/day/coach'
  const strategy = async (action, draft) => user(path, { ...clock, today: (await read()).today, action: 'strategy-' + action, id: draft?.id })
  const initial = await read()
  const preview = await strategy('preview')
  assert.equal(preview.strategy.future[0].minutes, initial.minutes)
  assert.doesNotMatch(JSON.stringify(calls[0]), /私密|配平|速度|2026/)
  const accepted = await strategy('accept', preview.strategy.draft)
  assert.deepEqual(accepted.plan.tasks, initial.tasks)
  assert.equal((await read()).coach.week.priority, '化学')
  const first = await coach(await coach(await read(), 'preview'), 'accept')
  assert.equal(calls.at(-1).week.priority, '化学')
  await submit(user, id, 1, 90000)
  const report = (await strategy('view')).strategy.history.at(-1)
  assert.equal(report.done, 1)
  assert.equal(report.hits, 0)
  assert.equal(first.tasks[0].count, 1)
  t.mock.timers.tick(86400000)
  assert.equal((await read()).tasks[0].subject, '化学')
  await submit(user, id, 2, 120000, 'A')
  const lastWeek = (await strategy('view')).strategy.history.at(-2)
  assert.equal(lastWeek.followTotal, 1)
  assert.equal(lastWeek.followHits, 1)
  assert.equal((await save(await read(), { priority: '物理' })).tasks[0].subject, '物理')
  await strategy('clear', accepted.strategy.active)
  assert.equal((await read()).coach.week, undefined)
})

test('forecasts share a single budget and credit a shared topic on two exams, stale weekly drafts cannot apply', async t => {
  const { user, id, read, save } = await prepare(t, data => ({
    review: '样本不足', weeks: data.future.map(() => ({ priority: '', goal: '先摸底' })),
  }))
  const plan = await read()
  const [a, b, c] = plan.tasks.map(t => t.id)
  const goals = [[a, b], [a, c]].map((topicIds, i) => ({ id: 'test' + i, name: '考试', date: plan.today, topicIds }))
  const small = await save(plan, { minutes: 8, weekendMinutes: 8, goals })
  const path = '/roadmap/' + id + '/day/coach'
  const { strategy } = await user(path, { ...clock, today: plan.today, action: 'strategy-preview' })
  assert.deepEqual(strategy.exams.map(g => g.projected), [1, 1])
  await save(small, { goals: [] })
  await assert.rejects(user(path, { ...clock, today: plan.today, action: 'strategy-accept', id: strategy.draft.id }), { status: 409 })
})
