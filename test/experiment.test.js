import assert from 'node:assert/strict'
import test from 'node:test'
import { setup } from '../fixtures/server.js'
import { readRubric } from '../server/combined.js'
import { grade } from '../server/tutor.js'
import { answerLabel } from '../shared/answerSlots.js'

const topics = ['溶液质量', '溶质质量分数', '质量守恒', '溶液稀释', '实验误差']
const mark = (i, criterion, marks = 1) => ({ topic: topics[i], criterion, marks })
const exercise = {
  title: '两次称量', subject: '化学', tags: topics,
  question: { kind: '实验题', mode: 'text', prompt: '在 90 g 水中完全溶解 10 g 食盐，忽略损失。',
    answer: '见分项答案', solution: '总质量 100 g，溶质质量分数为 10%。再加 100 g 水后为 5%。' },
  parts: [
    { prompt: '所得溶液质量为 ___ g，溶质质量分数为 ___。说明计算总质量的依据。',
      blanks: [
        { ...mark(0, '溶剂与溶质质量相加', 2), answer: '100' },
        { ...mark(1, '溶质质量除以溶液质量', 2), answer: '10%' },
      ],
      shortAnswer: '溶解时无物质损失，质量守恒。', steps: [mark(2, '指出质量守恒', 2)] },
    { prompt: '再加水 100 g，溶质质量分数为 ___。如果实际加水量较多，结果偏 ___。',
      blanks: [
        { ...mark(3, '稀释前后溶质质量相等', 2), answer: '5%' },
        { ...mark(4, '判断偏差方向'), answer: '小' },
      ] },
  ],
}
const response = { correct: false, reasoningValid: false, mastery: 'review', feedback: '首空漏计溶质。',
  steps: [
    { id: 1, status: 'error', anchor: 'P1R1', label: '漏计溶质', evidence: '只写了 90。' },
    { id: 2, status: 'carried', from: 1, evidence: '沿用 90 作分母，10/90 的百分数正确。' },
    { id: 3, status: 'correct', evidence: '说明了质量守恒。' },
    { id: 4, status: 'correct', evidence: '写出 5%。' },
    { id: 5, status: 'error', evidence: '未提供答案时不得采信。' },
  ] }

test('experiment sheet keeps independent handwritten blanks and explanations, including same-part propagation', async t => {
  let request
  const { client } = await setup(t, () => ({ ready: () => true, ask(_, input) {
    const data = JSON.parse(input.prompt)
    if (data.topics) return JSON.stringify({ groups: [{ points: [1,2,3,4,5], kind: '实验题', goal: '称量与稀释' }] })
    if (data.slots) {
      assert.match(input.system, /part.blanks/)
      return JSON.stringify({ items: [exercise] })
    }
    request = { ...input, data }
    return JSON.stringify(response)
  } }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const subject = exercise.subject
  await user('/spaces/' + space + '/import', { items: topics.map(title => ({ title, subject, tags: [title] })) })
  const { session, item } = await user('/study/' + space, { config: {
    mix: 'smart', subject, topics, kind: '实验题', source: 'generate', count: 1, worksheet: true,
  } })
  assert.equal(item.question.partCount, 2)
  assert.match(item.question.prompt, /〔1〕＿＿＿ g，溶质质量分数为 〔2〕＿＿＿/)
  assert.doesNotMatch(JSON.stringify(item), /溶剂与溶质质量相加|10%|分项答案/)
  const labels = item.question.answerSlots.map(s => answerLabel(item.question, s.slot))
  assert.deepEqual(labels, ['第 1 问第 1 空', '第 1 问第 2 空', '第 1 问简答', '第 2 问第 1 空', '第 2 问第 2 空'])
  assert.deepEqual(item.state.handwritten, [1, 2, 3, 4, 5])
  const state = { ...item.state, handwritten: [1, 3, 5], answer: ['隐藏', '11.11%', '', '5%', '隐藏'] }
  const events = [3, 1].map(page => ({ page, layer: 'blank', at: page, type: 'stroke', tool: 'pen',
    size: 2, width: 400, height: 200, color: '#000000', points: [[1, 1, .5, 0]] }))
  const frames = events.map(({ page, layer, at }) => ({ page, layer, at, final: true,
    url: 'data:image/png;base64,' + Buffer.from(String(page)).toString('base64'),
    partMap: { regions: [[1,1,20,20,1,1]] } }))
  const path = '/items/' + item.id
  const sheet = '/practice/' + session.id
  await user(path, { revision: 0, saveId: 'fields', state, events }, 'PUT')
  assert.deepEqual((await user(sheet)).item.state, state)
  await user(path + '/captures', { revision: 1, captures: frames }, 'PUT')
  const { item: graded } = await user(sheet + '/submit', { revisions: [1] })
  assert.deepEqual(request.data.answer, [null, '11.11%', null, '5%', ''])
  assert.deepEqual(request.data.handwritten, [1, 3])
  assert.deepEqual(request.data.imageOrder, [
    { layer: 'part', slot: 1, part: 1, blank: 1, final: true },
    { layer: 'part', slot: 3, part: 1, short: true, final: true },
  ])
  assert.match(request.system, /简答另行核对/)
  assert.match(graded.question.answer, /第 1 问第 2 空　10%/)
  assert.deepEqual(graded.result.steps.map(s => s.status), ['error', 'carried', 'correct', 'correct', 'blank'])
  assert.deepEqual(graded.result.steps.map(s => s.earned), [0,2,2,2,0])
  assert.deepEqual(graded.result.steps[0].box, [1,1,20,20])
  const { nodes } = await user('/roadmap/' + space)
  const evidence = topics.map(topic => nodes.find(n => n.topic === topic).evidence[0])
  assert.deepEqual(evidence.map(e => e.outcome), ['wrong', 'correct', 'correct', 'correct', 'unknown'])
  assert.match(evidence[1].detail, /第 1 问第 2 空.*沿用第 1 问第 1 空/)
  assert.match(evidence[2].detail, /第 1 问简答/)
  assert.match(evidence[3].detail, /第 2 问第 1 空/)
})

test('only explicit fields receive credit and changing a single slot cannot change its neighbors', async () => {
  const parse = (parts, kind = '实验题') => {
    const question = { ...exercise.question, kind }
    const rubric = readRubric({ ...exercise, parts }, question, topics, kind)
    return { question, rubric }
  }
  const [first, second] = exercise.parts
  assert.throws(() => parse([{ ...first, blanks: first.blanks.slice(1) }, second]))
  assert.throws(() => parse([{ ...first, steps: [] }, second]))
  assert.throws(() => parse([first, { ...second, blanks: [{ ...second.blanks[0], marks: 0 }, second.blanks[1]] }]))
  const { question, rubric } = parse([first, second], '解答题')
  const item = { question, rubric, events: [], chat: [], state: { answer: ['100','', '质量守恒','5%','小'] } }
  const steps = rubric.map(s => ({ id: s.id, status: 'correct', evidence: '与参考一致。' }))
  const ai = { ask: () => JSON.stringify({ ...response, steps, correct: true, reasoningValid: true, mastery: 'mastered' }) }
  const run = () => grade({ item, ai, config: {} })
  assert.deepEqual((await run()).steps.map(s => s.earned), [2,0,2,2,1])
  item.state.answer[1] = '10%'
  assert.deepEqual((await run()).steps.map(s => s.earned), [2,2,2,2,1])
})
