import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { retrieveMaterials } from '../server/retrieval.js'
import { bankExample } from '../shared/bankExample.js'
import { searchMaterials } from '../shared/topics.js'
import { paired } from '../fixtures/retrieval-cases.js'

test('assistant search requires topic evidence and keeps relevant notes among the results', () => {
  const search = (message) => retrieveMaterials(bankExample, { message })
  assert.deepEqual(search('请给我几道氧化还原反应的基础单选题'), [])
  assert.deepEqual(search('数学 三角函数'), [])
  assert.ok(search('请解释二次函数').some((m) => m.title === '二次函数的三种表示'))
  // The concept can be a short label embedded in a longer search from the model.
  const exam = retrieveMaterials(paired.materials, { queries: ['水蒸气液化评分标准'] })
  assert.ok(exam.some((m) => m.id === 'fogkey'))
})

test('a study guide alias also finds examples for the same topic in its own subject', () => {
  const note = {
    id: 'redox',
    title: '第 2 章学案',
    subject: '化学',
    tags: [],
    meta: { roadmap: { topic: '电子转移', aliases: ['双线桥'] } },
  }
  const example = { ...note, id: 'example', title: '第 3 题', meta: { roadmap: { topic: '电子转移' } } }
  const materials = [note, example, { ...example, id: 'other', subject: '物理' }]
  const matches = retrieveMaterials(materials, { message: '我记不清双线桥怎么画了' })
  assert.deepEqual(matches.map((m) => m.id), [note.id, example.id])
  assert.deepEqual(searchMaterials(materials, '双线桥'), [note, example])
  assert.equal(searchMaterials([{ ...example, body: '$SO_{2}$' }], 'SO₂').length, 1)
  const ambiguous = { ...note, id: 'diagram', meta: { roadmap: { topic: '示意图', aliases: ['双线桥'] } } }
  assert.deepEqual(searchMaterials([...materials, ambiguous], '双线桥'), [note, ambiguous])
})

test('assistant recommendations only use supplied sources and start a practice on explicit request', async (t) => {
  const calls = []
  let result
  const { client } = await setup(t, () => ({
    ask: (id, input) => {
      calls.push({ data: JSON.parse(input.prompt), images: input.images })
      return JSON.stringify(result)
    },
  }))
  const learner = client()
  const { spaces } = await learner('/me')
  const library = '/spaces/' + spaces[0].id
  const path = '/assistant/' + spaces[0].id
  const diagram = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  const { url } = await learner(library + '/assets', { dataUrl: diagram })
  const notes = await learner(library + '/materials', { title: '实验记录', blocks: [{ type: 'image', url }] })
  const related = await learner(library + '/materials', { title: '光的折射' })
  const unrelated = await learner(library + '/materials', { title: '圆柱体' })
  const upload = await learner('/attachments', { name: 'notes.md', dataUrl: 'data:text/plain;base64,eA==' })
  result = {
    reply: '可以从作图开始。',
    citations: [{ id: related.id, title: '伪造标题' }, unrelated.id],
    practice: { request: '画出折射光线', count: 3, materialIds: [unrelated.id], attachments: ['unknown'] },
  }
  const send = {
    message: '用折射来出题',
    requestId: 'start',
    search: true,
    materialIds: [notes.id],
    attachments: [upload],
  }
  const chat = await learner(path, send)
  assert.deepEqual(await learner(path, send), chat)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].data.files[0].text, 'x')
  assert.deepEqual(calls[0].images, [diagram])
  assert.equal(chat.pairs[0].retrieval.expanded, false)
  assert.deepEqual(chat.pairs[0].retrieval.sources, [{ id: related.id, title: '光的折射' }])
  assert.deepEqual(chat.pairs[0].citations, [{ id: related.id, title: '光的折射' }])
  const config = chat.pairs[0].practice
  assert.deepEqual(config.materialIds, [notes.id, related.id])
  assert.deepEqual(config.attachments, [upload])
  const study = '/study/' + spaces[0].id
  assert.deepEqual(await learner(study), [])
  result = {
    title: '画光线',
    subject: '物理',
    tags: ['折射'],
    question: { mode: 'ink', kind: '作图', prompt: '画光线', answer: '向法线靠拢' },
  }
  assert.equal((await learner(study, { config })).session.config.count, 3)
  result = { reply: '继续讨论。', practice: { count: -1, request: '再出题' }, citations: 42 }
  const followup = await learner(path, { id: chat.id, requestId: 'next', message: '圆柱体' })
  assert.equal(followup.pairs[1].reply, result.reply)
  assert.equal(followup.pairs[1].practice, undefined)
  assert.deepEqual(calls.at(-1).data.sources, [])
  assert.deepEqual(await learner(path + '/' + chat.id), followup)
  result = { reply: 'SO₂+2H₂S→3S↓+2H₂O', practice: { source: 'bank', request: '配平' } }
  const last = await learner(path, { id: chat.id, requestId: 'chemistry', message: '配平' })
  assert.equal(last.pairs[2].reply, 'SO₂+2H₂S=3S↓+2H₂O')
  assert.equal(last.pairs[2].practice, undefined)
  // A new topic is valid for generation even with no matching material or bank question.
  const topic = { subject: '音乐', topic: '转位和弦', kind: '辨析', request: '练习转位和弦' }
  result = {
    reply: '可以先比较低音。',
    citations: [related.id],
    practice: { ...topic, source: 'generate', materialIds: [notes.id] },
  }
  const next = await learner(path, { id: chat.id, requestId: 'new-topic', message: topic.request })
  assert.equal(next.pairs.at(-1).practice.topic, topic.topic)
  assert.deepEqual(next.pairs.at(-1).citations, [])
  assert.deepEqual(next.pairs.at(-1).practice.materialIds, [])
  result.practice.source = 'select'
  const select = await learner(path, { id: chat.id, requestId: 'select', message: '只从题库选转位和弦辨析题' })
  assert.equal(select.pairs.at(-1).practice, undefined)
  await learner(path + '/' + chat.id, undefined, 'DELETE')
  assert.deepEqual(await learner(path), [])
})

test('one reformulated search can recover a local source; only the final answer is saved', async (t) => {
  const calls = []
  const lookup = { searchQueries: ['瑞利散射'] }
  const replies = [lookup, lookup]
  const { client } = await setup(t, () => ({
    ask: (_, input) => {
      calls.push(JSON.parse(input.prompt))
      return JSON.stringify(replies.shift() ?? { reply: '超出了补查次数' })
    },
  }))
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const path = '/assistant/' + space
  const local = await learner('/spaces/' + space + '/materials', { title: '瑞利散射', body: '短波长的光散射更强。' })
  const other = client()
  const foreignSpace = (await other('/me')).spaces[0].id
  const hidden = await other('/spaces/' + foreignSpace + '/materials', { title: '瑞利散射' })
  const request = { message: '天空为什么是蓝色的？按课堂笔记帮我出题。', requestId: 'sky', search: true }
  await assert.rejects(learner(path, request), { status: 502 })
  assert.equal(calls.length, 2)
  assert.deepEqual(await learner(path), [])

  const refs = [local.id, hidden.id, 'invented']
  replies.push(lookup, {
    reply: '先比较不同波长的光。',
    citations: refs,
    practice: { request: '比较不同波长的光', materialIds: refs },
  })
  const chat = await learner(path, request)
  assert.deepEqual(await learner(path, request), chat)
  assert.equal(calls.length, 4)
  assert.deepEqual(calls[2].sources, [])
  assert.deepEqual(calls[3].sources.map((s) => s.id), [local.id])
  assert.ok(calls[3].sources[0].excerpt.includes(local.body))
  assert.equal(chat.pairs.length, 1)
  const [pair] = chat.pairs
  const supplied = [{ id: local.id, title: local.title }]
  assert.equal(pair.retrieval.expanded, true)
  assert.ok(pair.retrieval.queries.includes('瑞利散射'))
  assert.deepEqual(pair.retrieval.sources, supplied)
  assert.deepEqual(pair.citations, supplied)
  assert.deepEqual(pair.practice.materialIds, [local.id])

  replies.push(lookup)
  await assert.rejects(
    learner(path, { id: chat.id, requestId: 'disabled', search: false, message: '能举个例子吗？' }),
    { status: 502 }
  )
  assert.equal(calls.length, 5)
  assert.deepEqual(await learner(path + '/' + chat.id), chat)

  replies.push({
    searchQueries: ['期末评分表'],
    reply: '没有找到期末评分表，请提供原件。',
    sourceMissing: true,
    practice: { request: '练一练' },
  })
  const missing = await learner(path, { requestId: 'exam', message: '只按期末评分表出题', search: true })
  assert.equal(calls.length, 6)
  assert.equal(missing.pairs[0].practice, undefined)
  assert.deepEqual(missing.pairs[0].retrieval.sources, [])
})

test(
  'learning context respects user, scope changes and membership revocation during a reply',
  { timeout: 5000 },
  async (t) => {
    const calls = []
    const started = Promise.withResolvers(),
      finish = Promise.withResolvers()
    const { client } = await setup(t, () => ({
      ask: async (id, input) => {
        const data = JSON.parse(input.prompt)
        calls.push(data)
        if (data.message === '慢请求') {
          started.resolve()
          await finish.promise
          return JSON.stringify({ searchQueries: ['字母'] })
        }
        return JSON.stringify({ reply: '回答' })
      },
    }))
    const owner = client(),
      reader = client()
    await owner('/register', { username: 'owner', password: 'test-pass' })
    const { user, spaces } = await reader('/register', { username: 'reader', password: 'test-pass' })
    const shared = (await owner('/spaces', { name: '课程' })).id
    const library = '/spaces/' + shared
    await reader('/join', await owner(library + '/invite', { role: 'viewer' }))
    const question = { mode: 'single', kind: '单选题', prompt: '字母', options: ['甲', '乙'], answer: 'A' }
    const material = await owner(library + '/materials', { title: '班级题', tags: ['字母'], question })
    const personal = await reader('/spaces/' + spaces[0].id + '/materials', {
      title: '个人题',
      tags: ['字母'],
      question,
    })
    async function answer(student, material, answer) {
      const { item } = await student('/study/' + material.spaceId, { materialId: material.id, config: { count: 1 } })
      const path = '/items/' + item.id
      const { revision } = await student(path, { revision: 0, saveId: 'one', state: { ...item.state, answer } }, 'PUT')
      await student(path + '/grade', { revision, local: true })
    }
    await answer(reader, personal, 'A')
    await answer(reader, material, 'B')
    await answer(owner, material, 'A')
    const room = '/assistant/' + shared
    const { id } = await reader(room, { message: '复习什么？', requestId: 'all', scope: 'all' })
    const learning = calls.at(-1).learning
    assert.equal(learning.totals.submitted, 2)
    assert.equal(learning.roadmap[0].status, 'review')
    assert.deepEqual(await owner(room), [])
    await assert.rejects(owner(room + '/' + id), { status: 404 })
    await assert.rejects(reader(room, { id, message: '资料', requestId: 'extra', materialIds: [personal.id] }), {
      status: 400,
    })
    await reader(room, { id, requestId: 'space', scope: 'space', message: '最近的错题？' })
    assert.equal(calls.at(-1).learning.totals.submitted, 1)
    assert.equal(calls.at(-1).history.length, 0)
    // Omitting scope on a follow-up must not reattach records or earlier replies based on them.
    await reader(room, { id, requestId: 'none', message: '解释概念' })
    assert.equal(calls.at(-1).learning, null)
    assert.equal(calls.at(-1).history.length, 0)
    const delayed = reader(room, { id, requestId: 'slow', scope: 'all', search: true, message: '慢请求' })
    await started.promise
    const beforeRevocation = calls.length
    await assert.rejects(reader(room, { id, requestId: 'another', message: '追问' }), { status: 409 })
    await owner(library + '/members/' + user.id, undefined, 'DELETE')
    finish.resolve()
    await assert.rejects(delayed, { status: 404 })
    assert.equal(calls.length, beforeRevocation)
    await assert.rejects(reader(room + '/' + id), { status: 404 })
    await reader('/assistant/' + spaces[0].id, { message: '复习什么？', requestId: 'all', scope: 'all' })
    assert.deepEqual(
      calls.at(-1).learning.recent.map((r) => r.title),
      ['个人题']
    )
  }
)
