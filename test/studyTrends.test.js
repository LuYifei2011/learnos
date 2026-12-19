import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }

async function card(user, space, subject) {
  return user('/cards/' + space, {
    card: { kind: 'basic', subject, topic: '私有考点', front: '私有问题', back: '私有答案' },
  })
}

function review(user, space, { id, revision }, rating) {
  return user('/cards/' + space + '/' + id + '/review', { ...clock, revision, rating })
}

async function answer(user, space, title, topic, value, elapsed, { subject = '数学', help, self } = {}) {
  const question = self ? { kind: '简答', mode: 'text', prompt: title, answer: '略' }
    : { kind: '判断', mode: 'single', prompt: title, options: ['对', '错'], answer: 'A' }
  const { id } = await user('/spaces/' + space + '/materials', { subject, title, tags: [topic], question })
  const { item, session } = await user('/study/' + space, { materialId: id, config: { count: 1 } })
  const url = '/items/' + item.id
  if (help) await user(url + '/chat', { message: '给个提示', requestId: 'hint' })
  const { revision } = await user(url, {
    saveId: item.id, revision: item.revision, state: { ...item.state, answer: value, elapsed },
  }, 'PUT')
  let graded = await user(url + '/grade', { revision, local: true })
  if (self) graded = await user(url + '/self', { revision: graded.item.revision, mastery: 'mastered' })
  return { sessionId: session.id, itemId: item.id, revision: graded.item.revision }
}

test('weekly comparisons use local days and independent new questions across the whole history', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-07T09:00+08:00') })
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ reply: '先看定义。' }) }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const path = '/study/' + id + '/trends'
  const submit = (...args) => answer(learner, id, ...args)
  const baseline = await submit('斜率判断', 'tan', 'A', 10000)
  await learner('/spaces/' + id + '/materials', {
    title: '术语', subject: '数学', meta: { roadmap: { topic: '正切', aliases: ['tan'] } },
  })
  t.mock.timers.setTime(Date.parse('2026-12-13T23:59+08:00'))
  await submit('正弦值域', '正弦', 'A', 20000)
  t.mock.timers.tick(120000)
  await submit('斜率判断', 'tan', 'A', 5000)
  await submit('看图求值', '正切', 'A', 8000, { help: true })
  await submit('化简', '正切', '推导', 12000, { self: true })
  const miss = await submit('正切定义域', '正切', 'B', 30000)
  await submit('正切周期', '正切', 'B', 15000)
  await submit('正弦周期', '正弦', 'A', 25000)
  await submit('斜率判断', '速度', 'A', 3000, { subject: '物理' })

  const read = (more = {}) => learner(path, { ...clock, subject: '数学', ...more })
  const { week, earliestWeek, weeks, days, kinds, records, changes } = await read()
  assert.equal(week, '2026-12-14')
  assert.equal(earliestWeek, '2026-12-07')
  assert.equal(weeks.at(-2).activeDays, 2)
  assert.deepEqual(days[0], { date: '2026-12-14', count: 6, elapsed: 95000 })
  const current = weeks.at(-1)
  assert.deepEqual(current.independent, { count: 3, hits: 1, total: 3 })
  assert.equal(current.repeat.hits, 1)
  assert.equal(current.assisted.hits, 1)
  assert.deepEqual(current.self, { count: 1, hits: 0, total: 0 })
  assert.deepEqual(current.day, { count: 1, hits: 1, total: 1 })
  assert.deepEqual(current.weekRetention, { count: 1, hits: 0, total: 1 })
  assert.deepEqual(current.recurrence, { count: 1, hits: 1, total: 1 })
  assert.equal(records.find(r => r.retention === 'week').previous.sessionId, baseline.sessionId)
  assert.equal(records.find(r => r.recurrence).previous.sessionId, miss.sessionId)
  assert.deepEqual(kinds, [{
    subject: '数学', kind: '判断', count: 3, elapsed: 70000, previousCount: 2, previousElapsed: 30000,
  }])
  assert.deepEqual(changes.map(c => [c.topic, c.from, c.to, c.evidence.sessionId]),
    [['正切', 'verify', 'review', miss.sessionId]])
  const prior = await read({ week: '2026-12-07' })
  const earlier = prior.changes.find(c => c.topic === '正切')
  assert.equal(earlier.to, 'verify')
  assert.equal(earlier.practiceStatus, 'review')
  assert.equal(prior.changes.find(c => c.topic === '正弦').practiceStatus, 'verify')
  assert.equal((await read({ subject: '' })).weeks.at(-1).independent.hits, 2)
  assert.equal((await read({ timeZone: 'UTC' })).week, '2026-12-07')
  await assert.rejects(read({ week: '2026-12-15' }), { status: 400 })

  // Later mastery removes the follow-up suggestion, not the original evidence.
  t.mock.timers.setTime(Date.parse('2026-12-21T09:00+08:00'))
  for (const title of ['正切图像', '特殊角的正切', '正切符号']) await submit(title, '正切', 'A', 10000)
  const past = await read({ week })
  assert.equal(past.changes[0].to, 'review')
  assert.equal(past.changes[0].evidence.sessionId, miss.sessionId)
  assert.equal(past.changes[0].practiceStatus, undefined)
  await learner('/roadmap/' + id + '/study', { subject: '数学', topic: '正弦', excluded: true })
  const updated = await read({ week: '2026-12-07' })
  assert.deepEqual(updated.changes.filter(c => c.practiceStatus), [])
})

test('weekly recall counts the first rating per card and local day separately from practice', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-13T22:00+08:00') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const read = (more = {}) => user('/study/' + id + '/trends', { ...clock, ...more })
  const forgotten = await review(user, id, await card(user, id, '数学'), 'again')
  t.mock.timers.tick(3600000)
  const retried = await review(user, id, forgotten, 'good')
  t.mock.timers.tick(3600000)
  await review(user, id, retried, 'hard')
  await review(user, id, await card(user, id, '物理'), 'good')

  const { weeks, subjects, earliestWeek } = await read()
  assert.equal(earliestWeek, '2026-12-07')
  assert.ok(subjects.includes('物理'))
  assert.deepEqual(weeks.at(-2).recall, { total: 1, hits: 0, hard: 0, again: 1 })
  assert.deepEqual(weeks.at(-1).recall, { total: 2, hits: 1, hard: 1, again: 0 })
  assert.equal(weeks.at(-1).count, 0)
  assert.equal(weeks.at(-1).independent.total, 0)
  const math = { subject: '数学' }
  assert.equal((await read(math)).weeks.at(-1).recall.hits, 0)
  assert.deepEqual((await read({ ...math, timeZone: 'UTC' })).weeks.at(-1).recall,
    { total: 1, hits: 0, hard: 0, again: 1 })
})

test('a private weekly summary sends only aggregate statistics and rejects a stale report', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-14T10:00+08:00') })
  const calls = []
  let duringSummary
  const { client } = await setup(t, () => ({
    async ask(_, { prompt }) {
      calls.push(JSON.parse(prompt))
      await duringSummary?.()
      return JSON.stringify({ summary: '建议隔天换一道新题。' })
    },
  }))
  const owner = client(), other = client()
  await owner('/register', { username: 'owner', password: 'test-pass' })
  await other('/register', { username: 'other', password: 'test-pass' })
  const { id } = await owner('/spaces', { name: '共享空间' })
  const path = '/study/' + id + '/trends'
  const summary = path + '/summary'
  const { sessionId, itemId, revision } = await answer(owner, id, '私有题面', '私有考点', 'B', 12000)
  await review(owner, id, await card(owner, id, '数学'), 'good')
  await assert.rejects(other(summary, clock), { status: 404 })
  await other('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const shared = await other(path, clock)
  assert.equal(shared.records.length, 0)
  assert.equal(shared.weeks.at(-1).recall.total, 0)
  await assert.rejects(other(summary, clock), { status: 400 })
  assert.equal((await owner(path, clock)).records[0].sessionId, sessionId)
  assert.equal(calls.length, 0)
  assert.equal((await owner(summary, { ...clock, subject: '数学', records: ['私有内容'] })).summary, '建议隔天换一道新题。')
  assert.equal(calls[0].selected.independent.total, 1)
  const prompt = JSON.stringify(calls[0])
  assert.doesNotMatch(prompt, /私有|数学|共享空间|参考答案|recall/)
  assert.ok(!prompt.includes(sessionId) && !prompt.includes(itemId))
  duringSummary = () => owner('/items/' + itemId + '/correction', {
    revision, action: 'report', category: '参考答案', excluded: true,
  })
  await assert.rejects(owner(summary, clock), { status: 409 })
  const after = await owner(path, clock)
  assert.equal(after.weeks.at(-1).count, 0)
  assert.deepEqual(after.changes, [])
})

test('a backdated exam changes the opening state of later weeks without adding practice attempts', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-14T10:00+08:00') })
  const { client } = await setup(t, () => ({
    ask: () => JSON.stringify({ reply: '核对考卷', exam: { title: '月考', items: [
      { number: '3', subject: '数学', topic: '正切', outcome: 'wrong', evidence: '漏写负号' },
    ] } }),
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  await answer(user, id, '正切周期', '正切', 'A', 10000)
  const path = '/study/' + id + '/trends'
  const requestId = 'paper'
  const { id: threadId, pairs } = await user('/assistant/' + id, { requestId, exam: true, message: '分析月考' })
  const update = input => user('/assistant/' + id + '/' + threadId + '/exam', { requestId, ...input }, 'PUT')
  const at = Date.parse('2026-12-05T10:00+08:00')
  const exam = await update({ ...pairs[0].exam, confirmed: true, at })
  const past = await user(path, { ...clock, week: '2026-11-30' })
  assert.equal(past.weeks.at(-1).count, 0)
  assert.deepEqual(past.changes[0].evidence, { kind: 'exam', title: '月考', number: '3', threadId, requestId, at })
  assert.equal((await user(path, clock)).changes[0].from, 'review')
  await update({ revision: exam.revision, confirmed: false })
  assert.equal((await user(path, clock)).changes[0].from, 'unseen')
})
