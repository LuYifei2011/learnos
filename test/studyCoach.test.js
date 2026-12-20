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
