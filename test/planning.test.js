import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

test('exam planning includes only eligible mistakes and checks source numbers and revision before use', async t => {
  const items = ['wrong', 'correct', 'unknown', 'unstudied', 'wrong'].map((outcome, i) => ({
    subject: '数学', topic: '考点' + i, number: String(i + 1), outcome, evidence: '卷面记录',
  }))
  items[0].cause = { code: 'sign', evidence: '符号写反' }
  const draft = { reply: '请核对。', exam: { title: '月考', items } }
  let number = '1'
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      const { paper, requirements } = JSON.parse(prompt)
      if (!requirements) return JSON.stringify(draft)
      assert.deepEqual(paper.items.map(i => i.number), ['1'])
      assert.equal(paper.items[0].cause, undefined)
      assert.equal(paper.items[0].attribution, undefined)
      return JSON.stringify({
        reply: '两题验证', citations: ['invented'],
        practice: { plan: [{ topic: '考点0', count: 2, goal: '比较不同解法', evidence: [number] }] },
      })
    },
  }))
  const owner = client(), learner = client()
  await owner('/register', { username: 'owner', password: 'test-pass' })
  await learner('/register', { username: 'student', password: 'test-pass' })
  const { id } = await owner('/spaces', { name: '班级' })
  await learner('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const path = '/planning/' + id
  const thread = await learner('/assistant/' + id, { requestId: 'one', exam: true, message: '请分析' })
  const endpoint = '/assistant/' + id + '/' + thread.id + '/exam'
  thread.pairs[0].exam.items[0].attribution = { codes: ['reading'], note: '私人备注' }
  const record = await learner(endpoint, { ...thread.pairs[0].exam, requestId: 'one', confirmed: true }, 'PUT')
  await learner('/roadmap/' + id + '/study', { subject: '数学', topic: '考点4', excluded: true })
  const [{ ref, items: listed }] = await learner(path + '/exams')
  assert.deepEqual(listed.filter(i => i.excluded).map(i => i.number), ['4', '5'])
  const input = { count: 2, examRef: ref }
  assert.deepEqual(await owner(path + '/exams'), [])
  await assert.rejects(owner(path, input), { status: 404 })
  const select = numbers => ({ examSources: [{ ref, subject: '数学', numbers, attachmentIds: [] }] })
  await assert.rejects(owner(path, select(['1'])), { status: 404 })
  await assert.rejects(learner(path, select(['1', '4'])), { status: 409 })
  await assert.rejects(learner(path, select(['1', '5'])), { status: 409 })
  const { config } = await learner(path, input)
  assert.deepEqual(config.materialIds, [])
  number = '2'
  await assert.rejects(learner(path, input), { status: 502 })
  await assert.rejects(learner(path, { ...input, examRef: { ...ref, revision: ref.revision + 1 } }), { status: 409 })
  const edited = await learner(endpoint, { requestId: 'one', revision: record.revision, action: 'attribute',
    subject: '数学', number: '1', attribution: null }, 'PUT')
  edited.items[0].evidence = '卷面更正'
  await learner(endpoint, { ...edited, requestId: 'one' }, 'PUT')
  await assert.rejects(learner('/study/' + id, { config }), { status: 409 })
  assert.deepEqual(await learner('/study/' + id), [])
})

test('cross-paper generation keeps selected evidence through private edits and checks withdrawal', { timeout: 5000 }, async t => {
  const finish = Promise.withResolvers()
  t.after(() => finish.resolve())
  const plan = [
    { topic: '乘方', count: 1, goal: '比较两种求幂方式', evidence: ['卷1·3', '卷2·3'] },
    { topic: '平方根', count: 1, goal: '拓展到逆运算', evidence: [] },
  ]
  const calls = []
  let exam
  const { client } = await setup(t, () => ({
    async ask(_, { prompt, onDelta }) {
      const data = JSON.parse(prompt)
      if (data.message) return JSON.stringify({ reply: '请核对', exam })
      calls.push(data)
      if (data.requirements) return JSON.stringify({ reply: '先复习再提高', practice: { plan } })
      const items = [
        { subject: '数学', tags: ['乘方'], title: '计算',
          question: { mode: 'blanks', kind: '填空', prompt: '求 3 的平方 ___', answer: ['9'] } },
        { subject: '数学', tags: ['平方根'], title: '开方',
          question: { mode: 'blanks', kind: '填空', prompt: '9 的算术平方根是 ___', answer: ['3'] } },
      ]
      onDelta('{"items":[' + JSON.stringify(items[0]) + ',')
      await finish.promise
      return JSON.stringify({ items })
    },
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const path = '/planning/' + space
  const upload = text => user('/attachments', {
    name: text + '.txt', dataUrl: 'data:text/plain;base64,' + Buffer.from(text).toString('base64'),
  })
  const page = await upload('原卷'), extra = await upload('新要求'), privatePage = await upload('未勾选页')
  async function confirm(requestId, attachments, items) {
    exam = { title: requestId, items }
    const thread = await user('/assistant/' + space, { requestId, exam: true, message: '请分析', attachments })
    const endpoint = '/assistant/' + space + '/' + thread.id + '/exam'
    await user(endpoint, { ...thread.pairs[0].exam, requestId, confirmed: true }, 'PUT')
    return endpoint
  }
  await confirm('week', [page, privatePage], [
    { number: '3', subject: '数学', topic: '乘方', outcome: 'correct', evidence: '底数正确' },
    { number: '4', subject: '数学', topic: '分式', outcome: 'correct', evidence: '约分正确' },
  ])
  const second = await confirm('month', [], [
    { number: '3', subject: '数学', topic: '乘方', outcome: 'unknown', evidence: '看不清' },
    { number: '5', subject: '数学', topic: '通分', outcome: 'wrong', evidence: '漏乘' },
  ])
  const exams = await user(path + '/exams')
  const week = exams.find(e => e.title === 'week'), month = exams.find(e => e.title === 'month')
  assert.deepEqual(week.attachments, [page, privatePage])
  const first = { ref: week.ref, subject: '数学', numbers: ['3', '4'], attachmentIds: [page.id] }
  const next = { ref: month.ref, subject: '数学', numbers: ['3'], attachmentIds: [] }
  const input = {
    examSources: [first, next], examMode: 'challenge', examExpand: true, count: 2, attachments: [extra],
  }
  await assert.rejects(user(path, { ...input, examSources: [first, { ...next, attachmentIds: [privatePage.id] }] }),
    { status: 400 })
  await assert.rejects(user(path, { ...input, examMode: 'remedy' }), { status: 400 })
  assert.equal(calls.length, 0)
  await assert.rejects(user(path, { ...input, examExpand: false }), { status: 502 })
  plan[1].evidence = ['卷1·4']
  await user(path, { ...input, examExpand: false })
  plan[1].evidence = ['卷2·4']
  await assert.rejects(user(path, input), { status: 502 })
  plan[1].evidence = []
  const { config } = await user(path, input)
  const planning = calls.at(-1)
  assert.equal(planning.requirements.examMode, 'challenge')
  assert.equal(planning.requirements.examExpand, true)
  assert.deepEqual(planning.paper.items.map(i => [i.number, i.outcome]), [
    ['卷1·3', 'correct'], ['卷1·4', 'correct'], ['卷2·3', 'unknown'],
  ])
  const start = config => user('/study/' + space, { config })
  await assert.rejects(start({ ...config, examExpand: false }), { status: 400 })
  const { session } = await start(config)
  assert.equal(session.items.length, 1)
  const tagged = await user(second, { requestId: 'month', revision: month.ref.revision, action: 'attribute',
    subject: '数学', number: '5', attribution: { codes: ['calculation'] } }, 'PUT')
  tagged.items[1].attribution.note = '以后要验算'
  const updated = await user(second, { ...tagged, requestId: 'month' }, 'PUT')
  assert.deepEqual((await user(path + '/exams')).find(e => e.title === 'month').ref, month.ref)
  finish.resolve()
  assert.equal((await user('/practice/' + session.id)).session.generation.status, 'done')
  const generation = calls.at(-1)
  assert.deepEqual(generation.examItems.map(i => [i.number, i.evidence]), [['卷1·3', '底数正确'], ['卷2·3', '看不清']])
  assert.deepEqual(session.config.plan.map(g => g.evidence), [['卷1·3', '卷2·3'], []])
  for (const call of [planning, generation]) assert.deepEqual(call.files.map(f => f.text).sort(), ['原卷', '新要求'])
  await user(second, { requestId: 'month', revision: updated.revision, confirmed: false }, 'PUT')
  await assert.rejects(start(config), { status: 409 })
})
