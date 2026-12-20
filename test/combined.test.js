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
  const answer = '（1）0.2×10=2（2）10−2=2a，a=4（3）at²=16'
  const { revision } = await user(path, { revision: 0, saveId: 'a', state: { ...item.state, answer, elapsed: 45000 } }, 'PUT')
  const graded = await user(path + '/grade', { revision })
  assert.equal(grading.answer, answer)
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
