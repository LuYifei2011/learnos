import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { structured, grade } from '../server/tutor.js'
import { checkAIMath } from '../server/aiMath.js'
import { variation } from '../server/variation.js'

test('escaped whitespace in math, invisible DEL and broken TeX are rejected after JSON decoding', async () => {
  for (const payload of [
    String.raw`{"cards":[{"back":"$\rm Na_2O_2$"}]}`,
    String.raw`{"board":[{"text":"$\text{Mg}$"}]}`,
    String.raw`{"feedback":"$\u007fmathrm{Ca^{2+}}$"}`,
    String.raw`{"blocks":[{"type":"math","latex":"\\frac{2}{"}]}`,
    String.raw`{"text":"公式 \\(\\unknowncommand{x}\\)"}`,
  ]) {
    await assert.rejects(structured({ ask: () => payload }, 'u', '', {}), { status: 502 })
  }
  checkAIMath({ text: '缩进\t文字\n' + String.raw`$\mathrm{Mg}^{2+}$` + ' 和 ' + '`$\\notACommand$`' })
})

test('a bad formula cannot be published in the streamed prefix or persisted as a card', async t => {
  const q = { title: '运算', subject: '数学', tags: ['加法'],
    question: { mode: 'text', kind: '计算题', prompt: '1+1', answer: '2', solution: '$\\frac{2}{$' } }
  const { client } = await setup(t, () => ({
    ask(_, { onDelta, task }) {
      if (task === 'cards') return JSON.stringify({ cards: [{ kind: 'basic', front: '计算', back: '$\text{Na}$' }] })
      const json = JSON.stringify({ items: [q, q] })
      onDelta(json)
      return json
    },
  }))
  const user = client(), space = (await user('/me')).spaces[0].id
  const path = '/study/' + space
  await assert.rejects(user(path, { config: { subject: '数学', topic: '加法', source: 'generate', worksheet: true, count: 2 } }), { status: 502 })
  assert.deepEqual(await user(path), [])
  await assert.rejects(user('/cards/' + space + '/generate', { subject: '化学', topic: '元素', kind: 'basic', count: 1 }), { status: 502 })
})

test('sheet slots rotate the requested kinds and focus order without repeating a recent campus setting', async t => {
  const request = '校园英语短文，分别考查名词、形容词和动词，顺序打乱。'
  const config = { source: 'generate', worksheet: true, subject: '英语', topic: '词性', kind: '填空题、解答题', request, count: 3 }
  let batch
  const { client } = await setup(t, () => ({
    ask(_, { task, prompt }) {
      assert.equal(task, 'worksheet')
      batch = JSON.parse(prompt).slots
      return JSON.stringify({ items: batch.map(({ number, topic, subject, kind }) => ({
        title: topic, subject, tags: [topic], question: { kind, mode: 'text', prompt: '第' + number + '题', answer: 'go' },
      })) })
    },
  }))
  const user = client()
  await user('/study/' + (await user('/me')).spaces[0].id, { config })
  assert.deepEqual(batch.map(s => s.kind), ['填空题', '解答题', '填空题'])
  assert.equal(new Set(batch.map(s => s.design.focusOrder.join())).size, 3)
  assert.equal(new Set(batch.map(s => s.design.scene)).size, 3)
  const design = variation(config, [{ prompt: 'Our charity sale is next week.' }])
  assert.notEqual(design.scene, batch[0].design.scene)
  assert.equal(variation({ ...config, request: '分别考查名词、形容词和动词，不要打乱' }, []), undefined)
})

test('basic grading routes only unassisted simple work and never a regrade', async () => {
  const tasks = []
  const ai = { ask(_, request) {
    tasks.push(request.task)
    return JSON.stringify({ correct: false, reasoningValid: false, feedback: '再检查符号', mastery: 'review' })
  } }
  const item = { subject: '数学', tags: ['计算'], events: [], chat: [], state: { answer: '3' },
    question: { mode: 'text', level: '基础', prompt: '1+1', answer: '2' } }
  const input = { ai, item, config: { request: '' } }
  await grade(input)
  await grade({ ...input, regrade: true })
  item.question.requiresReasoning = true
  await grade(input)
  assert.deepEqual(tasks, ['basicGrading', 'grading', 'grading'])
})

test('a corrupt optional board cannot discard a usable grade or bypass feedback validation', async () => {
  const item = { subject: '化学', tags: ['离子'], events: [], chat: [], state: { answer: '得电子' },
    question: { mode: 'text', prompt: '如何形成阳离子？', answer: '失电子' } }
  const reply = { correct: false, reasoningValid: false, mastery: 'review', feedback: '电子得失方向写反了。',
    board: [{ type: 'write', text: '先看电荷' }, { type: 'write', text: '中性 $\x1b$' }] }
  let calls = 0
  const input = { item, config: { request: '' }, ai: { ask() { calls++; return JSON.stringify(reply) } } }
  const result = await grade(input)
  assert.equal(result.board, undefined)
  assert.equal(result.correct, false)
  assert.ok(result.feedback.startsWith(reply.feedback))
  assert.equal(calls, 1)
  reply.feedback = '$\\badCommand$'
  await assert.rejects(grade(input), { status: 502 })
})
