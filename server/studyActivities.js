import { lessonTiming } from './lessonSchedule.js'
import { scheduleFor } from './cardSchedule.js'
import { cardTopics } from '../shared/cards.js'
import { topicKey } from '../shared/topics.js'
import { unstudied } from '../shared/study.js'

// Course and card IDs never leave the server for the model. Recheck scope on
// every read, including cards that acquired a different label after planning.
export function studyActivities(db, userId, spaceId, nodes, settings, format, now, pool) {
  const today = format.format(now)
  const goals = settings.goals.filter(g => g.date >= today)
  const scope = new Set(goals.flatMap(g => g.topicIds))
  const byName = new Map()
  for (const node of nodes)
    for (const name of [node.topic, ...node.aliases]) byName.set(topicKey(node.subject, name), node)
  function allowed(subject, topic) {
    const node = byName.get(topicKey(subject, topic))
    return (!goals.length || scope.has(node?.id)) && (!node || !unstudied(node))
  }
  const lessons = new Map(), current = new Map()
  const rows = db.prepare(`SELECT id,subject,topic,stage,completedAt,updatedAt FROM lessons
    WHERE userId=? AND spaceId=? ORDER BY updatedAt DESC`)
  for (const row of rows.iterate(userId, spaceId)) {
    if (!allowed(row.subject, row.topic)) continue
    const key = topicKey(row.subject, row.topic)
    lessons.set(row.id, row)
    if (!current.has(key) && (row.stage !== 'result' || format.format(row.updatedAt) === today)) current.set(key, row)
  }
  const cards = new Map()
  const list = db.prepare(`SELECT id,lastAt,rating,days,data ->> 'subject' subject,data ->> 'topic' topic,
    data -> 'topics' topics FROM memory_cards WHERE userId=? AND spaceId=? ORDER BY createdAt DESC`)
  for (const row of list.iterate(userId, spaceId)) {
    const labels = cardTopics({ topic: row.topic, topics: JSON.parse(row.topics) })
    if ((!labels.length && goals.length) || !labels.every(name => allowed(row.subject, name))) continue
    cards.set(row.id, { id: row.id, ...scheduleFor(row, format, now) })
  }
  if (pool) {
    const extra = []
    for (const row of current.values()) {
      const { id, topic, subject, stage } = row
      const { due } = lessonTiming(row, format, today)
      if (!due && ['summary', 'result'].includes(stage)) continue
      extra.push({ id: 'lesson-' + id, lessonId: id, subject, topic, category: due ? 'retest' : 'continue',
        unit: due ? 5 : 8, count: 1, activity: 'lesson', goalIds: [] })
    }
    const due = [...cards.values()].filter(c => c.due && c.lastDay !== today).sort((a, b) =>
      Number(!a.lastDay) - Number(!b.lastDay) || (a.dueDate || '').localeCompare(b.dueDate || '')).slice(0, 15)
    if (due.length) pool.push({ id: 'cards', activity: 'cards', category: 'recall', topic: '记忆卡片', subject: '',
      cardIds: due.map(c => c.id), count: due.length, unit: 1, goalIds: [] })
    extra.sort((a, b) => Number(b.category === 'retest') - Number(a.category === 'retest'))
    pool.push(...extra.slice(0, 10))
    const lessonsToStart = pool.filter(t => !t.activity && !current.has(topicKey(t.subject, t.topic)))
    for (const { id, topic, subject, focus, goalIds } of lessonsToStart.slice(0, 12)) {
      pool.push({ id: 'new-' + id, nodeId: id, subject, topic, focus, goalIds, activity: 'lesson',
        category: 'teach', unit: 10, count: 1 })
    }
  }

  return function refresh(task) {
    if (task.activity === 'cards') {
      const queue = task.cardIds.map(id => cards.get(id)).filter(Boolean)
      if (!queue.length) return
      const remaining = queue.filter(c => c.lastDay !== today)
      return { ...task, cardIds: queue.map(c => c.id), count: queue.length, minutes: queue.length,
        completed: queue.length - remaining.length, remainingIds: remaining.map(c => c.id) }
    }
    const key = topicKey(task.subject, task.topic)
    const row = task.lessonId ? lessons.get(task.lessonId) : current.get(key)
    if (!row) {
      if (!task.lessonId && byName.get(key)?.id === task.nodeId && allowed(task.subject, task.topic))
        return { ...task, completed: 0 }
      return
    }
    const done = row.stage === 'result' || (task.category !== 'retest' && row.stage === 'summary')
    return { ...task, lessonId: row.id, started: format.format(row.updatedAt) === today, completed: Number(done) }
  }
}
