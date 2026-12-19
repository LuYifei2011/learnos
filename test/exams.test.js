import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { examDraft, reviseExam } from '../server/exams.js'

test('recording an exam never confirms AI causes and editing cannot transfer a suggestion to another question', () => {
  const cause = { code: 'unit', evidence: '把 2 cm 写成 0.2 m' }
  const attribution = { codes: ['sign'], note: '漏写负号' }
  const item = { number: '2', subject: '物理', topic: '位移', outcome: 'wrong', evidence: '第二行换算有误' }
  const draft = examDraft({ title: '期中', items: [
    { ...item, cause, attribution },
    { ...item, number: '3' },
    { ...item, number: '4', outcome: 'correct', cause },
  ] })
  assert.equal(draft.items[0].attribution, undefined)
  assert.equal(draft.items[2].cause, undefined)

  const saved = reviseExam(draft, { ...draft, confirmed: true, items: [
    { ...draft.items[1], cause },
    { ...draft.items[0], cause: { code: 'sign', evidence: '伪造建议' } },
  ] })
  assert.equal(saved.items[0].cause, undefined)
  assert.deepEqual(saved.items[1].cause, cause)
  assert.equal(saved.items[1].attribution, undefined)
  const revised = reviseExam(saved, { ...saved, items: [{ ...saved.items[1], evidence: '方向写反', attribution }] })
  assert.equal(revised.items[0].cause, undefined)
  assert.deepEqual(revised.items[0].attribution, attribution)
  const cleared = reviseExam(revised, { ...revised, items: [{ ...revised.items[0], outcome: 'correct' }] })
  assert.equal(cleared.items[0].attribution, undefined)
})

test('exam classifications are limited to supplied same-subject skills and clear when the skill is edited', async t => {
  const items = [
    { number: '1', subject: '数学', topic: '二次函数的最值', parent: '二次函数', outcome: 'wrong',
      evidence: '配方时没有算交叉项', gap: { focus: '和的平方', parent: '完全平方公式' } },
    { number: '2', subject: '物理', topic: '匀加速运动', parent: '二次函数', outcome: 'unknown' },
    { number: '3', subject: '数学', topic: '二次式函数', parent: '二次函数', outcome: 'unknown' },
  ]
  let input
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      input = JSON.parse(prompt)
      return JSON.stringify({ reply: '核对卷面。', exam: { title: '联考', items } })
    },
  }))
  const user = client()
  const space = (await user('/me')).spaces[0].id
  const path = '/assistant/' + space
  const m = await user('/spaces/' + space + '/materials', {
    subject: '数学', title: '函数单元目标',
    meta: { roadmap: { topic: '二次函数', aliases: ['二次式函数'],
      prerequisites: [{ topic: '完全平方公式', stage: '初中' }] } },
  })
  const body = { exam: true, message: '记录一下试卷' }
  const hidden = await user(path, { ...body, requestId: 'off' })
  assert.equal(input.parentTopics, undefined)
  assert.equal(hidden.pairs[0].exam.items[0].parent, undefined)
  const { id, pairs } = await user(path, { ...body, materialIds: [m.id], requestId: 'pinned' })
  const draft = pairs[0].exam
  assert.equal(draft.items[0].gap.parent, '完全平方公式')
  assert.equal(draft.items[1].parent, undefined)
  assert.equal(draft.items[2].parent, undefined)
  const confirm = { ...draft, requestId: 'pinned', confirmed: true }
  const update = (record) => user(path + '/' + id + '/exam', record, 'PUT')
  const saved = await update(confirm)
  assert.equal(saved.items[0].parent, '二次函数')
  saved.items[0].topic = '配方法'
  const revised = await update({ ...saved, requestId: 'pinned' })
  assert.equal(revised.items[0].parent, undefined)
  assert.equal(revised.items[0].gap.parent, '完全平方公式')
})

test('only confirmed exam evidence affects a personal map, and corrections replace the previous evidence', async t => {
  const items = [
    { number: '5', subject: '数学', stage: '高中', topic: '函数最值', outcome: 'wrong',
      evidence: '配方时漏加 4', gap: { focus: '完全平方公式', stage: '初中' } },
    { number: '6', subject: '数学', topic: '数列', outcome: 'unstudied', evidence: '尚未学' },
    { number: '7', subject: '数学', topic: '向量', outcome: 'wrong', evidence: '' },
  ]
  const calls = []
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      calls.push(JSON.parse(prompt))
      return JSON.stringify({ reply: '检查配方过程。', exam: { confirmed: true, title: '月考', items } })
    },
  }))
  const owner = client(), learner = client()
  await owner('/register', { username: 'owner', password: 'test-pass' })
  await learner('/register', { username: 'student', password: 'test-pass' })
  const { id: space } = await owner('/spaces', { name: '班级' })
  await learner('/join', await owner('/spaces/' + space + '/invite', { role: 'viewer' }))
  const path = '/assistant/' + space
  const map = '/roadmap/' + space
  const plain = await learner(path, { requestId: 'normal', message: '随便问问' })
  assert.equal(plain.pairs[0].exam, undefined)

  const { id, pairs } = await learner(path, {
    id: plain.id, requestId: 'exam', exam: true, message: '分析试卷',
  })
  assert.deepEqual(calls.at(-1).history, [])
  assert.equal(calls.at(-1).learning, null)
  const draft = pairs.at(-1).exam
  assert.equal(draft.confirmed, false)
  assert.equal(draft.items[2].outcome, 'unknown')
  const byTopic = async (get = learner) => new Map((await get(map)).nodes.map(n => [n.topic, n]))
  assert.equal((await byTopic()).has('函数最值'), false)

  const endpoint = path + '/' + id + '/exam'
  const confirm = { requestId: 'exam', ...draft, confirmed: true }
  const record = await learner(endpoint, confirm, 'PUT')
  assert.deepEqual(await learner(endpoint, confirm, 'PUT'), record)
  const nodes = await byTopic()
  assert.equal(nodes.get('函数最值').status, 'review')
  const clue = nodes.get('完全平方公式')
  assert.equal(clue.status, 'verify')
  assert.equal(clue.stage, '初中')
  assert.equal(clue.evidence[0].threadId, id)
  assert.equal(nodes.get('数列').status, 'unseen')
  assert.equal(nodes.get('向量').status, 'unseen')
  assert.equal((await byTopic(owner)).has('完全平方公式'), false)
  await assert.rejects(owner(endpoint, confirm, 'PUT'), { status: 404 })

  await learner(path, { requestId: 'weak', message: '哪些薄弱点？', scope: 'space' })
  const roadmap = calls.at(-1).learning.roadmap
  assert.equal(roadmap.find(n => n.topic === '函数最值').exam.number, '5')
  assert.deepEqual(roadmap.filter(n => n.reviewSuggestion).map(n => n.topic), ['完全平方公式'])
  assert.equal(roadmap.some(n => n.topic === '数列'), false)

  const edit = { ...confirm, items: [{ ...items[0], outcome: 'correct', evidence: '教师批改满分' }] }
  await assert.rejects(learner(endpoint, edit, 'PUT'), { status: 409 })
  const revised = await learner(endpoint, { ...edit, revision: record.revision }, 'PUT')
  assert.equal((await byTopic()).has('完全平方公式'), false)
  assert.equal((await byTopic()).get('函数最值').evidence.length, 1)
  await learner(endpoint, { requestId: 'exam', revision: revised.revision, confirmed: false }, 'PUT')
  assert.equal((await byTopic()).has('函数最值'), false)
})
