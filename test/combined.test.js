import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { grade } from '../server/tutor.js'
import { assessSteps } from '../server/combined.js'

const topics = ['摩擦力', '牛顿第二定律', '代数运算', '匀变速直线运动', '功']
const step = (i, criterion, marks) => ({ topic: topics[i], criterion, marks })
const exercise = {
  title: '水平面上的滑块', subject: '物理', tags: topics,
  question: { mode: 'text', kind: '解答题', prompt: '质量 2 kg 的滑块在水平面由静止开始受 10 N 水平拉力。动摩擦因数为 0.2，取 g 为 10。',
    answer: '4 N，3 m/s²，6 m，60 J', solution: '摩擦力为 4 N，合力 6 N，加速度 3 m/s²，2 秒内位移 6 m。' },
  parts: [
    { prompt: '求滑动摩擦力。', steps: [step(0, '由正压力计算', 2)] },
    { prompt: '求加速度。', steps: [step(1, '对滑块列动力学方程', 2), step(2, '解出加速度', 1)] },
    { prompt: '求前两秒位移。', steps: [step(3, '使用位移公式', 2)] },
    { prompt: '求拉力做功。', steps: [step(4, '力乘位移', 2)] },
  ],
}
const steps = [
  { id: 1, status: 'error', evidence: '使用 0.2×10，漏乘质量。' },
  { id: 2, status: 'carried', from: 1, evidence: '列出 10−2=2a，合力与加速度的关系正确。' },
  { id: 3, status: 'carried', from: 1, evidence: '用前问数值解得 a=4 正确。' },
  { id: 4, status: 'error', evidence: '写成 at²，漏掉二分之一。' },
  { id: 5, status: 'blank', evidence: '该问空白。' },
]
const response = { correct: false, mastery: 'review', reasoningValid: false, feedback: '检查正压力。', steps }

test('marks, per-topic evidence and daily coverage distinguish propagated values, new mistakes and blank parts', async t => {
  let grading
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, { prompt }) {
      const data = JSON.parse(prompt)
      if (data.config) return JSON.stringify(exercise)
      grading = data
      return JSON.stringify(response)
    },
  }))
  const user = client(), space = (await user('/me')).spaces[0].id
  const subject = '物理'
  await user('/spaces/' + space + '/import', { items: topics.map(title => ({ title, tags: [title], subject })) })
  const clock = { timeZone: 'Asia/Shanghai' }
  const day = () => user('/roadmap/' + space + '/day', clock)
  const { plan, map } = await day()
  const settings = { ...plan.settings, goals: [{ id: 'exam', date: plan.today, name: '模拟', topicIds: map.nodes.map(n => n.id) }] }
  await user('/roadmap/' + space + '/day', { ...clock, settings, version: plan.version }, 'PUT')
  const { item } = await user('/study/' + space, { config: {
    source: 'generate', mix: 'combined', subject, topics, kind: '解答题', count: 1,
  } })
  assert.match(item.question.prompt, /（2）求加速度。（3 分）/)
  const path = '/items/' + item.id
  const answer = ['0.2×10=2', '10−2=2a，a=4', 'at²=16', '']
  const { revision } = await user(path, { revision: 0, saveId: 'a', state: { ...item.state, answer, handwritten: [], elapsed: 45000 } }, 'PUT')
  const graded = await user(path + '/grade', { revision })
  assert.deepEqual(grading.answer, answer)
  assert.deepEqual(grading.rubric, item.rubric)
  assert.deepEqual(graded.item.result.steps.map(s => s.earned), [0,2,1,0,0])
  const after = await day()
  const nodes = topics.map(topic => after.map.nodes.find(n => n.topic === topic))
  assert.deepEqual(nodes.map(n => n.evidence[0].outcome), ['wrong','correct','correct','wrong','unknown'])
  assert.deepEqual(nodes.map(n => n.status), ['review','verify','verify','review','unseen'])
  assert.match(nodes[1].evidence[0].detail, /沿用第 1 问/)
  assert.equal(after.plan.goals[0].covered, 4)
  assert.equal(after.plan.coach.pace.count, 1)
  assert.deepEqual(after.plan.tasks.map(t => t.completed), after.plan.tasks.map(t => Number(t.topic !== '功')))
  const trends = await user('/study/' + space + '/trends', clock)
  assert.equal(trends.weeks.at(-1).count, 1)
  assert.equal(trends.weeks.at(-1).elapsed, 45000)
  assert.equal(trends.records.length, 1)
  const suggestions = await user('/study/' + space + '/suggestions')
  assert.deepEqual(suggestions.suggestions.filter(s => s.category === 'mistake').map(s => s.topic).sort(), [topics[0],topics[3]].sort())
  await user(path + '/correction', { revision: graded.item.revision, action: 'report', category: '题干歧义', excluded: true })
  assert.equal((await day()).plan.goals[0].covered, 0)
})

test('part pads persist separately, with one shared draft, mixed inputs and no credit for a cleared part', async t => {
  let grading
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, input) {
      const data = JSON.parse(input.prompt)
      if (data.slots) return JSON.stringify({ items: [exercise] })
      grading = { ...input, data }
      return JSON.stringify({ ...response, steps: [
        { ...steps[0], anchor: 'P1R1', label: '漏乘质量', earned: 2 },
        { ...steps[1], anchor: 'P2R1', earned: 0 },
        { ...steps[2], anchor: 'P1R1' },
        { ...steps[3], anchor: 'P3R1' },
        { id: 5, status: 'error', evidence: '草稿有误', anchor: 'P4R1' },
      ] })
    },
  }))
  const user = client(), space = (await user('/me')).spaces[0].id
  const { item, session } = await user('/study/' + space, { config: {
    source: 'generate', mix: 'combined', subject: '物理', topics, kind: '解答题', count: 1, worksheet: true,
  } })
  const path = '/items/' + item.id, sheet = '/practice/' + session.id
  assert.equal(item.question.partCount, 4)
  assert.deepEqual(item.state.answer, ['', '', '', ''])
  assert.deepEqual(item.state.handwritten, [1, 2, 3, 4])
  const stroke = (page, at, layer = 'blank') => ({
    type: 'stroke', layer, page, at, tool: 'pen', width: 400, height: 240, size: 2, color: '#000000', points: [[10, 20, 0.5, 0]],
  })
  const frame = ({ layer, page, at }) => ({ layer, page, at, final: true, url: 'data:image/png;base64,' + Buffer.from('ink' + at).toString('base64') })
  const draft = stroke(1, 10, 'draft')
  await user(path, { revision: 0, saveId: 'draft', state: item.state, events: [draft] }, 'PUT')
  assert.equal((await user(sheet)).session.items[0].answered, false)
  const state = { ...item.state, handwritten: [1, 2, 4], answer: ['已隐藏', '', 'at²=16', '不提交'] }
  const save = { revision: 1, saveId: 'part', state }
  await assert.rejects(user(path, { ...save, events: [stroke(5, 11)] }, 'PUT'), { status: 400 })
  await assert.rejects(user(path, { ...save, state: { ...state, answer: ['x'] } }, 'PUT'), { status: 400 })
  const ink = [stroke(1, 11), stroke(2, 12), stroke(3, 13), stroke(4, 14)]
  const events = [...ink, { type: 'clear', layer: 'blank', page: 4, at: 15 }]
  await user(path, { ...save, events }, 'PUT')
  const restored = await user(sheet)
  assert.deepEqual(restored.item.state, state)
  assert.deepEqual(restored.item.events, [draft, ...events])
  assert.ok(restored.session.items[0].answered)
  assert.ok(restored.session.items[0].needsCapture)
  const pictures = [draft, ...ink].map(frame)
  for (const c of pictures) c.partMap = { regions: [[10, 20, 30 + c.page, 40, 10, 20]] }
  const sync = captures => user(path + '/captures', { revision: 2, captures }, 'PUT')
  await assert.rejects(sync(pictures.map(c => c.page === 2 ? { ...c, at: 8 } : c)), { status: 400 })
  await sync([...pictures].reverse())
  const graded = await user(sheet + '/submit', { revisions: [2] })
  assert.deepEqual(grading.data.answer, [null, null, 'at²=16', ''])
  assert.deepEqual(grading.data.handwritten, [1, 2])
  assert.deepEqual(grading.data.imageOrder, [
    { layer: 'draft', page: 1, final: true },
    { layer: 'part', part: 1, final: true },
    { layer: 'part', part: 2, final: true },
  ])
  assert.deepEqual(grading.images, pictures.slice(0, 3).map(c => c.url))
  assert.match(grading.system, /整题共用草稿/)
  assert.match(grading.system, /P2R3/)
  assert.doesNotMatch(grading.system, /无须包含推导/)
  assert.deepEqual(graded.item.result.steps.map(s => s.status), ['error', 'carried', 'carried', 'error', 'blank'])
  assert.deepEqual(graded.item.result.steps.map(s => s.earned), [0, 2, 1, 0, 0])
  assert.deepEqual(graded.item.result.steps.map(s => s.box), [[10,20,31,40], [10,20,32,40], undefined, undefined, undefined])
  assert.equal(graded.item.result.steps[0].label, '漏乘质量')
})

test('grading rejects stale part frames and keeps explanations without guessing a location', async () => {
  const item = {
    question: { mode: 'text', partCount: 2, prompt: '计算', requiresReasoning: true },
    state: { answer: ['', ''], handwritten: [1, 2] }, chat: [],
    rubric: [1, 2].map(id => ({ id, part: id, marks: 2, topic: topics[id - 1] })),
    events: [1, 2].map(page => ({ type: 'stroke', layer: 'blank', page, tool: 'pen', at: 4, width: 400, height: 240 })),
  }
  const captures = [1, 2].map(page => ({
    layer: 'blank', page, final: true, at: 4, url: 'data:image/png;base64,YQ==',
    partMap: { regions: [[10, 20, 30, 40, 15, 22], [10, 20, 450, 40, 15, 22]] },
  }))
  const ai = { ask: () => JSON.stringify({ ...response, steps: [
    { ...steps[0], anchor: 'P1R2' }, { ...steps[1], anchor: 'R1' },
  ] }) }
  const run = () => grade({ item, ai, config: {}, captures })
  const result = await run()
  assert.deepEqual(result.steps.map(s => s.box), [undefined, undefined])
  assert.equal(result.steps[0].evidence, steps[0].evidence)
  assert.equal(result.steps[1].earned, 2)
  captures[0].at = 3
  await assert.rejects(run(), /第 1 问的手写快照未同步/)
  item.events = []
  await assert.rejects(run(), /至少在一问/)
})

test('only visible work can support skill diagnoses, and invalid propagation links earn no automatic credit', async () => {
  const rubric = [{ id: 1, part: 1, topic: topics[0], marks: 1 }, { id: 2, part: 2, topic: topics[1], marks: 2 }]
  const bad = assessSteps(rubric, [steps[0], { ...steps[1], from: 2 }], s => s)
  assert.equal(bad[1].status, 'unclear')
  assert.equal(bad[1].earned, null)
  const item = { question: { mode: 'single', options: ['1','2'], prompt: '选择', answer: 'A' },
    state: { answer: 'B' }, rubric, events: [], chat: [] }
  const ai = { ask: () => JSON.stringify(response) }
  const captures = []
  const run = () => grade({ item, ai, config: {}, captures })
  assert.equal((await run()).steps, undefined)
  item.events.push({ type: 'stroke', layer: 'draft', page: 1, at: 8 })
  captures.push({ layer: 'draft', page: 1, at: 5, final: true, url: 'data:image/png;base64,YQ==' })
  assert.equal((await run()).steps, undefined)
  captures[0].at = 8
  assert.equal((await run()).steps[1].status, 'carried')
})
