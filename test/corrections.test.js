import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const problem = {
  subject: '数学', tags: ['加法'], title: '口算',
  question: { mode: 'single', kind: '单选题', prompt: '1 + 1 = ?', options: ['2', '3'], answer: 'B', solution: '旧解析' },
}
const report = { category: '参考答案', note: '请核对', excluded: true }
const clock = { timeZone: 'Asia/Shanghai' }

async function answer(call, item) {
  const url = '/items/' + item.id
  const saved = await call(url, {
    saveId: 'answer', revision: item.revision, state: { ...item.state, answer: 'A', elapsed: 32000 },
  }, 'PUT')
  return (await call(url + '/grade', { revision: saved.revision, local: true })).item
}

test('a private correction keeps the question, updates evidence and retries, and can be undone', async t => {
  const calls = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, input) {
      calls.push(input)
      return JSON.stringify(calls.length === 1 ? { solution: '相加得 2。' } :
        { verdict: 'issue', correct: true, explanation: '原参考有误。', answer: 'A' })
    },
  }))
  const teacher = client(), student = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  await student('/register', { username: 'student', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  await student('/join', await teacher('/spaces/' + id + '/invite', { role: 'viewer' }))
  const library = '/spaces/' + id + '/materials'
  const material = await teacher(library, problem)
  const study = '/study/' + id
  const current = async () => (await student(study + '/trends', clock)).weeks.at(-1)
  const skill = async () => (await student('/roadmap/' + id)).nodes[0]
  const { session, item } = await student(study, { config: { count: 1 }, materialId: material.id })
  const path = '/items/' + item.id + '/correction'
  const edit = async (source, action, other) =>
    (await student(path, { ...report, revision: source.revision, action, ...other })).item
  await assert.rejects(edit(item, 'review'), { status: 400 })
  const marked = await edit(item, 'report')
  const original = await answer(student, marked)
  assert.equal(original.result.correct, false)
  assert.equal((await current()).count, 0)
  assert.equal((await skill()).status, 'unseen')
  await assert.rejects(teacher(path, { action: 'review', ...report, revision: original.revision }), { status: 404 })
  await assert.rejects(edit(marked, 'review'), { status: 409 })
  assert.equal(calls.length, 0)
  const reviewed = await edit(original, 'review')
  assert.equal(calls.length, 2)
  assert.equal(reviewed.correction.review.answer, 'A')
  assert.deepEqual(reviewed.result, original.result)
  const reference = { prompt: item.question.prompt, answer: 'A', solution: '相加得 2。' }
  await assert.rejects(edit(reviewed, 'resolve', { decision: 'keep', reference }), { status: 400 })
  const resolved = await edit(reviewed, 'resolve', { decision: 'correct', reference })
  assert.equal(resolved.excluded, false)
  assert.equal(resolved.submittedAt, original.submittedAt)
  assert.deepEqual(resolved.state, original.state)
  assert.equal(resolved.question.answer, 'A')
  assert.deepEqual((await current()).independent, { count: 1, hits: 1, total: 1 })
  assert.equal((await skill()).evidence[0].outcome, 'correct')
  assert.equal((await teacher(library + '/' + material.id)).question.answer, 'B')

  const revised = { prompt: '2 + 1 = ?', answer: 'B', solution: '相加得 3。' }
  const updated = await edit(resolved, 'resolve', { decision: 'keep', reference: revised })
  assert.equal(updated.question.prompt, problem.question.prompt)
  assert.equal(updated.question.answer, 'A')
  const retry = await student(study + '/retry', { itemIds: [item.id] })
  assert.equal(retry.item.question.prompt, revised.prompt)
  assert.equal(retry.item.question.answer, revised.answer)
  assert.equal(retry.item.correction, null)
  const restored = await edit(updated, 'restore')
  assert.deepEqual(restored.result, original.result)
  assert.deepEqual((await student('/practice/' + session.id)).item.question, item.question)
  assert.equal((await skill()).retryId, item.id)
  assert.equal((await current()).independent.hits, 0)
  assert.equal((await student('/practice/' + retry.session.id)).item.question.prompt, revised.prompt)
})

test('an excluded solution still makes its retry a repeat and manual reasoning stays separate', async t => {
  // Authored questions may still require working alongside a selected answer.
  const { client } = await setup(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const material = await learner('/spaces/' + space + '/materials', {
    ...problem, question: { ...problem.question, prompt: '一加一等于几？请说明理由。', answer: 'A' },
  })
  const study = '/study/' + space
  const { item } = await learner(study, { config: { count: 1 }, materialId: material.id })
  const graded = await answer(learner, item)
  const path = '/items/' + item.id
  const changed = await learner(path + '/correction', {
    revision: graded.revision, action: 'resolve', ...report, decision: 'correct',
  })
  const week = async () => (await learner(study + '/trends', clock)).weeks.at(-1)
  assert.equal((await week()).self.hits, 1)
  await learner(path + '/correction', { revision: changed.item.revision, action: 'report', ...report })
  const retry = await learner(path + '/retry', {})
  await answer(learner, retry.item)
  const stats = await week()
  assert.equal(stats.repeat.hits, 1)
  assert.equal(stats.independent.count, 0)
  assert.equal(stats.self.count, 0)
})
