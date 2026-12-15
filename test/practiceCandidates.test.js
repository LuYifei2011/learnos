import test from 'node:test'
import assert from 'node:assert/strict'
import { practiceCandidates } from '../server/practiceCandidates.js'

const day = 86_400_000
const now = 5 * day
const skill = (id, extra) => ({
  id, topic: id, subject: '数学', status: 'unseen', materials: [{}], evidence: [], ...extra,
})

test('a bounded mix leaves room for due reviews and smaller subjects alongside a large backlog', () => {
  const nodes = [
    ...Array.from({ length: 30 }, (_, i) => skill('错题' + i, {
      status: 'review', evidence: [{ kind: 'exam', outcome: 'wrong', at: day + i }],
    })),
    skill('定义域', { status: 'verify', evidence: [{ outcome: 'correct', at: day }] }),
    ...Array.from({ length: 30 }, (_, i) => skill('数学新题' + i)),
    skill('语法', { subject: '英语' }),
  ]
  const items = practiceCandidates(nodes, { now, limit: 6 })
  assert.equal(items.length, 6)
  assert.ok(items.some(c => c.topic === '定义域' && c.category === 'review'))
  assert.ok(items.some(c => c.topic === '语法' && c.category === 'unseen'))
  assert.ok(items.some(c => c.topic === '错题29' && c.category === 'mistake'))
})

test('an optional challenge appears only when the selected subject has no eligible work', () => {
  const nodes = [
    skill('函数', { status: 'verify', evidence: [{ outcome: 'correct', at: now }] }),
    skill('函数图像', { excluded: true }),
    skill('未学', { evidence: [{ kind: 'exam', outcome: 'unstudied', at: day }] }),
    skill('仅作为前置知识', { materials: [] }),
    skill('未分类', { subject: '' }),
    skill('空标签', { topic: '' }),
    skill('物理', { subject: '物理', topic: '函数' }),
  ]
  assert.deepEqual(practiceCandidates(nodes, { now }).map(c => [c.subject, c.category]), [['物理', 'unseen']])
  assert.deepEqual(practiceCandidates(nodes, { now, subject: '数学' }).map(c => [c.topic, c.category]), [['函数', 'challenge']])
  assert.deepEqual(practiceCandidates(nodes, { now, subject: '英语' }), [])
})
