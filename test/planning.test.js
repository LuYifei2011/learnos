import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

test('exam planning includes only eligible mistakes and checks source numbers and revision before use', async t => {
  const items = ['wrong', 'correct', 'unknown', 'unstudied', 'wrong'].map((outcome, i) => ({
    subject: '数学', topic: '考点' + i, number: String(i + 1), outcome, evidence: '卷面记录',
  }))
  const draft = { reply: '请核对。', exam: { title: '月考', items } }
  let number = '1'
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      const { paper, requirements } = JSON.parse(prompt)
      if (!requirements) return JSON.stringify(draft)
      assert.deepEqual(paper.items.map(i => i.number), ['1'])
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
  const record = await learner(endpoint, { ...thread.pairs[0].exam, requestId: 'one', confirmed: true }, 'PUT')
  await learner('/roadmap/' + id + '/study', { subject: '数学', topic: '考点4', excluded: true })
  const [{ ref }] = await learner(path + '/exams')
  const input = { count: 2, examRef: ref }
  assert.deepEqual(await owner(path + '/exams'), [])
  await assert.rejects(owner(path, input), { status: 404 })
  const { config } = await learner(path, input)
  assert.deepEqual(config.materialIds, [])
  number = '2'
  await assert.rejects(learner(path, input), { status: 502 })
  await learner(endpoint, { requestId: 'one', revision: record.revision, confirmed: false }, 'PUT')
  await assert.rejects(learner('/study/' + id, { config }), { status: 409 })
  assert.deepEqual(await learner('/study/' + id), [])
})
