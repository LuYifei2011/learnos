import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const picture = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const fact = { kind: 'basic', subject: '物理', topic: '速度', front: '速度的国际单位是什么？', back: '米每秒' }
const formula = { ...fact, kind: 'formula', front: '平均速度 $v={{空}}$', back: '$s/t$' }

test('card generation uses only selected sources and discards a stale draft after a material edit', async t => {
  const calls = []
  let duringGeneration
  const { client } = await setup(t, () => ({
    async ask(_, input) {
      calls.push(input)
      await duringGeneration?.()
      return JSON.stringify({ cards: [fact] })
    },
  }))
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  const me = await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const space = '/spaces/' + id, path = '/cards/' + id
  const elsewhere = await learner('/spaces/' + me.spaces[0].id + '/materials', { title: '个人资料' })
  const { url } = await teacher(space + '/assets', { dataUrl: picture })
  const source = await teacher(space + '/materials', {
    title: '运动', body: '位移随时间的变化', blocks: [{ type: 'image', url }],
    question: { kind: '简答', mode: 'text', prompt: '解释斜率', answer: '速度', solution: '取纵横坐标差之比。' },
  })
  await teacher(space + '/materials', { title: '未选资料', body: '速度的其他定义' })
  const note = await learner('/attachments', {
    name: '私人文件名.md', dataUrl: 'data:text/plain;base64,' + Buffer.from('注意国际单位制').toString('base64'),
  })
  const input = { materials: [{ id: source.id, revision: source.revision }], attachments: [note] }
  await assert.rejects(learner(path + '/generate', input), { status: 404 })
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  await assert.rejects(learner(path + '/generate', { materials: [elsewhere] }), { status: 409 })
  await assert.rejects(teacher(path + '/generate', input), { status: 404 })
  await learner(path, { card: { ...fact, back: '个人记忆口诀' } })
  const { cards } = await learner(path + '/generate', input)
  assert.equal(calls.length, 1)
  const { prompt, images } = calls[0]
  assert.deepEqual(images, [picture])
  assert.match(prompt, /位移随时间的变化/)
  assert.match(prompt, /取纵横坐标差之比/)
  assert.match(prompt, /注意国际单位制/)
  assert.doesNotMatch(prompt, /未选资料|个人记忆口诀|私人文件名/)
  for (const reference of [source.id, note.id, url]) assert.ok(!prompt.includes(reference))
  assert.equal(cards[0].back, fact.back)
  assert.equal((await teacher(path + '/batch', { cards: [fact] })).saved, 1)
  duringGeneration = () => teacher(space + '/materials/' + source.id, { ...source, body: '新版本' }, 'PUT')
  await assert.rejects(learner(path + '/generate', input), { status: 409 })
  await assert.rejects(learner(path + '/generate', input), { status: 409 })
  assert.equal(calls.length, 2, 'a stale selection must be rejected before sending the revised content')
  duringGeneration = () => teacher(space + '/members/' + me.user.id, undefined, 'DELETE')
  await assert.rejects(learner(path + '/generate', { topic: '速度' }), { status: 404 })
})

test('only usable drafts within the requested scope are returned and nothing is saved until approval', async t => {
  const invalid = [
    { ...fact, back: '[参考资料](/api/attachments/fake)' },
    { ...formula, front: '$v=s/t$' },
    { ...fact, front: '单位是{{空}}' },
  ]
  let reply = invalid
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ cards: reply }) }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const path = '/cards/' + id
  const input = { subject: '物理', topic: '平均速度', count: 2, kind: 'auto' }
  await assert.rejects(learner(path + '/generate', input), { status: 502 })
  reply = [...invalid, { ...fact, subject: '数学', id: 'fake', rating: 'good' }, formula, { ...fact, front: '额外问题' }]
  const { cards } = await learner(path + '/generate', input)
  assert.deepEqual(cards.map(c => c.front), [fact.front, formula.front])
  assert.equal(cards[0].subject, '物理')
  assert.equal(cards[0].topic, '平均速度')
  assert.equal(cards[0].id, undefined)
  assert.equal(cards[0].rating, undefined)
  assert.deepEqual((await learner(path + '/list', clock)).cards, [])
  await learner(path + '/batch', { cards: [{ ...cards[1], back: '$Δx/Δt$' }] })
  assert.deepEqual((await learner(path + '/list', clock)).cards.map(c => c.back), ['$Δx/Δt$'])
})

test('automatic batches omit numeric targets, allow uneven coverage and cap the returned drafts', async t => {
  const calls = []
  const topics = Array.from({ length: 51 }, (_, i) => '考点' + i)
  const rows = topics.map(topic => ({ ...fact, topic, front: topic + '的问题' }))
  let reply = [fact, formula]
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      calls.push(JSON.parse(prompt))
      return JSON.stringify({ cards: reply })
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const generate = input => user('/cards/' + id + '/generate', { subject: '物理', ...input })
  assert.equal((await generate({ topic: '速度' })).cards.length, 2)
  reply = [...rows.slice(0, 7), { ...rows[0], front: '补充问题' }]
  const mixed = await generate({ topics: topics.slice(0, 7) })
  assert.deepEqual(mixed.cards.map(c => c.topic), [...topics.slice(0, 7), topics[0]])
  reply = rows.toReversed()
  const large = await generate({ topics })
  assert.deepEqual(calls.at(-1).topics, topics.slice(0, 50))
  assert.deepEqual(large.cards.map(c => c.topic), topics.slice(0, 50))
  assert.equal((await generate({ request: '整理笔记' })).cards.length, 50)
  assert.equal(calls.length, 4)
  for (const prompt of calls) {
    assert.equal(prompt.count, undefined)
    assert.equal(prompt.topicCounts, undefined)
  }
})

test('large batches balance selected topics, reject unrelated drafts and save up to 50 cards once', async t => {
  const calls = []
  const rows = (topic, count) => Array.from({ length: count }, (_, i) =>
    ({ ...fact, topic, front: topic + '第 ' + (i + 1) + ' 个问题' }))
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      calls.push(JSON.parse(prompt))
      return JSON.stringify({ cards: [
        fact, ...rows('速率', 50), ...rows('加速度', 18), ...rows('位移', 18), ...rows('时间', 18),
      ] })
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/cards/' + id
  await user('/spaces/' + id + '/materials', {
    title: '没有选择的资料', subject: '物理', meta: { roadmap: { topic: '加速度', aliases: ['速度变化率'] } },
  })
  const input = { subject: '物理', topics: ['速度变化率', '位移', '时间'], count: 50 }
  const generate = patch => user(path + '/generate', { ...input, ...patch })
  for (const patch of [{ count: 51 }, { count: null }, { count: 0 }, { subject: '' },
    { topics: ['速度', ''] }, { topics: ['位移', '很'.repeat(201)] },
    { topics: Array.from({ length: 257 }, (_, n) => '知识点' + n) }])
    await assert.rejects(generate(patch), { status: 400 })
  assert.equal(calls.length, 0)
  const { cards } = await generate({})
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].topics, input.topics)
  assert.deepEqual(calls[0].topicCounts, [17, 17, 16])
  assert.deepEqual(calls[0].materials, [])
  assert.equal(cards.length, 50)
  assert.deepEqual(cards.slice(0, 3).map(c => c.topic), input.topics)
  assert.deepEqual(input.topics.map(t => cards.filter(c => c.topic === t).length), [17, 17, 16])
  assert.deepEqual(await user(path + '/batch', { cards }), { saved: 50, skipped: 0 })
  await assert.rejects(user(path + '/batch', { cards: [...cards, fact] }), { status: 400 })
  assert.equal((await user(path + '/list', clock)).cards.length, 50)

  const topics = ['速度变化率', '加速度', '位移']
  const short = await generate({ count: 2, topics })
  assert.deepEqual(calls.at(-1).topics, ['速度变化率'], 'merging aliases must not include the third topic')
  assert.deepEqual(short.cards.map(c => c.topic), ['速度变化率', '速度变化率'])
  const refined = await generate({ count: 1, topics, refine: true, request: '请优化这张卡片' })
  assert.deepEqual(refined.cards[0].topics, topics)
})

test('image drafts bind only to the chosen private image and preserve distinct occlusions', async t => {
  const calls = []
  const mask = { x: 0.2, y: 0.2, w: 0.3, h: 0.15 }
  const { client } = await setup(t, () => ({
    ask(_, input) {
      calls.push(input)
      const card = { kind: 'image', subject: '生物', front: '标注处是什么结构？', back: '细胞核', imageId: other.id }
      return JSON.stringify({ cards: [
        { ...card, masks: [{ ...mask, x: 0.9 }] },
        { ...card, masks: [mask] },
      ] })
    },
  }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const path = '/cards/' + id
  const chosen = await learner('/attachments', { name: '示意图.gif', dataUrl: picture })
  const other = await learner('/attachments', { name: '其他图.gif', dataUrl: picture })
  const generate = attachments => learner(path + '/generate', { kind: 'image', request: '遮住标注', attachments })
  await assert.rejects(generate([]), { status: 400 })
  await assert.rejects(generate([chosen, other]), { status: 400 })
  const { cards } = await generate([chosen])
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0].images, [picture])
  assert.equal(cards.length, 1)
  assert.equal(cards[0].imageId, chosen.id)
  assert.deepEqual(cards[0].masks, [mask])
  const second = { ...cards[0], masks: [{ ...mask, y: 0.7 }], back: '细胞膜' }
  const result = await learner(path + '/batch', { cards: [cards[0], second, cards[0]] })
  assert.deepEqual(result, { saved: 2, skipped: 1 })
})

test('approval is atomic and repeating it cannot replace an existing answer or reset its interval', async t => {
  const { client } = await setup(t)
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const path = '/cards/' + id
  const original = await learner(path, { card: fact })
  const rated = await learner(path + '/' + original.id + '/review', { ...clock, rating: 'good', revision: original.revision })
  const save = cards => learner(path + '/batch', { cards })
  await assert.rejects(save([formula, { ...fact, front: '' }]), { status: 400 })
  const batch = [formula, { ...fact, back: '不同的答案' }, { ...formula, back: '另一个公式' }]
  assert.deepEqual(await save(batch), { saved: 1, skipped: 2 })
  assert.deepEqual(await save(batch), { saved: 0, skipped: 3 })
  const { cards } = await learner(path + '/list', clock)
  assert.equal(cards.length, 2)
  const prior = cards.find(c => c.id === original.id)
  assert.equal(prior.back, fact.back)
  assert.equal(prior.revision, rated.revision)
  assert.equal(prior.dueDate, rated.dueDate)
  assert.equal(cards.find(c => c.kind === 'formula').back, formula.back)
})

test('knowledge cards include rendered images without following example paths or sending hidden block fields', async t => {
  let call
  const { client } = await setup(t, () => ({
    ask(_, input) {
      call = input
      return JSON.stringify({ cards: [fact] })
    },
  }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const base = '/spaces/' + id
  const { url } = await learner(base + '/assets', { dataUrl: picture })
  const { url: unused } = await learner(base + '/assets', {
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  })
  const example = '![示例](' + unused + ')'
  const material = await learner(base + '/materials', {
    title: '实验记录',
    body: [unused, '`' + example + '`', '~~~md\n' + example + '\n~~~'].join('\n\n'),
    blocks: [
      { type: 'markdown', text: '~~~table\n{"rows":[["![记录](' + url + ')"]]}\n~~~', extra: '不展示的备注' },
      { type: 'graph', expression: '2*x+1', extra: '不展示的属性' },
      { type: 'custom', text: '注意单位', hidden: '不展示的字段' },
    ],
    question: { kind: '简答', mode: 'text', prompt: '解释斜率', blocks: [{ type: 'math', latex: 'v=s/t', extra: unused }] },
  })
  await learner('/cards/' + id + '/generate', { materials: [{ id: material.id, revision: material.revision }] })
  assert.deepEqual(call.images, [picture])
  assert.match(call.prompt, /2\*x\+1/)
  assert.match(call.prompt, /注意单位/)
  assert.match(call.prompt, /v=s\/t/)
  assert.doesNotMatch(call.prompt, /不展示|\/api\/assets\//)
})
