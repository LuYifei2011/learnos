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

test('automatic planning chooses group sizes without a preset order and still checks scope and limits', async t => {
  const requests = []
  let groups = topics.map((topic, i) => ({ topic, count: i === 1 ? 3 : 1, goal: '检验迁移' }))
  const { user, space, study } = await fixture(t, ({ requirements }) => {
    requests.push(requirements)
    return { reply: '练习方案', practice: { plan: groups } }
  })
  const plan = patch => user('/planning/' + space, { subject, topics, ...patch })
  const automatic = await plan({ count: null })
  assert.equal(requests[0].count, null)
  assert.equal(requests[0].order, undefined)
  assert.equal(automatic.config.count, 5)
  assert.deepEqual(automatic.config.plan.map(g => g.count), [1, 3, 1])
  await assert.rejects(plan({ count: 5 }), { status: 502 }, 'manual allocation must still match')
  assert.deepEqual(requests.at(-1).order, [...topics, topics[0], topics[1]])
  await assert.rejects(plan({ count: 0 }), { status: 400 })
  await assert.rejects(user(study, { config: { ...automatic.config, count: null } }), { status: 400 })
  groups[0].count = 25
  const capped = await plan({})
  assert.equal(requests.at(-1).count, null)
  assert.equal(capped.config.count, 20)
  assert.deepEqual(capped.config.plan.map(g => g.topic), topics)
  assert.ok(capped.config.plan.every(g => g.count >= 1))
  assert.notEqual(capped.reply, automatic.reply)
  groups[0].topic = '无关'
  await assert.rejects(plan({ count: null }), { status: 502 })
  assert.deepEqual(await user(study), [])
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

test('one combined question requires every selected topic, a corresponding step and the chosen answer mode', async t => {
  const input = { source: 'generate', mix: 'combined', count: 1, kind: '单选题' }
  let reply, calls = 0
  const { user, space, study, start } = await fixture(t, ({ config, sources }) => {
    calls++
    assert.deepEqual(config.topics, topics)
    assert.deepEqual(sources.map(s => s.title), topics)
    return reply
  })
  await user('/spaces/' + space + '/import', { items: topics.map(title => ({ title, subject, tags: [title], body: title })) })
  for (const patch of [{ count: 2 }, { source: 'bank' }, { kind: '填空题' }, { topics: [topics[0]] },
    { topics: undefined }, { topics: [...topics, '甲', '乙', '丙'] }])
    await assert.rejects(start({ ...input, ...patch }), { status: 400 })
  assert.equal(calls, 0)
  const valid = {
    ...exercise('图像与横轴', [topics[0], topics[2], topics[1]]),
    topicUses: ['读出图像交点', '判断根的个数', '令函数值为零'],
    question: { ...question, solution: '令函数值为零，根据判别式判断交点个数。' },
  }
  for (const patch of [{ tags: topics.slice(0, 2) }, { tags: [topics[0], topics[1], '其他'] },
    { topicUses: ['判断', '', '计算'] }, { topicUses: undefined }, { question }]) {
    reply = { ...valid, ...patch }
    await assert.rejects(start(input), { status: 502 })
  }
  reply = { ...valid, question: { ...valid.question, kind: '解答题' } }
  await assert.rejects(start({ ...input, kind: '解答题' }), { status: 502 })
  assert.deepEqual(await user(study), [])
  reply = valid
  const { item, session } = await start(input)
  assert.deepEqual(item.tags, topics)
  assert.deepEqual(item.rubric.map(r => r.criterion), ['读出图像交点', '令函数值为零', '判断根的个数'])
  assert.equal(session.items.length, 1)
  await submit(user, item, 'B')
  const { nodes } = await user('/roadmap/' + space)
  assert.deepEqual(topics.map(topic => nodes.find(n => n.topic === topic).status), ['verify', 'verify', 'verify'])
})

test('a planned combined written question keeps one response, graded by steps, and an unanswered worksheet earns no credit', async t => {
  const kind = '解答题'
  const { user, space, start } = await fixture(t, ({ requirements, slots }) => {
    if (requirements) return { reply: '一道综合题', practice: { plan: [{ topic: topics[0], kind, count: 1, goal: '综合判断' }] } }
    assert.equal(slots.length, 1)
    return { items: [{
      subject, tags: topics, title: '函数的零点',
      parts: topics.map(topic => ({ prompt: '分析' + topic, steps: [{ topic, criterion: '正确推导', marks: 2 }] })),
      question: { kind, mode: 'text', prompt: '已知函数图像。', answer: '两个', solution: '判别式为正。' },
    }] }
  })
  const { config } = await user('/planning/' + space, { subject, topics, mix: 'combined', count: 1, kind })
  await assert.rejects(start({ ...config, plan: [{ ...config.plan[0], kind: '单选题' }] }), { status: 400 })
  const { session, item } = await start(config)
  assert.equal(item.question.requiresReasoning, true)
  assert.equal(session.items.length, 1)
  await user('/practice/' + session.id + '/submit', { revisions: [item.revision] })
  const { nodes } = await user('/roadmap/' + space)
  assert.ok(nodes.every(n => n.status === 'unseen'))
  assert.ok(!nodes.some(n => n.evidence.some(e => e.combined)))
})

test('smart mixing freezes natural groups, accepts a standalone question, and respects manual totals', async t => {
  const all = Array.from({ length: 10 }, (_, i) => '考点' + (i + 1))
  const points = [[1, 5], [2, 4, 8], [6, 7, 9, 10], [3]]
  let grouping = points
  const plans = []
  const { start, next, user, study } = await fixture(t, data => {
    if (!data.config) {
      plans.push(data)
      return grouping ? { groups: grouping.map(points => ({ points, kind: '单选题', goal: '检验迁移' })) } : { infeasible: true }
    }
    const { config, slots, questionNumber } = data
    const make = ({ topic, topics, number }) => {
      assert.equal(topic, topics[0])
      const title = '综合判断' + number
      return { ...exercise(title, topics), topicUses: topics.map(t => '根据' + t + '作答'),
        question: { ...question, prompt: title, solution: '推理过程' } }
    }
    return slots ? { items: slots.map(make) } : make({ ...config, number: questionNumber })
  })
  const config = { topics: all, source: 'generate', mix: 'smart', count: null, topicGroups: [{ topic: '外部' }] }
  await assert.rejects(start({ ...config, count: 3 }), { status: 502 })
  grouping = [[1, 2], [3]]
  await assert.rejects(start(config), { status: 502 })
  grouping = null
  await assert.rejects(start({ ...config, count: 1 }), { status: 422 })
  assert.equal((await user(study)).length, 0)
  grouping = points
  const { session } = await start(config)
  assert.equal(plans.at(-1).count, null)
  assert.equal(session.config.count, 4)
  grouping = null
  let view
  for (let n = 1; n < 4; n++) view = await next(session, n)
  assert.deepEqual(view.session.items.map(i => i.tags), points.map(p => p.map(i => all[i - 1])))
  assert.equal(plans.length, 4)
  grouping = points
  const sheet = await start({ ...config, worksheet: true, count: 4 })
  const reopened = await user('/practice/' + sheet.session.id)
  assert.deepEqual(reopened.session.items.map(i => i.tags.length), [2, 3, 4, 1])
  assert.equal(plans.at(-1).count, 4)
})

test('deep smart planning preserves the exact per-question scope and rejects missing or invented associations', async t => {
  let related = [topics[2]]
  const { user, space, start } = await fixture(t, ({ requirements, slots }) => {
    if (requirements) {
      assert.equal(requirements.order, undefined)
      return { reply: '先综合，再单考', practice: { plan: [topics[0], topics[1]].map((topic, i) => ({
        count: 1, topic, related: i ? [] : related, kind: '单选题', goal: '判断图像特征',
      })) } }
    }
    return { items: slots.map(({ topics, number }) => ({
      ...exercise('判断' + number, topics), topicUses: topics.map(t => '分析' + t + '的性质'),
      question: { ...question, prompt: '判断' + number, solution: '图像与横轴相交。' },
    })) }
  })
  const plan = () => user('/planning/' + space, { subject, topics, mix: 'smart', count: 2 })
  const proposal = await plan()
  assert.deepEqual(proposal.config.plan[0].related, related)
  const { session } = await start(proposal.config)
  const view = await user('/practice/' + session.id)
  assert.deepEqual(view.session.items.map(i => i.tags), [[topics[0], topics[2]], [topics[1]]])
  for (related of [[], [topics[0], topics[2]], ['外部', topics[2]]]) await assert.rejects(plan(), { status: 502 })
})
