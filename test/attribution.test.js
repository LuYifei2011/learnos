import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }

async function submit(user, item, answer, local) {
  const url = '/items/' + item.id
  const { revision } = await user(url, {
    saveId: item.id, revision: item.revision, state: { ...item.state, answer },
  }, 'PUT')
  return (await user(url + '/grade', { revision, local })).item
}

test('private causes follow the original mistake through exclusion, correction and restoration', async t => {
  const calls = []
  const { client } = await setup(t, () => ({
    ask(_, input) {
      calls.push(input)
      return JSON.stringify({ reply: '先核对单位。' })
    },
  }))
  const owner = client(), learner = client()
  await owner('/register', { username: 'teacher', password: 'test-pass' })
  await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await owner('/spaces', { name: '班级' })
  await learner('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const material = await owner('/spaces/' + id + '/materials', {
    subject: '物理', tags: ['位移'], title: '方向和长度',
    question: { mode: 'single', kind: '选择', prompt: '向东为正，向西走 2 米的位移是多少厘米？',
      options: ['20', '-200'], answer: 'B' },
  })
  const study = '/study/' + id
  const { item } = await learner(study, { config: { count: 1 }, materialId: material.id })
  const url = '/items/' + item.id
  const path = url + '/attribution'
  const attribution = { codes: ['unit', 'sign'], note: '先统一为厘米，再标方向' }
  const save = async (source, value) => (await learner(path, { revision: source.revision, attribution: value })).item
  const history = async () => (await learner(study)).flatMap(s => s.items).find(i => i.id === item.id).attribution
  const correct = async (source, action, extra) => (await learner(url + '/correction', {
    revision: source.revision, category: '评分理由', action, ...extra,
  })).item
  const wrong = await submit(learner, item, 'A', true)
  await assert.rejects(owner(path, { revision: wrong.revision, attribution }), { status: 404 })
  for (const codes of [['unit', 'unit'], ['invalid'], ['reading', 'sign', 'unit', 'concept']])
    await assert.rejects(save(wrong, { codes }), { status: 400 })
  const saved = await save(wrong, attribution)
  assert.deepEqual(saved.attribution, attribution)
  assert.deepEqual(await history(), attribution)
  assert.deepEqual((await owner(study + '/causes', clock)).records, [])
  assert.deepEqual((await owner(study + '/causes', clock)).records, [])
  await assert.rejects(save(wrong, null), { status: 409 })
  await learner(url + '/chat', { requestId: 'question', message: '如何自查？' })
  assert.equal(calls.length, 1)
  assert.ok(!JSON.stringify([calls, await learner('/roadmap/' + id)]).includes(attribution.note))

  const excluded = await correct(saved, 'report', { excluded: true })
  assert.equal(excluded.attribution, undefined)
  assert.equal(await history(), undefined)
  await assert.rejects(save(excluded, null), { status: 400 })
  const resolved = await correct(excluded, 'resolve', { decision: 'correct' })
  assert.equal(resolved.attribution, undefined)
  assert.equal(await history(), undefined)
  await assert.rejects(save(resolved, attribution), { status: 400 })
  const restored = await correct(resolved, 'restore')
  assert.deepEqual(restored.attribution, attribution)
  const retry = await learner(study + '/retry', { itemIds: [item.id] })
  assert.equal((await submit(learner, retry.item, 'A', true)).attribution, undefined)
  await save(restored, null)
  assert.equal(await history(), undefined)
})

test('a right answer with a flawed derivation can be annotated and relabeled', async t => {
  const { client } = await setup(t, () => ({
    ask: () => JSON.stringify({ correct: true, reasoningValid: false, mastery: 'review', feedback: '推导有误。' }),
  }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const material = await learner('/spaces/' + id + '/materials', {
    subject: '数学', title: '求平方', tags: ['乘方'],
    question: { mode: 'text', kind: '简答', prompt: '计算 (-3)² 并说明理由', answer: '9' },
  })
  const { item } = await learner('/study/' + id, { config: { count: 1 }, materialId: material.id })
  const graded = await submit(learner, item, '(-3) × 3 = 9', false)
  const save = async ({ revision }, codes) =>
    (await learner('/items/' + item.id + '/attribution', { revision, attribution: { codes } })).item
  const tagged = await save(graded, ['reading', 'concept', 'reasoning'])
  const revised = await save(tagged, ['sign'])
  assert.deepEqual(revised.attribution.codes, ['sign'])
  assert.deepEqual(revised.result, graded.result)
})

async function practice(learner, space, title, { subject = '物理', answer = 'B', retry, hint, codes = ['sign'] } = {}) {
  const study = '/study/' + space
  const material = !retry && await learner('/spaces/' + space + '/materials', {
    subject, title, tags: ['向量'],
    question: { mode: 'single', kind: '判断', prompt: title, options: ['对', '错'], answer: 'A' },
  })
  const { item, session } = retry
    ? await learner(study + '/retry', { itemIds: [retry] })
    : await learner(study, { config: { count: 1 }, materialId: material.id })
  const url = '/items/' + item.id
  if (hint) await learner(url + '/chat', { requestId: 'help', message: '提示一下' })
  const graded = await submit(learner, item, answer, true)
  const result = answer === 'A' ? graded : (await learner(url + '/attribution', {
    revision: graded.revision, attribution: { codes },
  })).item
  return { id: item.id, session: session.id, revision: result.revision }
}

test('recurrences use earlier local days and separate original retries from new independent questions', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T23:59:59+08:00') })
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ reply: '画图看看。' }) }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const answer = (title, options) => practice(learner, id, title, options)
  const read = async (zone = clock) => (await learner('/study/' + id + '/causes', zone)).records
  const original = await answer('位移方向')
  t.mock.timers.tick(500)
  const baseline = await answer('重力方向', { codes: ['sign', 'other'] })
  t.mock.timers.tick(1500)
  const other = await answer('向量取反', { subject: '数学' })
  const repeated = await answer('', { retry: original.id })
  const second = await answer('速度方向', { codes: ['sign', 'other'] })
  t.mock.timers.tick(1000)
  const third = await answer('加速度方向')
  t.mock.timers.tick(1000)
  const retry = await answer('', { retry: original.id, answer: 'A' })
  t.mock.timers.tick(1000)
  const fresh = await answer('受力方向', { answer: 'A' })
  t.mock.timers.tick(1000)
  await answer('合力方向', { hint: true })

  const records = await read()
  const find = item => records.find(r => r.itemId === item.id)
  assert.deepEqual(find(other).recurrences, [])
  assert.deepEqual(find(repeated).recurrences, [])
  for (const row of [find(second), find(third)]) {
    assert.equal(row.recurrences[0].previous.sessionId, baseline.session)
    assert.deepEqual(row.recurrences.map(r => r.code), ['sign'])
  }
  assert.ok((await read({ timeZone: 'UTC' })).every(r => !r.recurrences.length))
  assert.equal(find(original).retry.sessionId, retry.session)
  assert.equal(find(original).followUp.sessionId, fresh.session)
  assert.equal(find(original).followUp.correct, true)
  const exclude = item => learner('/items/' + item.id + '/correction', {
    revision: item.revision, category: '参考答案', action: 'report', excluded: true,
  })
  await exclude(fresh)
  await exclude(baseline)
  const revised = await read()
  assert.equal(revised.find(r => r.itemId === second.id).recurrences[0].previous.sessionId, original.session)
  const updated = revised.find(r => r.itemId === original.id)
  assert.equal(updated.followUp.sessionId, third.session)
  assert.equal(updated.followUp.correct, false)
  assert.equal(updated.retry.sessionId, retry.session)
})

test('a backdated mixed paper only contributes confirmed causes and withdrawal recalculates later mistakes', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-16T10:00+08:00') })
  const cause = { code: 'sign', evidence: '漏写负号' }
  const items = ['数学', '物理'].map(subject => ({
    number: '1', subject, topic: '向量', outcome: 'wrong', evidence: '方向写反', cause,
  }))
  const { client } = await setup(t, () => ({
    ask: () => JSON.stringify({ reply: '核对卷面。', exam: { title: '联考', items } }),
  }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const read = async () => (await learner('/study/' + id + '/causes', clock)).records
  const later = await practice(learner, id, '瞬时速度方向')
  const path = '/assistant/' + id
  const requestId = 'paper'
  const { id: threadId, pairs } = await learner(path, { requestId, message: '分析联考', exam: true })
  const update = body => learner(path + '/' + threadId + '/exam', { requestId, ...body }, 'PUT')
  const at = Date.parse('2026-12-09T10:00+08:00')
  const exam = await update({ ...pairs[0].exam, at, confirmed: true })
  assert.deepEqual((await read())[0].recurrences, [])
  const attribute = {
    revision: exam.revision, action: 'attribute', subject: '物理', number: '1', attribution: { codes: ['sign'] },
  }
  const saved = await update(attribute)
  await assert.rejects(update({ ...attribute, attribution: null }), { status: 409 })
  const records = await read()
  const { previous } = records[0].recurrences[0]
  assert.deepEqual([previous.threadId, previous.requestId, previous.number], [threadId, requestId, '1'])
  assert.equal(records.find(r => r.kind === 'exam' && r.subject === '物理').followUp.sessionId, later.session)
  assert.equal(records.find(r => r.subject === '数学').attribution, undefined)
  await update({ revision: saved.revision, confirmed: false })
  assert.deepEqual((await read()).map(r => [r.itemId, r.recurrences]), [[later.id, []]])
})
