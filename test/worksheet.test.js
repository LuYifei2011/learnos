import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { historyGroups } from '../shared/study.js'

const base = { source: 'generate', worksheet: true, subject: '数学', topic: '乘方' }
const question = n => ({
  subject: '数学', tags: ['乘方'], title: '计算',
  question: { mode: 'blanks', kind: '填空', prompt: `$(-${n})^2=$ ___`, answer: [String(n * n)] },
})
const stroke = {
  type: 'stroke', layer: 'draft', page: 1, tool: 'pen', at: 100,
  width: 100, height: 100, size: 2, color: '#000000', points: [[0.5, 0.5, 0.5, 0]],
}

test('disputed worksheet answers remain viewable but leave history mistakes, assistant evidence and followup plans', async t => {
  let learning
  const { client } = await setup(t, () => ({ ask(_, { prompt }) {
    const data = JSON.parse(prompt)
    if (data.slots) return JSON.stringify({ items: [question(2), question(3)] })
    if (data.paper) return JSON.stringify({ reply: '练习乘方。', practice: {
      plan: [{ topic: '乘方', count: 1, goal: '符号判断', evidence: ['2'] }],
    } })
    learning = data.learning
    if (!data.study) return JSON.stringify({ studyQuery: { kind: 'mistakes' } })
    return JSON.stringify({ reply: '回看错题。' })
  } }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const { session } = await user('/study/' + space, { config: { ...base, count: 2 } })
  const path = '/practice/' + session.id
  for (const position of [0, 1]) {
    const { item } = await user(path + '/open', { position })
    await user('/items/' + item.id, { revision: 0, saveId: 'answer', state: { ...item.state, answer: ['0'] } }, 'PUT')
  }
  const result = await user(path + '/submit', { revisions: [1, 1], local: true })
  const [first, second] = result.session.items
  const correct = (revision, options) => user('/items/' + first.id + '/correction', {
    revision, category: '参考答案', note: '', ...options,
  })
  const report = await correct(first.revision, { action: 'report', excluded: true })
  const groups = async () => {
    const [session] = await user('/study/' + space)
    return historyGroups(session.items.map(i => ({ ...i, session })), '', '')
  }
  const history = await groups()
  assert.deepEqual(history.disputes.map(i => i.id), [first.id])
  assert.deepEqual(history.mistakes.map(i => i.id), [second.id])
  assert.deepEqual(history.review.map(i => i.id), [second.id])
  const { pairs } = await user('/assistant/' + space, { message: '查询错题', scope: 'space', requestId: 'mistakes' })
  assert.equal(learning.totals.wrong, 1)
  assert.deepEqual(pairs[0].study.items.map(i => i.target.position), [1])
  const plan = () => user('/planning/' + space, { followupOf: session.id })
  const proposal = await plan()
  assert.equal(proposal.config.count, 1)
  assert.deepEqual(proposal.paper.items.map(i => i.number), ['2'])
  await correct(report.item.revision, { action: 'resolve', decision: 'keep' })
  const restored = await groups()
  assert.deepEqual(restored.resolved.map(i => i.id), [first.id])
  assert.equal(restored.mistakes.length, 2)
  assert.deepEqual((await plan()).paper.items.map(i => i.number), ['1', '2'])
})

test('handing in a worksheet locks every answer, keeps ink evidence and resumes only unfinished grades', async t => {
  const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  let grades = 0
  let call
  const { client } = await setup(t, () => ({
    ask(_user, input) {
      const data = JSON.parse(input.prompt)
      if (data.slots) return JSON.stringify({ items: [question(2), question(3), question(4)] })
      if (data.message) return JSON.stringify({ reply: '想想底数。' })
      grades++
      call = { data, images: input.images }
      if (grades === 1) throw Object.assign(Error('上游暂时不可用'), { status: 502 })
      return JSON.stringify({
        correct: true, reasoningValid: false, mastery: 'review', feedback: '过程里写错了符号。',
        gap: { focus: '负数相乘', evidence: '两个负数的积写成负数。' },
      })
    },
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const { session, item } = await user('/study/' + space, { config: { ...base, count: 3 } })
  assert.equal(item.question.answer, undefined)
  const path = '/practice/' + session.id
  const q1 = '/items/' + item.id
  const state = { ...item.state, answer: ['4'], values: { slider: 4 } }
  const timeline = [
    { type: 'values', at: 98, patch: { values: { slider: 3 } } },
    { type: 'values', at: 99, patch: { values: state.values } },
  ]
  const events = [stroke,
    { type: 'undo', layer: 'draft', page: 1, at: 101 },
    { type: 'redo', layer: 'draft', page: 1, at: 102 },
  ]
  await user(q1, { revision: 0, saveId: 'one', events, timeline, state }, 'PUT')
  await user(q1 + '/chat', { message: '提醒我一下', requestId: 'hint' })
  await assert.rejects(user(q1 + '/grade', { revision: 1, regrade: true }), { status: 409 })
  await assert.rejects(user(path + '/submit', { revisions: [1, 0, 0] }), { status: 409 })
  const captures = [
    { at: 100, layer: 'draft', page: 1, final: false, url: 'data:image/png;base64,AQ==' },
    { at: 102, layer: 'draft', page: 1, final: true, url: picture },
  ]
  await user(q1 + '/captures', { revision: 1, captures }, 'PUT')
  const last = await user(path + '/open', { position: 2 })
  await user('/items/' + last.item.id, {
    revision: 0, saveId: 'last', state: { ...last.item.state, answer: ['16'] },
  }, 'PUT')
  await assert.rejects(user(path + '/submit', { revisions: [1, 0, 0] }), { status: 409 })
  const partial = await user(path + '/submit', { revisions: [1, 0, 1] })
  assert.ok(partial.error)
  assert.ok(partial.session.submittedAt)
  assert.equal(partial.session.items[1].result.skipped, true)
  assert.equal(partial.session.items[2].independent, true)
  const history = session => historyGroups(session.items.map(i => ({ ...i, session })), '', '')
  const waiting = history(partial.session)
  assert.deepEqual(waiting.pending.map(i => i.id), [item.id])
  assert.equal(waiting.open.length, 0)
  await assert.rejects(user(q1, {
    revision: partial.session.items[0].revision, saveId: 'change', state,
  }, 'PUT'), { status: 409 })
  const complete = await user(path + '/submit', {})
  assert.deepEqual(complete.item.question.answer, ['16'])
  assert.deepEqual(complete.session.items[2], partial.session.items[2])
  const first = complete.session.items[0].result
  assert.equal(first.assisted, true)
  assert.equal(first.mastery, 'review')
  assert.equal(first.gap.focus, '负数相乘')
  assert.deepEqual(history(complete.session).mistakes.map(i => i.id), [item.id])
  assert.deepEqual(call.images, [picture])
  assert.deepEqual(call.data.components, { slider: 4 })
  assert.equal(call.data.interactions, undefined)
  assert.equal(call.data.timeline, undefined)
  assert.equal(call.data.eventCount, undefined)
  const replay = (await user(path + '/open', { position: 0 })).item
  assert.deepEqual(replay.events, events)
  assert.deepEqual(replay.timeline.filter(e => e.type === 'values'), timeline)
  assert.equal(call.data.chat[0].reply, '想想底数。')
  await user(path + '/submit', {})
  assert.equal(grades, 2)
})

test('a topic excluded while streaming cannot be saved, and the sheet resumes with the new catalog', { timeout: 5000 }, async t => {
  const finish = Promise.withResolvers()
  t.after(() => finish.resolve())
  const { client } = await setup(t, () => ({
    async ask(_, { prompt, onDelta }) {
      const { slots, topicCatalog } = JSON.parse(prompt)
      if (slots[0].number === 1) {
        onDelta('{"items":[' + JSON.stringify(question(2)) + ',')
        await finish.promise
        return JSON.stringify({ items: [question(2), { ...question(3), tags: ['负数'] }] })
      }
      assert.deepEqual(topicCatalog, { 数学: ['乘方'] })
      return JSON.stringify({ items: [question(4)] })
    },
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  for (const topic of ['乘方', '负数'])
    await user('/spaces/' + space + '/materials', { subject: '数学', title: topic, tags: [topic] })
  const { session } = await user('/study/' + space, { config: { ...base, topic: '', count: 2 } })
  const path = '/practice/' + session.id
  await user('/roadmap/' + space + '/study', { subject: '数学', topic: '负数', excluded: true })
  finish.resolve()
  const partial = (await user(path)).session
  assert.equal(partial.generation.status, 'failed')
  assert.deepEqual(partial.items, session.items)
  await user(path + '/generate', {})
  const done = (await user(path)).session
  assert.equal(done.generation.status, 'done')
  assert.equal(done.items[0].id, session.items[0].id)
  assert.equal(done.items[1].prompt, question(4).question.prompt)
})

test('a truncated worksheet resumes from the first missing question while preserving ink and focus', { timeout: 5000 }, async t => {
  const cut = Promise.withResolvers(), finish = Promise.withResolvers()
  t.after(() => { cut.resolve(); finish.resolve() })
  const calls = []
  const { client } = await setup(t, () => ({
    async ask(_, { prompt, onDelta }) {
      const numbers = JSON.parse(prompt).slots.map(s => s.number)
      calls.push(numbers)
      if (calls.length === 1) {
        const first = question(1)
        first.question.solution = '把 "-1" 代入 $\\left\\{x^{2}\\right\\}$。'
        const prefix = '{"items":[' + JSON.stringify(first) + ',{"title":"'
        // Split even escaped quotes and TeX commands across streamed chunks.
        for (const c of prefix) onDelta(c)
        await cut.promise
        return prefix
      }
      if (calls.length <= 3) return JSON.stringify({ items: [question(1), question(3)] })
      onDelta('{"items":[' + JSON.stringify(question(2)) + ',')
      await finish.promise
      return JSON.stringify({ items: [question(2), question(3)] })
    },
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const { session, item } = await user('/study/' + space, { config: { ...base, count: 3 } })
  const path = '/practice/' + session.id
  const summary = async () => (await user(path + '?summary=1')).session
  assert.equal(session.items.length, 1)
  assert.equal(session.generation.status, 'generating')
  await user('/items/' + item.id, {
    revision: 0, saveId: 'one', state: { ...item.state, answer: ['1'] }, events: [stroke],
  }, 'PUT')
  await assert.rejects(user(path + '/open', { position: 1 }), { status: 409 })
  await assert.rejects(user(path + '/submit', { revisions: [1], local: true }), { status: 409 })
  cut.resolve()
  assert.equal((await summary()).generation.status, 'failed')
  const stranger = client()
  await stranger('/me')
  await assert.rejects(stranger(path + '/generate', {}), { status: 404 })
  const resume = () => user(path + '/generate', {})
  await resume() // Both attempts repeated question 1.
  assert.equal((await summary()).generation.status, 'failed')
  await Promise.all([resume(), resume()])
  const second = await user(path + '/open', { position: 1 })
  finish.resolve()
  const done = await summary()
  assert.equal(done.generation.status, 'done')
  assert.equal(done.currentId, second.item.id)
  await resume()
  assert.deepEqual(calls, [[1, 2, 3], [2, 3], [2, 3], [2, 3]])
  const restored = (await user(path + '/open', { position: 0 })).item
  assert.deepEqual(restored.events, [stroke])
  assert.deepEqual(restored.state.answer, ['1'])
})

test('worksheet warns about unselected choices even with ink and clears the warning after selection', async t => {
  const items = ['single', 'multiple'].map((mode, i) => ({
    ...question(i + 2),
    question: { mode, kind: '选择', prompt: '选出 ' + (i + 2), options: ['2', '3'], answer: i ? ['B'] : 'A' },
  }))
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ items }) }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const { session, item } = await user('/study/' + space, { config: { ...base, count: 2 } })
  const open = position => user('/practice/' + session.id + '/open', { position })
  await user('/items/' + item.id, { revision: 0, saveId: 'ink', state: item.state, events: [stroke] }, 'PUT')
  const next = await open(1)
  assert.equal(next.session.items[0].answered, true)
  assert.deepEqual(next.session.items.map(row => row.missingChoice), [true, true])
  await user('/items/' + next.item.id, {
    revision: 0, saveId: 'select', state: { ...next.item.state, answer: ['B'] },
  }, 'PUT')
  assert.deepEqual((await open(0)).session.items.map(row => row.missingChoice), [true, false])
})
