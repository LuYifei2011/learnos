import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const topic = { ...clock, subject: '化学', topic: '电子转移', materials: [] }
const diagnostic = { text: '先回顾化合价。', question: '铁单质中铁的化合价是多少？' }
const guide = {
  text: '化合价升高，失去电子。', example: '铁从零价升到正二价，失去两个电子。',
  verdict: 'correct', question: '钠从零价升到正一价，得还是失？',
  reaction: {
    equation: 'Fe + CuSO4 = FeSO4 + Cu', electrons: 2,
    gain: { element: 'Cu', fromVal: 2, toVal: 0 }, loss: { element: 'Fe', fromVal: 0, toVal: 2 },
  },
}

test('a follow-up preserves the lesson step and independent work schedules one retest for the next local day', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T23:59+08:00') })
  const replies = [
    diagnostic,
    { text: '先想一想单质由几种元素组成。' },
    guide,
    { verdict: 'correct', text: '方向正确。', question: '每个钠原子转移了几个电子？' },
    { verdict: 'correct', text: '试着独立判断。', question: 'Mg 变为 Mg²⁺，电子如何转移？' },
    { verdict: 'correct', text: '镁失去两个电子。判断方向后再看数值。' },
    { text: '换个反应。', question: '一个氯原子变成氯离子，电子如何转移？' },
    { verdict: 'wrong', text: '氯得到一个电子，化合价降低。' },
  ]
  const { client } = await setup(t, () => ({ ready: () => true, ask: (_, { prompt }) => JSON.stringify({ ...replies.shift(), studentQuote: JSON.parse(prompt).input?.text }) }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/lessons/' + id
  let lesson = await user(path, topic)
  const url = path + '/' + lesson.id
  const turn = async (action, text) => {
    lesson = await user(url + '/turn', { ...clock, revision: lesson.revision, action, text })
  }
  const day = () => user('/roadmap/' + id + '/day', clock)
  await turn('ask', '能给个提示吗？')
  lesson = await user(url + '/open', clock)
  assert.equal(lesson.stage, 'diagnostic')
  assert.equal(lesson.turns[0].question, diagnostic.question)
  await turn('answer', '零价')
  assert.equal(lesson.turns.at(-1).example, guide.example)
  assert.deepEqual(lesson.turns.at(-1).reaction.changes.map(c => c.values), [[2, 0], [0, 2]])
  await turn('answer', '失去')
  replies.unshift(guide)
  await assert.rejects(turn('answer', '一个'), { status: 502 })
  await turn('answer', '一个')
  await turn('answer', '失去两个')
  assert.deepEqual(lesson.turns.map(row => row.stage),
    ['diagnostic', 'diagnostic', 'guide1', 'guide2', 'independent', 'summary'])
  assert.equal(lesson.dueDate, '2027-01-01')
  await assert.rejects(turn('retest'), { status: 409 })
  t.mock.timers.tick(60_000)
  replies.unshift({ text: '看铁的化合价升高了多少。' })
  lesson = await user(url + '/turn', {
    ...clock, revision: lesson.revision, action: 'ask', focus: 'guide1', text: '例题中怎样确定电子数？',
  })
  assert.equal(lesson.stage, 'summary')
  assert.equal(lesson.turns.at(-1).input.focus, 'guide1')
  assert.equal(lesson.due, true, 'revisiting the example must not postpone the retest')
  assert.equal((await day()).plan.lessons.due, 1)
  assert.equal((await user(path + '/list', { timeZone: 'UTC' })).lessons[0].due, false)
  replies.unshift({ text: '换个反应。', question: 'Mg  变为\nMg²⁺，电子如何转移？' })
  await assert.rejects(turn('retest'), { status: 502 })
  await turn('retest')
  assert.equal(lesson.stage, 'retest')
  await turn('answer', '失去一个')
  assert.equal(lesson.stage, 'result')
  assert.equal(lesson.turns.at(-1).verdict, 'wrong')
  const { map, plan } = await day()
  assert.equal(plan.lessons?.due ?? 0, 0)
  assert.deepEqual(map.nodes, [], 'lesson feedback must not be counted as practice evidence')
})

test('goal-only materials support verified citations without sharing unrelated metadata', async t => {
  const goals = ['找出使每一项有意义的条件，并取交集。', '分母不能为零。', '根号内的数应不小于零。']
  let prompt
  const { client } = await setup(t, () => ({
    ask(_, input) {
      prompt = input.prompt
      const citations = goals.map((quote, i) => ({ source: i + 1, quote }))
      return JSON.stringify({ text: '先回顾实数范围内的运算。', question: '哪些数能作除数？', citations })
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const { items } = await user('/spaces/' + id + '/import', { items: [
    { title: '函数的定义域', meta: { roadmap: { goal: goals[0], notes: '隐藏备注' }, 课标要求: '旧要求' } },
    { title: '分式', meta: { 课标要求: goals[1] } },
    { title: '二次根式', meta: { 课标: goals[2] } },
  ] })
  const lesson = await user('/lessons/' + id, { ...clock, subject: '数学', topic: '函数的定义域', materials: items })
  assert.deepEqual(JSON.parse(prompt).materials.map(m => m.goal), goals)
  assert.doesNotMatch(prompt, /隐藏备注|旧要求/)
  assert.deepEqual(lesson.turns[0].citations.map(c => c.quote), goals)
})

test('a lesson in a shared space cites only the selected textbook and keeps handwritten answers private', async t => {
  const picture = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  const ink = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const calls = []
  let reply = diagnostic, duringGeneration
  const { client } = await setup(t, () => ({
    async ask(_, input) {
      calls.push(input)
      await duringGeneration?.()
      return JSON.stringify(reply)
    },
  }))
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  const { user: student } = await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const space = '/spaces/' + id, path = '/lessons/' + id
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  const { url } = await teacher(space + '/assets', { dataUrl: picture })
  const quote = '化合价的升降与电子转移有关'
  const material = await teacher(space + '/materials', {
    subject: topic.subject, title: '氧化还原', body: quote + '。', blocks: [{ type: 'image', url }],
  })
  await teacher(space + '/materials', { title: '其他教材', body: '未选中的讲义内容' })
  const start = { ...topic, materials: [{ id: material.id, revision: material.revision }] }
  const lesson = await learner(path, start)
  const base = path + '/' + lesson.id
  await assert.rejects(teacher(base + '/open', clock), { status: 404 })
  assert.deepEqual((await teacher(path + '/list', clock)).lessons, [])
  const answer = attachments => learner(base + '/turn', { ...clock, revision: lesson.revision, action: 'answer', attachments })
  const sketch = { name: '私人手写图.png', dataUrl: ink }
  await assert.rejects(answer([await teacher('/attachments', sketch)]), { status: 404 })
  reply = { ...guide, citations: [{ source: 1, quote, image: 1 }, { source: 1, quote: '自行编造' }, { source: 1, image: 2 }] }
  const updated = await answer([await learner('/attachments', sketch)])
  assert.deepEqual(updated.turns.at(-1).citations, [{ materialId: material.id, title: material.title, quote, url }])
  assert.deepEqual(calls[1].images, [picture, ink])
  assert.ok(calls[1].prompt.includes(quote))
  assert.doesNotMatch(calls[1].prompt, /未选中的讲义内容|私人手写图|\/api\/(assets|attachments)/)

  reply = { text: '可以先比较变化前后的数值。' }
  let revised
  duringGeneration = async () => {
    revised = await teacher(space + '/materials/' + material.id, { ...material, body: '新版本' }, 'PUT')
  }
  const ask = ({ revision }) => learner(base + '/turn', { ...clock, revision, action: 'ask', text: '如何判断？' })
  await assert.rejects(ask(updated), { status: 409 })
  assert.deepEqual(calls[2].images, [picture], 'prior ink is never reattached')
  duringGeneration = null
  await assert.rejects(ask(updated), { status: 409 })
  assert.equal(calls.length, 3, 'a revised source must not be sent without approval')
  const refreshed = await learner(base + '/materials', {
    ...clock, revision: updated.revision, materials: [{ id: revised.id, revision: revised.revision }],
  }, 'PUT')
  const resumed = await ask(refreshed)
  assert.match(calls.at(-1).prompt, /新版本/)
  assert.equal(resumed.turns.length, 3)
  assert.equal(resumed.turns[1].question, guide.question)
  duringGeneration = () => teacher(space + '/members/' + student.id, {}, 'DELETE')
  await assert.rejects(ask(resumed), { status: 404 })
  await assert.rejects(learner(base + '/open', clock), { status: 404 })
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  assert.equal((await learner(base + '/open', clock)).revision, resumed.revision)
})

test('unusable AI output leaves the current question retryable and stale devices cannot overwrite the retry', async t => {
  let reply = diagnostic
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify(reply) }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/lessons/' + id
  const first = await user(path, topic)
  const base = path + '/' + first.id
  const answer = () => user(base + '/turn', { ...clock, revision: first.revision, action: 'answer', text: '零价' })
  reply = { ...guide, studentQuote: '零价', question: '' }
  await assert.rejects(answer(), { status: 502 })
  reply = { ...guide, studentQuote: '正二价' }
  await assert.rejects(answer(), { status: 502 })
  reply = { ...guide, studentQuote: '零价' }
  const retried = await answer()
  assert.equal(retried.turns.length, 2)
  await assert.rejects(answer(), { status: 409 })
  await assert.rejects(user(base, { revision: first.revision }, 'DELETE'), { status: 409 })
  await user(base, { revision: retried.revision }, 'DELETE')
  assert.deepEqual((await user(path + '/list', clock)).lessons, [])
})
