import test from 'node:test'
import assert from 'node:assert/strict'
import { grade } from '../server/tutor.js'
import { setup } from '../fixtures/server.js'

test('without a textbook, grading can reuse private skills only for the learner and only from included work', async t => {
  const subject = '数学'
  const parent = '负数乘法'
  const calls = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, { prompt }) {
      const data = JSON.parse(prompt)
      if (data.config) return JSON.stringify({
        subject, tags: [data.config.topic], title: '计算',
        question: { mode: 'text', kind: '简答', prompt: '求 (-3)²', answer: '9' },
      })
      calls.push(data.parentTopics)
      return JSON.stringify({
        correct: false, reasoningValid: false, mastery: 'review', feedback: '先检查符号。',
        gap: { focus: '两个负数相乘', evidence: '把两个负数的积写成了负数。', parent },
      })
    },
  }))
  const a = client(), b = client()
  await a('/register', { username: 'first', password: 'test-pass' })
  await b('/register', { username: 'second', password: 'test-pass' })
  const { id } = await a('/spaces', { name: '同班' })
  await b('/join', await a('/spaces/' + id + '/invite', { role: 'viewer' }))
  async function submit(user, topic, answer = '(-3)×(-3)=-9') {
    const { item } = await user('/study/' + id, { config: { subject, topic, source: 'generate', count: 1 } })
    const url = '/items/' + item.id
    const { revision } = await user(url, { saveId: item.id, revision: item.revision, state: { ...item.state, answer } }, 'PUT')
    return (await user(url + '/grade', { revision })).item
  }
  const original = await submit(a, parent, '9')
  assert.equal((await submit(a, '乘方')).result.gap.parent, parent)
  assert.equal((await submit(b, '乘方')).result.gap.parent, undefined)
  assert.deepEqual(calls.at(-1), { 数学: ['乘方'] })
  await a('/items/' + original.id + '/correction', {
    revision: original.revision, action: 'report', category: '题干歧义', excluded: true,
  })
  assert.equal((await submit(a, '乘方')).result.gap.parent, undefined)
})

test('a choice needs current working to support a diagnosis, even when the selected answer is correct', async () => {
  const gap = { focus: '负数的平方', evidence: '把 (-3)² 写成 -9' }
  const cause = { code: 'sign', evidence: gap.evidence }
  const ai = {
    ask: () => JSON.stringify({ correct: false, reasoningValid: false, mastery: 'review', feedback: gap.evidence, gap, cause }),
  }
  const item = {
    question: { mode: 'single', prompt: '$(-3)^2 = ?$', options: ['-9', '9'], answer: 'B' },
    state: { answer: 'A' },
    chat: [],
    events: [],
  }
  const captures = []
  const review = () => grade({ ai, item, captures, config: { adaptive: true, topic: '乘方' } })
  const bare = await review()
  assert.equal(bare.gap, undefined)
  assert.equal(bare.cause, undefined)
  item.state.answer = 'B'
  item.events.push({ type: 'stroke', layer: 'draft', page: 1, at: 5 })
  captures.push({ layer: 'draft', page: 1, at: 4, final: true, url: 'data:image/png;base64,YQ==' })
  const stale = await review()
  assert.equal(stale.gap, undefined)
  assert.equal(stale.cause, undefined)
  captures[0].at = 5
  const result = await review()
  assert.equal(result.correct, true)
  assert.equal(result.mastery, 'review')
  assert.deepEqual(result.gap, gap)
  assert.deepEqual(result.cause, cause)
  item.events.push({ type: 'clear', layer: 'draft', page: 1, at: 6 })
  captures[0].at = 6
  assert.equal((await review()).cause, undefined)
})

test('repair answers can reveal a cause without starting another repair or sharing personal notes', async () => {
  const cause = { code: 'unit', evidence: '把 2 m 写成了 20 cm。' }
  const item = {
    question: { mode: 'text', prompt: '2 m 是多少厘米？', answer: '200 cm' },
    path: { phase: 'repair', focus: '长度换算', origin: 0 },
    attribution: { codes: ['sign'], note: '我的私人备注' },
    state: { answer: '2 m = 20 cm' }, chat: [], events: [],
  }
  const ai = { ask(_, { system, prompt }) {
    assert.match(system, /cause/)
    assert.ok(!prompt.includes(item.attribution.note))
    return JSON.stringify({
      correct: false, reasoningValid: null, mastery: 'review', feedback: cause.evidence,
      gap: { focus: '十进制', evidence: cause.evidence }, cause,
    })
  } }
  const result = await grade({ ai, item, config: { adaptive: true }, regrade: true })
  assert.equal(result.gap, undefined)
  assert.deepEqual(result.cause, cause)
})

test('a return answer can repeat the same error under a different name', async () => {
  const focus = '负数乘负数的符号法则'
  const gap = { focus: '负负得正', evidence: '去括号时把 -2(-3) 写成 -6。', sameFocus: true }
  const ai = {
    ask: () => JSON.stringify({ correct: false, reasoningValid: false, mastery: 'review', feedback: gap.evidence, gap }),
  }
  const item = {
    question: { mode: 'text', prompt: '求 -2(x-3) = 0 中的 x。', answer: '3' },
    path: { phase: 'return', focus, origin: 0 },
    state: { answer: '负负仍然是负，所以 -2x-6=0，x=-3。' },
    chat: [],
    events: [],
  }
  const result = await grade({ ai, item, config: { adaptive: true, topic: '一元一次方程' } })
  assert.deepEqual(result.gap, { focus, evidence: gap.evidence })
})
