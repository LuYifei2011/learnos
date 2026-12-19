import assert from 'node:assert/strict'
import test from 'node:test'
import { lessonLinks } from '../src/lesson.js'

test('joint practice follows the selected textbook and includes studied chapter topics and declared prerequisites once', () => {
  const subject = '化学'
  const entry = (id, book = '乙', section = '第一节', chapter = '第一章') =>
    ({ id, book, chapterPath: [chapter, section] })
  const node = (topic, fields = {}) => ({
    id: topic, subject, topic, materials: [entry(topic)], aliases: [], evidence: [], status: 'unseen', ...fields,
  })
  const answered = { status: 'review', evidence: [{ outcome: 'wrong' }] }
  const nodes = [
    node('化合价', { materials: [entry('a', '甲'), entry('b')], aliases: ['元素化合价'] }),
    node('甲册考点', { ...answered, materials: [entry('other', '甲')] }),
    node('电子转移', { ...answered, materials: [entry('next'), entry('later', '乙', '第二节')] }),
    node('离子', { aliases: ['离子电荷'] }),
    node('电解质', { materials: [entry('prior', '乙', '第二节')] }),
    node('氧化性', { ...answered, excluded: true }),
    node('酸碱性', { evidence: [{ outcome: 'unstudied' }] }),
    node('待查疑点', { status: 'verify', evidence: [{ outcome: 'verify', clue: true }] }),
    node('电荷', { subject: '物理', ...answered }),
    node('硫', { ...answered, materials: [entry('far', '乙', '第一节', '第二章')] }),
    node('另一册前置', { materials: [] }),
  ]
  const edges = ['离子', '酸碱性', '待查疑点', '另一册前置'].map(from =>
    ({ from, to: '化合价', source: from === '待查疑点' ? 'practice' : 'material' }))
  const lesson = {
    subject, topic: '元素化合价', materials: [{ id: 'b' }], prerequisites: ['离子电荷', '酸碱性'],
  }
  const { items, next } = lessonLinks(lesson, { nodes, edges }, [
    { subject, topic: '电解质', completedAt: 1 },
    { subject, topic: '氧化性', completedAt: 1 },
    { subject, topic: '待查疑点', completedAt: null },
  ])
  assert.equal(items[0].required, true)
  assert.deepEqual(items.map(item => item.topic), ['元素化合价', '离子', '电子转移', '电解质'])
  assert.deepEqual(next.materialIds, ['next'])
})
