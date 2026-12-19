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
  const ai = {
    ask: () => JSON.stringify({ correct: false, reasoningValid: false, mastery: 'review', feedback: gap.evidence, gap }),
  }
  const item = {
    question: { mode: 'single', prompt: '$(-3)^2 = ?$', options: ['-9', '9'], answer: 'B' },
    state: { answer: 'A' },
    chat: [],
    events: [],
  }
  const captures = []
  const review = () => grade({ ai, item, captures, config: { adaptive: true, topic: '乘方' } })
  assert.equal((await review()).gap, undefined)
  item.state.answer = 'B'
  item.events.push({ type: 'stroke', layer: 'draft', page: 1, at: 5 })
  captures.push({ layer: 'draft', page: 1, at: 4, final: true, url: 'data:image/png;base64,YQ==' })
  assert.equal((await review()).gap, undefined)
  captures[0].at = 5
  const result = await review()
  assert.equal(result.correct, true)
  assert.equal(result.mastery, 'review')
  assert.deepEqual(result.gap, gap)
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
