import test from 'node:test'
import assert from 'node:assert/strict'
import { dailySchedule } from '../server/dailySchedule.js'

const topic = (id, extra) => ({
  id, subject: '数学', topic: id, status: 'unseen', materials: [{}], evidence: [], ...extra,
})
const today = '2026-12-28'
const now = Date.parse(today)
const wrong = topic('乘方', { status: 'review', evidence: [{ kind: 'practice', outcome: 'wrong', at: now }] })

test('exam phases prioritize diagnostic, remedial and spaced tasks within a short study session', () => {
  const nodes = [
    wrong, topic('函数'),
    topic('分数', { status: 'verify', evidence: [{ outcome: 'correct', at: Date.parse('2026-12-22') }] }),
  ]
  function first(date) {
    const goals = [{ id: '考试', date, topicIds: ['乘方', '分数', '函数'] }]
    return dailySchedule(nodes, { minutes: 5, weekendMinutes: 5, goals }, today, now).tasks.map(t => [t.id, t.count])
  }
  assert.deepEqual(first('2027-01-10'), [['函数', 1]])
  assert.deepEqual(first('2027-01-01'), [['乘方', 1]])
  assert.deepEqual(first(today), [['分数', 1]])
})

test('overlapping exams share tasks and distinguish direct evidence from clues and unavailable topics', () => {
  const nodes = [
    ...Array.from({ length: 30 }, (_, i) => topic('日常' + i)),
    topic('弹力', { subject: '物理' }), wrong, topic('待学', { excluded: true }),
    topic('符号', { status: 'verify', evidence: [
      { outcome: 'verify', at: now, clue: true }, { outcome: 'correct', at: now - 1, indirect: true },
    ] }),
  ]
  const goals = [
    { id: '期末', date: '2027-01-10', topicIds: ['乘方', '弹力'] },
    { id: '月考', date: '2027-01-01', topicIds: ['乘方', '符号', '待学', '已删'] },
  ]
  const plan = dailySchedule(nodes, { goals, priority: '物理', minutes: 25, weekendMinutes: 25 }, today, now)
  const [, exam] = plan.goals
  assert.deepEqual([exam.days, exam.total, exam.covered, exam.weak, exam.excluded, exam.missing], [4, 2, 1, 1, 1, 1])
  assert.deepEqual(plan.tasks.map(t => t.id), ['乘方', '弹力'])
  assert.deepEqual(plan.tasks[0].goalIds, ['月考', '期末'])
  assert.ok(plan.tasks.reduce((sum, t) => sum + t.minutes, 0) <= 25)
})

test('an unstudied exam scope stays empty until expiry, then daily subject preferences resume', () => {
  const nodes = [topic('乘方'), topic('弹力', { subject: '物理' }), topic('函数', { excluded: true })]
  const settings = {
    minutes: 15, weekendMinutes: 15, priority: '物理', goals: [{ id: '月考', date: today, topicIds: ['函数'] }],
  }
  assert.deepEqual(dailySchedule(nodes, settings, today, now).tasks, [])
  const next = dailySchedule(nodes, settings, '2026-12-29', now + 86_400_000)
  assert.equal(next.goals[0].days, -1)
  assert.deepEqual(next.tasks.map(t => t.id), ['弹力'])
})

test('a short exam window spreads diagnostic questions across more untested topics', () => {
  const nodes = Array.from({ length: 39 }, (_, i) => topic('考点' + i))
  const goals = [{ id: '期末', date: '2027-01-03', topicIds: nodes.map(n => n.id) }]
  const plan = dailySchedule(nodes, { minutes: 25, weekendMinutes: 25, goals }, today, now)
  assert.equal(plan.goals[0].diagnosticMinutes, 156)
  assert.equal(new Set(plan.tasks.map(t => t.id)).size, 6)
})

test('exam diagnostics count the New Year break across years and respect a school day during it', () => {
  const nodes = Array.from({ length: 11 }, (_, i) => topic('考点' + i))
  const date = '2027-01-04'
  const goals = [{ id: '期末', date, topicIds: nodes.map(n => n.id) }]
  // Dec 28–Jan 4 includes five workdays and all three days of the New Year break.
  const settings = { minutes: 12, weekendMinutes: 24, goals }
  const plan = dailySchedule(nodes, settings, today, now)
  assert.equal(plan.goals[0].availableMinutes, 132)
  assert.equal(plan.tasks[0].count, 3)
  const adjusted = dailySchedule(nodes, { ...settings, dayOverrides: { '2027-01-01': 'work' } }, today, now)
  assert.equal(adjusted.tasks[0].count, 2)
})

test('without AI a retry and a limited bank fit before a topic that needs generation', () => {
  const nodes = [
    topic('受力', { subject: '物理' }), topic('函数', { bankCount: 2 }),
    { ...wrong, retryId: 'attempt', bankCount: 5 },
  ]
  const settings = { minutes: 16, weekendMinutes: 16, priority: '物理', goals: [] }
  const plan = dailySchedule(nodes, settings, today, now, true)
  assert.deepEqual(plan.tasks.map(t => [t.id, t.count]), [['乘方', 1], ['函数', 2], ['受力', 1]])
  const mixed = [wrong, topic('函数', { bankCount: 1, status: 'verify', evidence: [{ outcome: 'correct', at: now }] })]
  assert.equal(dailySchedule(mixed, settings, today, now, true).tasks[0].id, '函数')
})
