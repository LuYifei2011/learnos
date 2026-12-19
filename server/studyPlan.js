import { randomUUID } from 'node:crypto'
import { canSchedule, covered, dailySchedule, unstudied } from './dailySchedule.js'
import { dailyMinutes } from '../shared/studyDays.js'

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status })
}

export function calendar(zone) {
  check(typeof zone === 'string' && zone && zone.length <= 80, '请检查设备时区')
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
  } catch {
    check(false, '无法识别设备时区')
  }
}

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
}

function validate(input, previous, nodes, today) {
  // Older clients send a single value. Keep a previously configured split
  // when an older page saves an unrelated change such as an exam title.
  const {
    minutes, priority, goals, swappedDates = previous.swappedDates,
    weekendMinutes = minutes === previous.minutes ? previous.weekendMinutes : minutes,
  } = input || {}
  check([minutes, weekendMinutes].every(m => Number.isInteger(m) && m >= 5 && m <= 240),
    '工作日和非工作日的学习时长均需为 5–240 分钟的整数')
  check(Array.isArray(swappedDates) && swappedDates.every(validDate), '请检查调休日期')
  const dates = [...new Set(swappedDates.filter(date => date >= today))].sort()
  check(priority === '' || priority === previous.priority || nodes.some(n => n.subject === priority),
    '请选择当前学习地图中的学科')
  check(Array.isArray(goals) && goals.length <= 12, '最多可设置 12 项考试')
  const used = new Set()
  const available = new Set(nodes.filter(n => n.planExcluded != null).map(n => n.id))
  const exams = goals.map(value => {
    const { id, name, date, topicIds } = value || {}
    check(typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && !used.has(id), '考试标识无效或重复')
    used.add(id)
    const old = previous.goals.find(g => g.id === id)
    check(typeof name === 'string' && name.trim() && name.trim().length <= 60, '考试名称需要 1–60 个字符')
    check(validDate(date) && (date >= today || date === old?.date), '请选择今天或之后的考试日期')
    check(Array.isArray(topicIds) && topicIds.length && topicIds.length <= 3000, '每项考试请选择 1–3000 个知识点')
    // Keep old selections visible when a textbook was removed, but never
    // accept arbitrary IDs by copying them from another space.
    const known = new Set(old?.topicIds)
    check(topicIds.every(key => available.has(key) || known.has(key)), '考试范围已变化，请刷新学习概览再选择')
    return { id, name: name.trim(), date, topicIds: [...new Set(topicIds)] }
  })
  return { minutes, weekendMinutes, swappedDates: dates, priority, goals: exams }
}

// Keep the practice link out of the AI request and reusable practice settings.
// If a different plan has replaced the task while the first question was being
// generated, the new practice is still available in the learner's history.
export function linkStudyTask(db, userId, spaceId, key, session) {
  if (!key) return
  const row = db.prepare('SELECT tasks FROM study_plans WHERE userId=? AND spaceId=?').get(userId, spaceId)
  if (!row) return
  const tasks = JSON.parse(row.tasks)
  const task = tasks.find(t => t.key === key)
  if (!task || session.config.subject !== task.subject ||
      (!session.config.retry && session.config.topic !== task.topic)) return
  task.sessionId = session.id
  db.prepare('UPDATE study_plans SET tasks=? WHERE userId=? AND spaceId=?')
    .run(JSON.stringify(tasks), userId, spaceId)
}

export function initStudyPlan(db, ai) {
  db.exec(`CREATE TABLE IF NOT EXISTS study_plans (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, settings TEXT NOT NULL,
    version INTEGER NOT NULL, day TEXT NOT NULL, tasks TEXT NOT NULL,
    PRIMARY KEY (userId, spaceId),
    FOREIGN KEY (userId, spaceId) REFERENCES members(userId, spaceId) ON DELETE CASCADE
  )`)
  const read = db.prepare('SELECT * FROM study_plans WHERE userId=? AND spaceId=?')
  const store = db.prepare(`INSERT INTO study_plans VALUES(?,?,?,?,?,?)
    ON CONFLICT(userId,spaceId) DO UPDATE SET settings=excluded.settings, version=excluded.version,
      day=excluded.day, tasks=excluded.tasks`)

  // The caller has just read this learner's roadmap and checked membership.
  return function studyDay(req, map, format = calendar(req.body?.timeZone)) {
    const userId = req.user.id
    const { spaceId } = req.params
    const now = Date.now()
    const today = format.format(now)
    const row = read.get(userId, spaceId)
    const editing = req.method === 'PUT'
    let settings = row ? JSON.parse(row.settings) : { minutes: 45, priority: '', goals: [] }
    settings.weekendMinutes ??= settings.minutes
    settings.swappedDates = (settings.swappedDates || []).filter(date => date >= today)
    let version = row?.version || 0
    const nodes = map.nodes
    for (const node of nodes) {
      if (canSchedule(node)) {
        node.planExcluded = false
        node.planCovered = covered(node)
      } else if (node.subject && unstudied(node)) node.planExcluded = true
    }
    if (editing) {
      check(req.body.version === version, '计划已在其他页面更新，请刷新后再调整', 409)
      settings = validate(req.body.settings, settings, nodes, today)
      version++
    }
    const byId = new Map(nodes.map(node => [node.id, node]))
    const localOnly = !ai.ready(userId)
    const { tasks, goals } = dailySchedule(nodes, settings, today, now, localOnly)
    // Freeze the assignment for the day. A correct answer often removes the
    // very candidate we need to show as completed. Always derive progress live.
    const saved = row?.day === today ? JSON.parse(row.tasks) : []
    let assigned = saved.filter(task => canSchedule(byId.get(task.id)))
    if (editing || (!assigned.length && tasks.length)) {
      assigned = tasks.map(task => {
        const prior = saved.find(t => t.id === task.id)
        return { ...task, key: randomUUID(), sessionId: prior?.sessionId }
      })
      store.run(userId, spaceId, JSON.stringify(settings), version, today, JSON.stringify(assigned))
    }

    const progress = assigned.map(task => {
      const node = byId.get(task.id)
      const attempts = node.evidence.filter(e => e.kind === 'practice' && !e.clue && !e.indirect &&
        e.outcome !== 'unknown' && format.format(e.at) === today)
      return {
        ...task, bankCount: node.bankCount, completed: Math.min(task.count, attempts.length),
        last: attempts.length ? { sessionId: attempts[0].sessionId, position: attempts[0].position, at: attempts[0].at } : null,
      }
    })
    return { map, plan: { today, minutes: dailyMinutes(settings, today), settings, version, tasks: progress, goals } }
  }
}
