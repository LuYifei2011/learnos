import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const subject = '数学'
const topics = ['二次函数', '一元二次方程', '根的判别式']
const question = { prompt: '选出正确结果', kind: '单选题', mode: 'single', options: ['1', '2'], answer: 'A' }
function exercise(title, tags, course = subject) {
  return { subject: course, type: '练习题', title, tags, question: { ...question, prompt: title } }
}

async function fixture(t, respond) {
  const { client } = await setup(t, () => ({
    ask: (_, { prompt }) => JSON.stringify(respond(JSON.parse(prompt))),
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const study = '/study/' + space
  const start = config => user(study, { config: { subject, topics, ...config } })
  const next = (session, position) => user('/practice/' + session.id + '/open', { position })
  return { user, space, study, start, next }
}

async function submit(user, item, answer) {
  const path = '/items/' + item.id
  const { revision } = await user(path, {
    revision: 0, saveId: 'answer', state: { ...item.state, answer },
  }, 'PUT')
  await user(path + '/grade', { revision, local: true })
}

test('mixed bank and AI selection use a subject-scoped union, prioritize overlap and never repeat a question', async t => {
  const offered = []
  const { user, space, start, next } = await fixture(t, ({ choices }) => {
    offered.push(choices.map(m => m.title))
    return { id: choices[0].id }
  })
  await user('/spaces/' + space + '/import', { items: [
    exercise('单项', [topics[0]]),
    exercise('综合', topics.slice(0, 2)),
    exercise('次标签命中', ['其他', topics[2]]),
    exercise('同名异科', topics, '物理'),
    exercise('无关', ['分式']),
  ] })
  for (const source of ['select', 'bank']) {
    const { session, item } = await start({ source, mix: 'integrated', count: 3 })
    assert.equal(item.title, '综合')
    await next(session, 1)
    const last = await next(session, 2)
    assert.deepEqual(last.session.items.map(i => i.title).sort(), ['单项', '综合', '次标签命中'].sort())
  }
  assert.deepEqual(offered[0], ['综合'])
  const primary = await start({ source: 'bank', primaryOnly: true, topics: ['分式', topics[2]] })
  assert.equal(primary.item.title, '无关')
  await assert.rejects(next(primary.session, 1), { status: 400 })
})

test('weak priority uses personal roadmap evidence and preserves the chosen order after reopening', async t => {
  const { user, space, start, next } = await fixture(t, ({ config, questionNumber }) =>
    exercise(config.topic + questionNumber, [config.topic]))
  await user('/spaces/' + space + '/import', { items: [
    { ...exercise('易错题', [topics[2]]), meta: { roadmap: { topic: topics[2], aliases: ['判别式'] } } },
    exercise('验证题', [topics[1]]),
  ] })
  for (const [topic, answer] of [[topics[2], 'B'], [topics[1], 'A']]) {
    const { item } = await start({ topics: undefined, topic, count: 1 })
    await submit(user, item, answer)
  }
  const input = { source: 'generate', topics: [topics[0], topics[1], '判别式'], count: 10 }
  const { session, item } = await start({ ...input, mix: 'weak', topicOrder: [0] })
  assert.equal(item.tags[0], '判别式')
  await submit(user, item, 'A')
  let current = session
  for (let i = 1; i < 10; i++) current = (await next(session, i)).session
  const counts = input.topics.map(t => current.items.filter(i => i.tags[0] === t).length)
  assert.ok(counts[2] > counts[1] && counts[1] > counts[0] && counts[0] > 0)
  const balanced = await start(input)
  const names = [balanced.item.tags[0]]
  for (let i = 1; i < 10; i++) names.push((await next(balanced.session, i)).item.tags[0])
  assert.deepEqual(input.topics.map(t => names.filter(name => name === t).length), [4, 3, 3])
  for (const patch of [{ subject: '' }, { topic: '单选' }, { adaptive: true }, { topics: ['判别式', topics[2]] },
    { mix: 'other' }, { topics: [topics[0], '   '] }]) {
    await assert.rejects(start({ ...input, ...patch }), { status: 400 })
  }
})

test('integrated generation rejects missing links, preserves progress and credits only the actual main topic', async t => {
  let valid = false
  const { user, space, start, next, study } = await fixture(t, ({ config }) =>
    exercise(config.topic, [config.topic, valid ? topics[2] : '无关']))
  const input = { source: 'generate', mix: 'integrated', count: 2 }
  await assert.rejects(start(input), { status: 502 })
  assert.deepEqual(await user(study), [])
  valid = true
  const { item, session } = await start(input)
  assert.deepEqual(item.tags, [topics[0], topics[2]])
  await submit(user, item, 'A')
  const { nodes } = await user('/roadmap/' + space)
  assert.deepEqual(nodes.map(n => n.topic), [topics[0]])
  valid = false
  await assert.rejects(next(session, 1), { status: 502 })
  valid = true
  const second = await next(session, 1)
  assert.deepEqual(second.item.tags, [topics[1], topics[2]])
  assert.equal(second.session.items[0].result.correct, true)
})

test('both direct and planned worksheets enforce selected topics and integrated tags across batches', async t => {
  let bad = false
  const { user, space, start } = await fixture(t, ({ requirements, slots }) => {
    if (requirements) return { reply: '分组出题', practice: { plan: topics.map(topic =>
      ({ topic: bad ? '无关' : topic, count: 2, goal: '联系其他考点' })) } }
    return { items: slots.map(({ topic, number }) =>
      exercise(topic + number, bad ? [topic] : [topic, topics.find(t => t !== topic)])) }
  })
  const input = { subject, topics, source: 'generate', mix: 'integrated', count: 6, worksheet: true }
  const plan = () => user('/planning/' + space, input)
  bad = true
  await assert.rejects(start(input), { status: 502 })
  await assert.rejects(plan(), { status: 502 })
  bad = false
  const { config } = await plan()
  for (const settings of [input, config]) {
    const { session } = await start(settings)
    const result = await user('/practice/' + session.id)
    const items = result.session.items
    assert.deepEqual(items.map(i => i.tags[0]), settings.plan ? topics.flatMap(t => [t, t]) : topics.concat(topics))
    assert.ok(items.every(i => i.tags.length === 2))
  }
})
