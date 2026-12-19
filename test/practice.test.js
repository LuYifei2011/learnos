import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setup, withBank } from '../fixtures/server.js'
import { grade } from '../server/tutor.js'
import { pendingMistakes } from '../shared/study.js'

test('a first example keeps personal progress without importing material or needing AI', async t => {
  const { client } = await setup(t)
  const learner = client()
  const { spaces } = await learner('/me')
  const space = spaces[0].id
  const { item, session } = await learner('/study/' + space + '/example', {})
  const path = '/items/' + item.id
  const saved = await learner(path, {
    revision: item.revision, saveId: 'sample', events: [],
    state: { ...item.state, answer: 'A' },
  }, 'PUT')
  await learner(path + '/grade', { revision: saved.revision, local: session.config.localGrading })
  assert.equal((await learner('/practice/' + session.id)).item.result.correct, false)
  assert.deepEqual(await learner('/spaces/' + space + '/materials'), [])
})

const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function drawing(text) {
  return { id: randomUUID(), data: Buffer.from(text).toString('base64'), width: 500, height: 136, left: 0, top: 0 }
}

test('editable drawings follow the latest page edit and survive conflict recovery separately from replay', async t => {
  const { client } = await setup(t)
  const learner = client()
  const study = '/study/' + (await learner('/me')).spaces[0].id
  const { item, session } = await learner(study + '/example', {})
  const path = '/items/' + item.id
  const read = async () => (await learner('/practice/' + session.id)).item
  const save = body => learner(path, { state: item.state, ...body }, 'PUT')
  const draft = { ...drawing('draft'), left: -12 }
  const question = drawing('question')
  const drawings = { 'draft/1': draft, 'question/1': question }
  const clip = {
    rule: 'evenodd', bounds: [1, 1, 20, 15],
    path: [['M', 1, 1], ['L', 20, 1], ['Q', 20, 10, 12, 12], ['C', 11, 15, 1, 13, 1, 8], ['Z']],
  }
  const stroke = {
    type: 'stroke', layer: 'draft', tool: 'pen', page: 1, at: 1, clip,
    width: 500, height: 136, size: 2, color: '#000000', points: [[10, 10, 0.7, 0]],
    native: { id: draft.id, count: 1 },
  }
  const events = [stroke, { ...stroke, layer: 'question',
    native: { id: question.id, count: 1, width: question.width, height: question.height } },
    { type: 'page', layer: 'draft', page: 1, at: 2 }]
  const initial = { saveId: 'draw', revision: 0, events, drawings }
  for (const invalid of [question, { ...draft, data: 'bad!' }, { ...draft, width: 0 }]) {
    await assert.rejects(save({ ...initial, drawings: { 'draft/1': invalid } }), { status: 400 })
  }
  await save(initial)
  await save(initial)
  assert.deepEqual((await read()).events, events)
  assert.deepEqual((await read()).drawings, drawings)
  assert.ok(!JSON.stringify(await learner(study)).includes(draft.data))

  const undo = { type: 'undo', layer: 'draft', page: 1, at: 3 }
  const edit = { saveId: 'edit', revision: 1, events: [undo] }
  await assert.rejects(save({ ...edit, events: [stroke, undo], drawings: { 'draft/1': draft } }), { status: 400 })
  await assert.rejects(save({ ...edit, drawings: { 'blank/1': null } }), { status: 400 })
  await assert.rejects(save({ ...edit, events: [{ ...stroke, clip: { ...clip, path: [['M', 2, 3], ['Q', 1]] } }] }),
    { status: 400 })
  await save(edit)
  assert.deepEqual((await read()).drawings, { 'question/1': question })

  const recovery = { state: item.state, events, drawings, timeline: [] }
  const recovered = await learner(path + '/retry', { recovery })
  assert.deepEqual(recovered.item.drawings, drawings)
  assert.deepEqual(recovered.item.events, events)
  assert.equal((await learner(path + '/retry', {})).item.drawings, undefined)
  await save({ revision: 2, saveId: 'forget', drawings: { 'question/1': null } })
  assert.equal((await read()).drawings, undefined)
  assert.deepEqual((await read()).events, [...events, undo])
})

test('retrying selected attempts preserves question snapshots in order with fresh, local grading', async t => {
  let calls = 0
  const { client } = await setup(t, () => ({
    ask() {
      calls++
      return JSON.stringify({
        subject: '英语', tags: ['问路'], title: '翻译',
        question: { kind: '中译英', mode: 'text', prompt: '车站在哪里？', answer: 'Where is the station?' },
      })
    },
  }))
  const learner = client()
  const study = '/study/' + (await learner('/me')).spaces[0].id
  const { item: example } = await learner(study + '/example', {})
  const examplePath = '/items/' + example.id
  const wrong = await learner(examplePath, {
    revision: 0, saveId: 'wrong', state: { ...example.state, answer: 'A' },
  }, 'PUT')
  await learner(examplePath + '/grade', { revision: wrong.revision, local: true })
  const upload = await learner('/attachments', { name: '参考.png', dataUrl: picture })
  const { item: original } = await learner(study, {
    config: { source: 'generate', topic: '问路', adaptive: true, attachments: [upload], target: 45 },
  })
  const path = '/items/' + original.id
  const { revision } = await learner(path, {
    revision: 0, saveId: 'answer', state: { ...original.state, answer: 'Station?', elapsed: 1000, flag: true },
  }, 'PUT')
  await learner(path + '/grade', { revision, local: true })

  const { session, item } = await learner(study + '/retry', { itemIds: [original.id, example.id] })
  assert.equal(session.config.retry, true)
  assert.equal(session.config.localGrading, true)
  assert.equal(session.config.subject, '')
  assert.equal(session.config.topic, '')
  assert.deepEqual(session.config.attachments, [])
  assert.deepEqual(session.items.map(i => i.title), ['翻译', example.title])
  assert.notEqual(item.id, original.id)
  assert.deepEqual(item.question, original.question)
  assert.deepEqual(item.state, original.state)
  assert.equal(item.path, undefined)
  assert.equal(item.result, null)
  assert.deepEqual(item.timeline.map(entry => entry.type), ['start'])
  const graded = await learner('/items/' + item.id + '/grade', { revision: 0 })
  assert.equal(graded.item.canSelfAssess, true)
  const second = await learner('/practice/' + session.id + '/open', { position: 1 })
  assert.deepEqual(second.item.question, example.question)
  const pending = async () => {
    const records = (await learner(study)).flatMap(s => s.items.map(i => ({ ...i, session: s })))
    return [...pendingMistakes(records)].map(i => i.id)
  }
  assert.deepEqual(await pending(), [example.id])
  const retryPath = '/items/' + second.item.id
  const corrected = await learner(retryPath, {
    revision: 0, saveId: 'corrected', state: { ...second.item.state, answer: 'B' },
  }, 'PUT')
  await learner(retryPath + '/grade', { revision: corrected.revision })
  assert.deepEqual(await pending(), [])
  assert.equal(calls, 1)
})

test('retry rejects a mixed selection without copying another learner, space or ungraded attempt', async t => {
  const { client } = await setup(t)
  const owner = client(), student = client()
  await owner('/register', { username: 'teacher', password: 'test-pass' })
  const { spaces } = await student('/register', { username: 'student', password: 'test-pass' })
  const { id } = await owner('/spaces', { name: '班级' })
  await student('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const study = '/study/' + id
  async function example(call, base) {
    const { item } = await call(base + '/example', {})
    await call('/items/' + item.id + '/grade', { revision: 0, local: true })
    return item.id
  }
  const mine = await example(student, study)
  const theirs = await example(owner, study)
  const privateId = await example(student, '/study/' + spaces[0].id)
  const unfinished = await student(study + '/example', {})
  const before = await student(study)
  const retry = other => student(study + '/retry', { itemIds: [mine, other] })
  await assert.rejects(retry(theirs), { status: 404 })
  await assert.rejects(retry(privateId), { status: 404 })
  await assert.rejects(retry(unfinished.item.id), { status: 400 })
  await assert.rejects(retry(mine), { status: 400 })
  assert.deepEqual(await student(study), before)
})

test('per-question generation retries an entire set as one question with the same reference image', async t => {
  const topic = '双线桥与电子转移'
  const item = {
    title: '电子转移数', subject: '高中化学', tags: [topic],
    question: { kind: '填空与计算', mode: 'blanks', level: '基础到中等',
      prompt: '1 mol 铁由 0 价升至 +3 价，失去 ___ mol 电子。', answer: ['3'] },
  }
  const batch = { items: [{ ...item, title: '整组中的第一题' }, { ...item, title: '整组中的第二题' }] }
  const invalid = { ...item, question: { ...item.question, answer: { privateMarker: 'model-output-must-stay-private' } } }
  const replies = [batch, { items: [item] }, batch, invalid]
  const requests = []
  const { client } = await setup(t, () => ({
    ask: (_, input) => {
      requests.push({ data: JSON.parse(input.prompt), images: input.images })
      return JSON.stringify(replies.shift())
    },
  }))
  const learner = client()
  const study = '/study/' + (await learner('/me')).spaces[0].id
  const upload = await learner('/attachments', { name: '练习参考.png', dataUrl: picture })
  const config = {
    source: 'generate', subject: '高中化学', topic, level: '基础到中等', kind: '填空与计算',
    count: 5, request: '参考图片出五道新题，前两题练常规双线桥。', attachments: [upload],
  }
  const start = () => learner(study, { config })
  const { session } = await start()
  assert.deepEqual(session.items.map(q => q.title), ['电子转移数'])
  assert.equal(session.config.count, 5)
  assert.equal(requests.length, 2)
  for (const { data, images } of requests) {
    assert.equal(data.questionNumber, 1)
    assert.equal(data.config.request, config.request)
    assert.deepEqual(data.files.map(f => f.id), [upload.id])
    assert.deepEqual(images, [picture])
  }

  await assert.rejects(start(), e => {
    assert.equal(e.status, 502)
    assert.match(e.message, /question\.answer|答案|填空/)
    assert.doesNotMatch(e.message, /model-output-must-stay-private/)
    return true
  })
  assert.equal(requests.length, 4)
  assert.deepEqual(await learner(study), [session])
})

test('a correct choice with invalid working feeds review into the next AI exercise', async t => {
  const first = {
    title: '平方', subject: '数学', tags: ['乘方'],
    question: { kind: '单选题', mode: 'single', prompt: '$(-1)^2=$', options: ['-1', '1'], answer: 'B' },
  }
  const next = {
    title: '辨析', subject: '数学', tags: ['乘方'],
    question: { kind: '辨析题', mode: 'text', prompt: '区分 $-1^2$ 和 $(-1)^2$。', answer: '前者为 -1，后者为 1。' },
  }
  const replies = [
    JSON.stringify(first), '先确定底数。',
    JSON.stringify({
      correct: true, reasoningValid: false, mastery: 'mastered', feedback: '草稿中弄错了符号。',
      work: ['$(-1)^2=(-1)(-1)=1$', { type: 'graph', expression: 'x^2' }],
    }),
    '{"title":', '{}', JSON.stringify(next),
  ]
  const requests = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: (id, input) => {
      requests.push(input)
      return replies.shift()
    },
  }))
  const learner = client()
  const { spaces } = await withBank(learner)
  const { session, item } = await learner('/study/' + spaces[0].id, {
    config: { source: 'generate', request: '练习负数乘方', count: 2, target: 60 },
  })
  const path = '/items/' + item.id
  const stroke = {
    type: 'stroke', layer: 'draft', tool: 'pen', page: 1, at: Date.now(),
    width: 100, height: 50, size: 2, color: '#000000', points: [[0.2, 0.3, 0.7, 0]],
  }
  const save = {
    revision: item.revision, saveId: 'one', events: [stroke],
    state: { ...item.state, answer: 'B', elapsed: 72000, paused: true },
  }
  await assert.rejects(learner(path, {
    ...save, timeline: [{ type: 'grade', at: Date.now(), result: { mastery: 'mastered' } }],
  }, 'PUT'), { status: 400 })
  await learner(path, save, 'PUT')
  await learner(path, save, 'PUT')
  const study = '/practice/' + session.id
  const restored = (await learner(study)).item
  assert.deepEqual(restored.events, [stroke])
  assert.equal(restored.state.paused, true)
  await learner(path + '/chat', { message: '先看什么？', requestId: 'hint' })
  const graded = await learner(path + '/grade', {
    revision: restored.revision, captures: [{ layer: 'draft', url: picture }],
  })
  assert.equal(graded.item.result.correct, true)
  assert.equal(graded.item.result.mastery, 'review')
  assert.equal(graded.item.canSelfAssess, false)
  const review = (await learner(study)).item
  assert.equal(review.result.work[0].text, '$(-1)^2=(-1)(-1)=1$')
  assert.equal(review.result.work[1].expression, 'x^2')
  assert.deepEqual(review.events, [stroke])
  const evidence = JSON.parse(requests[2].prompt)
  assert.equal(evidence.chat[0].reply, '先确定底数。')
  assert.deepEqual(evidence.speed, { targetSeconds: 60, elapsedSeconds: 72 })
  assert.ok(requests[2].images.includes(picture))

  const advance = () => learner(study + '/open', { position: 1 })
  await assert.rejects(advance(), { status: 502 })
  assert.equal((await learner(study)).item.id, item.id)
  assert.equal((await advance()).item.question.kind, '辨析题')
  const context = JSON.parse(requests.at(-1).prompt)
  assert.equal(context.config.request, '练习负数乘方')
  assert.equal(context.records[0].mastery, 'review')
  assert.equal(context.records[0].feedback, '草稿中弄错了符号。')
})

test('subject-only generation uses actual study topics, corrects unknown labels and respects personal exclusions', async t => {
  const requests = []
  const replies = ['空气的组成', '离子方程式判断', '物质的量', '物质的量']
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      requests.push(JSON.parse(prompt))
      return JSON.stringify({
        subject: '化学', tags: [replies.shift(), '配平'], title: '配平',
        question: { mode: 'text', kind: '简答题', prompt: '离子方程式需要满足哪些守恒关系？', answer: '原子和电荷守恒。' },
      })
    },
  }))
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const add = item => learner('/spaces/' + space + '/materials', item)
  const subject = '化学', topic = '离子方程式的正误判断'
  await add({ title: '练习', subject, tags: ['辅助标签'], body: '目录不应包含正文',
    meta: { roadmap: { topic, aliases: ['离子方程式判断'], prerequisites: ['电荷守恒'] } } })
  await add({ title: '练习二', subject, tags: ['物质的量'] })
  await add({ title: '向量', subject: '数学', tags: ['向量'] })
  await learner('/roadmap/' + space + '/study', { subject, topic: '物质的量', excluded: true })
  const { session, item } = await learner('/study/' + space, { config: { source: 'generate', subject } })
  assert.deepEqual(requests[0].topicCatalog, { 化学: [topic] })
  assert.deepEqual(requests[0].sources, [])
  assert.deepEqual(item.tags, [topic, '配平'])
  assert.equal(requests.length, 2)
  const path = '/practice/' + session.id
  await assert.rejects(learner(path + '/open', { position: 1 }), { status: 502 })
  assert.deepEqual((await learner(path)).session.items, session.items)
  await learner('/roadmap/' + space + '/study', { subject, topic, excluded: true })
  await assert.rejects(learner(path + '/open', { position: 1 }), { status: 400 })
  assert.equal(requests.length, 4)
})

test('worksheet catalogs validate subject and topic together without blocking deliberate free generation', async t => {
  const requests = []
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      const data = JSON.parse(prompt)
      requests.push(data)
      const item = { subject: '化学', tags: ['物质的量'], title: '计量',
        question: { mode: 'text', kind: '简答题', prompt: '物质的量的单位是什么？', answer: '摩尔' } }
      return JSON.stringify(data.slots ? { items: [item] } : item)
    },
  }))
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const start = options => learner('/study/' + space, { config: { source: 'generate', count: 1, ...options } })
  await assert.rejects(start({ catalog: true }), { status: 400 })
  await start({ subject: '化学' })
  assert.equal(requests[0].topicCatalog, undefined)
  await learner('/spaces/' + space + '/materials', { title: '单位', subject: '物理', tags: ['物质的量'] })
  await learner('/spaces/' + space + '/materials', { title: '分散系', subject: '化学', tags: ['胶体'] })
  await assert.rejects(start({ worksheet: true }), { status: 502 })
  assert.deepEqual(requests[1].topicCatalog, { 化学: ['胶体'], 物理: ['物质的量'] })
  await assert.rejects(start({ worksheet: true, subject: '化学', request: '难一些', catalog: true }), { status: 502 })
  await start({ subject: '化学', catalog: false })
  await start({ subject: '化学', request: '考查物质的量' })
  await start({ subject: '化学', topic: '物质的量', catalog: true })
  await learner('/spaces/' + space + '/materials', { title: '计量', subject: '化学', tags: ['物质的量'] })
  // A valid chemistry topic from another chapter must not pass the narrower range.
  const range = { subject: '化学', catalog: true, catalogTopics: ['胶体'] }
  await assert.rejects(start(range), { status: 502 })
  assert.deepEqual(requests.at(-1).topicCatalog, { 化学: ['胶体'] })
  await learner('/roadmap/' + space + '/study', { subject: '化学', topic: '胶体', excluded: true })
  await assert.rejects(start(range), { status: 400 })
  await start({ ...range, worksheet: true, catalogTopics: ['胶体', '物质的量'] })
  assert.deepEqual(requests.at(-1).topicCatalog, { 化学: ['物质的量'] })
})

test('a new topic outside the bank excludes unrelated drills and stays in scope on subsequent questions', async t => {
  const config = { source: 'generate', subject: '英语', topic: '日常用语', kind: '中译英', count: 3 }
  const question = { kind: '中译英', mode: 'text', prompt: '请翻译：能刷卡吗？', answer: 'Can I pay by card?' }
  const first = { subject: '英语', tags: ['日常用语', '购物'], title: '付款', question }
  const requests = []
  const replies = [
    first,
    { ...first, tags: ['条件句', '汉译英'], question: { ...question, prompt: '请用 if 条件句翻译。' } },
    { ...first, title: '问价', question: { ...question, prompt: '请翻译：这个多少钱？', answer: 'How much is this?' } },
  ]
  const { client } = await setup(t, () => ({
    ask: (id, input) => {
      requests.push(JSON.parse(input.prompt))
      return JSON.stringify(replies.shift())
    },
  }))
  const learner = client()
  const space = (await withBank(learner)).spaces[0].id
  const study = '/study/' + space
  await learner(study, { config: { source: 'bank', subject: '英语', topic: '条件句' } })
  const { session, item } = await learner(study, { config })
  assert.deepEqual(requests[0].sources, [])
  assert.deepEqual(requests[0].records, [])
  assert.deepEqual(item.references, [])

  const book = await learner('/spaces/' + space + '/materials', {
    subject: '英语', title: '课本', body: '前面章节。'.repeat(1700) + '日常用语：问价与付款。',
  })
  const path = '/practice/' + session.id
  const advance = () => learner(path + '/open', { position: 1 })
  await assert.rejects(advance(), { status: 502 })
  assert.equal((await learner(path)).item.id, item.id)
  assert.equal((await advance()).item.title, '问价')
  assert.deepEqual((await learner(path)).item.references, [{ id: book.id, title: '课本', manual: false }])
  for (const { config, sources, records } of requests.slice(1)) {
    assert.equal(config.topic, '日常用语')
    assert.deepEqual(sources.map((s) => s.id), [book.id])
    assert.match(sources[0].excerpt, /问价与付款/)
    assert.deepEqual(records.map((r) => r.title), ['付款'])
  }
})

test('older saved answers can be graded without an AI call and explicitly regraded', async t => {
  let calls = 0
  const { client, db } = await setup(t, () => ({
    ask: () => {
      calls++
      return JSON.stringify({ correct: true, reasoningValid: null, mastery: 'mastered', feedback: '计算正确' })
    },
  }))
  const learner = client()
  const { spaces } = await withBank(learner)
  const { item, session } = await learner('/study/' + spaces[0].id, { config: { kind: '填空题' } })
  db.prepare("UPDATE attempts SET state=json_remove(state,'$.uncertain') WHERE id=?").run(item.id)
  const restored = await learner('/practice/' + session.id)
  assert.equal(restored.item.state.uncertain, false)
  const path = '/items/' + item.id
  const state = { ...item.state, answer: item.question.answer, flag: true }
  delete state.uncertain
  const { revision } = await learner(path, { state, saveId: 'initial', revision: item.revision }, 'PUT')
  const first = await learner(path + '/grade', { revision })
  assert.equal(first.item.result.mastery, 'mastered')
  assert.equal(first.item.result.method, 'local')
  assert.equal(calls, 0)
  const second = await learner(path + '/grade', { regrade: true, revision: first.item.revision })
  assert.equal(calls, 1)
  assert.equal(second.item.result.method, 'ai')
})

test('uncertain answers stay in review until self-assessed and inform the next AI selection', async t => {
  const requests = []
  const { client } = await setup(t, () => ({
    ask: (id, input) => {
      const data = JSON.parse(input.prompt)
      requests.push(data)
      return JSON.stringify(data.choices ? { id: data.choices[0].id }
        : { correct: true, reasoningValid: null, mastery: 'mastered', feedback: '用配方法判断最大值。' })
    },
  }))
  const learner = client()
  const { spaces } = await withBank(learner)
  const bank = await learner('/spaces/' + spaces[0].id + '/materials')
  const materialId = bank.find(m => m.question?.mode === 'multiple').id
  const { item, session } = await learner('/study/' + spaces[0].id, {
    config: { source: 'select', count: 2 }, materialId,
  })
  const path = '/items/' + item.id
  const uncertain = { at: Date.now(), type: 'uncertain', patch: { uncertain: true } }
  const save = {
    state: { ...item.state, answer: item.question.answer, uncertain: true },
    saveId: 'confidence', revision: item.revision, timeline: [uncertain],
  }
  await assert.rejects(learner(path, { ...save, state: item.state }, 'PUT'), { status: 400 })
  const { revision } = await learner(path, save, 'PUT')
  const graded = await learner(path + '/grade', { revision })
  assert.equal(requests[0].uncertain, true)
  assert.equal(graded.item.result.mastery, 'review')
  assert.equal(graded.item.result.correct, true)
  assert.equal(graded.item.canSelfAssess, true)
  assert.deepEqual(graded.item.timeline.find(e => e.type === 'uncertain'), uncertain)
  await learner('/practice/' + session.id + '/open', { position: 1 })
  assert.equal(requests[1].records[0].uncertain, true)
  const assessed = await learner(path + '/self', { revision: graded.item.revision, mastery: 'mastered' })
  assert.equal(assessed.item.result.mastery, 'mastered')
  assert.equal(assessed.session.items[0].uncertain, true)
})

test('quick grading requires a matching answer without extra evidence to evaluate', async () => {
  const item = {
    question: { mode: 'single', answer: 'B' }, state: { answer: 'B', elapsed: 25000 }, chat: [], events: [],
  }
  const ai = { ask: () => JSON.stringify({ correct: true, mastery: 'mastered', reasoningValid: true, feedback: '正确' }) }
  const review = (extra, config = {}) => grade({ ai, item: { ...item, ...extra }, config })
  const translation = { question: { mode: 'text', answer: 'Can I pay by card?' }, state: { answer: 'Can I pay by card?' } }
  assert.equal((await review(translation)).method, 'local')
  assert.equal((await review({ ...translation, state: { answer: 'Do you take cards?' } })).method, 'ai')
  assert.equal((await review({ ...translation, state: { ...translation.state, uncertain: true } })).method, 'ai')
  assert.equal((await review({ question: { mode: 'text', answer: '见解析' }, state: { answer: '见解析' } })).method, 'ai')
  assert.equal((await review({}, { target: 30 })).method, 'local')
  assert.equal((await review({}, { target: 20 })).method, 'ai')
  assert.equal((await review({ chat: [{ message: '请提示第一步' }] })).method, 'ai')
  assert.equal((await review({ state: { ...item.state, values: { graph: { x: [0, 4] } } } })).method, 'ai')
  assert.equal((await review({ events: [{ layer: 'draft', page: 1, type: 'stroke', at: 1 }] })).mastery, 'unknown')
  const explained = await review({ question: { ...item.question, prompt: '请选出正确答案并说明理由。' } })
  assert.equal(explained.method, 'ai')
  assert.equal(explained.mastery, 'unknown')
  const local = await grade({ item: { ...item, state: { ...item.state, uncertain: true } }, local: true, config: {} })
  assert.equal(local.mastery, 'review')
})

test('mastery needs the latest working from each annotated page', async () => {
  const item = {
    question: { mode: 'single', answer: 'B' }, state: { answer: '' }, chat: [],
    events: [
      { type: 'stroke', layer: 'question', page: 1, at: 1 },
      { type: 'stroke', layer: 'draft', page: 2, at: 2 },
      { type: 'undo', layer: 'draft', page: 2, at: 3 },
    ],
  }
  const ai = { ask: () => JSON.stringify({ correct: true, mastery: 'mastered', reasoningValid: true, feedback: '推导正确' }) }
  const captures = [
    { layer: 'question', page: 1, url: picture, final: true, at: 1 },
    { layer: 'draft', page: 2, url: picture, final: true, at: 2 },
  ]
  const review = () => grade({ ai, item, captures, config: {} })
  assert.equal((await review()).mastery, 'unknown')
  captures[1].at = 3
  assert.equal((await review()).mastery, 'mastered')
})

test('mixed blanks preserve both inputs, but tutor and grader see only the active answers', async t => {
  const requests = []
  const { client } = await setup(t, () => ({
    ask: (_, request) => {
      requests.push(request)
      return !JSON.parse(request.prompt).message
        ? JSON.stringify({ correct: true, mastery: 'mastered', reasoningValid: null, feedback: '第 2 空写的是 $-5$。' })
        : '检查第二个坐标。'
    },
  }))
  const learner = client()
  const space = (await withBank(learner)).spaces[0].id
  const bank = await learner('/spaces/' + space + '/materials')
  const materialId = bank.find(m => m.question?.mode === 'blanks' && m.question.answer.length === 2).id
  const { item, session } = await learner('/study/' + space, { materialId })
  const path = '/items/' + item.id
  const events = [1, 2].map(page => ({
    type: 'stroke', layer: 'blank', tool: 'pen', page, at: page,
    width: 100, height: 50, size: 2, color: '#000000', points: [[0.2, 0.3, 0.7, 0]],
  }))
  const state = { ...item.state, answer: [item.question.answer[0], '先前的文字'], handwritten: [2] }
  const mode = { at: 3, type: 'handwritten', patch: { handwritten: [2] } }
  const archive = drawing('native pencilkit archive')
  events[1].native = { id: archive.id, count: 1 }
  const save = { revision: item.revision, saveId: 'mixed', state, events, timeline: [mode], drawings: { 'blank/2': archive } }
  await assert.rejects(learner(path, { ...save, events: [...events, { ...events[0], page: 3 }] }, 'PUT'), { status: 400 })
  await learner(path, save, 'PUT')
  const restored = (await learner('/practice/' + session.id)).item
  assert.deepEqual(restored.state, state)
  assert.deepEqual(restored.events, events)
  assert.deepEqual(restored.drawings, save.drawings)
  assert.deepEqual(restored.timeline.find(e => e.type === 'handwritten'), mode)
  const captures = events.map(({ page, at }) => ({ layer: 'blank', page, at, final: true, url: picture }))
  await learner(path + '/chat', { requestId: 'help', message: '第二空怎么检查？', captures })
  const local = await learner(path + '/grade', { local: true, revision: restored.revision })
  assert.equal(local.item.result.correct, null)
  assert.equal(local.item.canSelfAssess, true)
  const reviewed = await learner(path + '/grade', { revision: local.item.revision, regrade: true, captures })
  assert.equal(reviewed.item.result.mastery, 'mastered')
  for (const { prompt, images } of requests) {
    const data = JSON.parse(prompt)
    assert.ok(!prompt.includes(archive.data))
    assert.deepEqual(data.answer, [state.answer[0], null])
    assert.deepEqual(data.imageOrder, [{ layer: 'blank', page: 2, final: true }])
    assert.deepEqual(images, [picture])
  }
})

test('a stale or cleared blank cannot confirm mastery; switching to text ignores that ink', async () => {
  const item = {
    question: { mode: 'blanks', answer: ['1'] }, state: { answer: ['1'], handwritten: [1] }, chat: [],
    events: [{ type: 'stroke', layer: 'blank', page: 1, at: 2 }],
  }
  const ai = { ask: (_, input) => {
    assert.deepEqual(input.images, [])
    return JSON.stringify({ correct: true, mastery: 'mastered', reasoningValid: null, feedback: '正确' })
  } }
  const review = at => grade({ ai, item, config: {}, captures: [{ layer: 'blank', page: 1, at, final: true, url: picture }] })
  assert.equal((await review(1)).mastery, 'unknown')
  item.events.push({ type: 'clear', layer: 'blank', page: 1, at: 3 })
  assert.equal((await review(3)).correct, null)
  item.state.handwritten = []
  assert.equal((await review(3)).method, 'local')
})

test('a late grade cannot overwrite a newer answer', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: () => {
      started.resolve()
      return finish.promise
    },
  }))
  const learner = client()
  const { spaces } = await withBank(learner)
  const { session, item } = await learner('/study/' + spaces[0].id, { config: { kind: '单选题' } })
  const path = '/items/' + item.id
  const { revision } = await learner(path, {
    revision: item.revision, saveId: 'initial', state: { ...item.state, answer: 'A' },
  }, 'PUT')
  const grading = learner(path + '/grade', { revision })
  await started.promise
  await learner(path, { revision, saveId: 'correction', state: { ...item.state, answer: 'B' } }, 'PUT')
  finish.resolve(JSON.stringify({ correct: false, reasoningValid: false, mastery: 'review', feedback: '错' }))
  await assert.rejects(grading, { status: 409 })
  const saved = (await learner('/practice/' + session.id)).item
  assert.equal(saved.state.answer, 'B')
  assert.equal(saved.result, null)
})

test('draft excerpts and sheet order round trip together and malformed edits do not advance the revision', async t => {
  const { client } = await setup(t)
  const learner = client()
  const { item, session } = await learner('/study/' + (await learner('/me')).spaces[0].id + '/example', {})
  const save = events => learner('/items/' + item.id, {
    state: item.state, saveId: randomUUID(), revision: item.revision, events,
  }, 'PUT')
  const nav = { type: 'page', layer: 'draft', page: 2, at: 1, order: [2,1] }
  const clip = {
    type: 'stroke', layer: 'draft', tool: 'excerpt', page: 2, at: 1, paperX: 12, paperY: 18,
    size: 1, width: 300, height: 140, points: [[0,0,.5,0],[300,140,.5,0]], color: '#000000',
    excerpt: { image: 'data:image/jpeg;base64,/9j/2Q==' },
  }
  for (const bad of [{ ...nav, order: [1] }, { ...nav, order: [2,2] },
    { ...clip, layer: 'question', page: 1 }, { ...clip, excerpt: { image: picture } },
    { ...clip, excerpt: { image: 'data:image/jpeg;base64,AAAA' } }]) {
    await assert.rejects(save([bad]), { status: 400 })
  }
  await save([clip, nav])
  const restored = await learner('/practice/' + session.id)
  assert.deepEqual(restored.item.events, [clip, nav])
})
