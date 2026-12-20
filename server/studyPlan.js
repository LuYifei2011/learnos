import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { canSchedule, dailySchedule } from './dailySchedule.js'
import { covered, unstudied } from '../shared/study.js'
import { dailyMinutes, isWeekend, shiftDate, weekStart } from '../shared/studyDays.js'
import { catalogLimit } from '../shared/topics.js'
import { holidayCalendar } from './holidayCalendar.js'
import { studyActivities } from './studyActivities.js'
import { dayPace } from './studyPace.js'
import { cardOverview } from './cardSchedule.js'
import { lessonOverview } from './lessonSchedule.js'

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

function overrides(days, today) {
  check(days && typeof days === 'object' && !Array.isArray(days) &&
    Object.entries(days).every(([date, type]) => validDate(date) && ['rest', 'work'].includes(type)), '请检查调休日期')
  return Object.fromEntries(Object.entries(days).filter(([date]) => date >= today))
}

// Only stored plans can predate split durations and explicit day types.
// Old swaps inverted weekdays, independent of the official holiday calendar.
function readSettings({ minutes, weekendMinutes = minutes, priority, goals, dayOverrides, autoPlan, swappedDates = [] }, today) {
  const days = dayOverrides ?? Object.fromEntries(swappedDates.map(date => [date, isWeekend(date) ? 'work' : 'rest']))
  return { minutes, weekendMinutes, priority, goals, ...(autoPlan && { autoPlan: true }), dayOverrides: overrides(days, today) }
}

function schedule(input, previous, nodes) {
  const { minutes, weekendMinutes, priority } = input || {}
  check([minutes, weekendMinutes].every(m => Number.isInteger(m) && m >= 5 && m <= 240),
    '工作日和非工作日的学习时长均需为 5–240 分钟的整数')
  check(priority === '' || priority === previous.priority || nodes.some(n => n.subject === priority),
    '请选择当前学习地图中的学科')
  return { minutes, weekendMinutes, priority }
}

function validate(input, previous, nodes, today) {
  const hours = schedule(input, previous, nodes)
  const dayOverrides = overrides(input.dayOverrides, today)
  const { goals } = input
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
    check(topicIds.every(key => available.has(key) || known.has(key)), '考试范围已变化，请刷新「今天」页面再选择')
    const scope = new Set(topicIds)
    // Older clients omit focus. Keep their surviving selections, while an
    // explicit empty map resets the whole exam to ordinary priority.
    const focus = value.focus === undefined
      ? Object.fromEntries(Object.entries(old?.focus || {}).filter(([key]) => scope.has(key)))
      : value.focus
    check(focus && typeof focus === 'object' && !Array.isArray(focus) &&
      Object.entries(focus).every(([key, level]) => scope.has(key) && (level === 1 || level === 2)),
      '请只为考试范围内的知识点设置重点或核心重点')
    return { id, name: name.trim(), date, topicIds: [...scope], ...(Object.keys(focus).length && { focus }) }
  })
  const autoPlan = input.autoPlan ?? previous.autoPlan
  check(autoPlan === undefined || typeof autoPlan === 'boolean', '请检查自动规划设置')
  return { ...hours, dayOverrides, goals: exams, ...(autoPlan && { autoPlan }) }
}

// Resolve private goal and topic IDs locally. Only the subject and ordered
// names belong in the reusable settings that are sent to the question model.
export function diagnosticPlan(db, userId, spaceId, input, readMap) {
  const { goalId, topicIds, timeZone } = input || {}
  check(typeof goalId === 'string' && /^[\w-]{1,80}$/.test(goalId), '请选择考试目标')
  check(Array.isArray(topicIds) && topicIds.length && topicIds.length <= 100 &&
    topicIds.every(id => typeof id === 'string' && id) && new Set(topicIds).size === topicIds.length,
    '每次摸底请选择 1–100 个不重复的知识点')
  const format = calendar(timeZone)
  const read = db.prepare('SELECT settings FROM study_plans WHERE userId=? AND spaceId=?')
  function selection() {
    const { nodes } = readMap()
    const row = read.get(userId, spaceId)
    const goal = row && JSON.parse(row.settings).goals.find(g => g.id === goalId)
    check(goal && goal.date >= format.format(Date.now()), '考试目标不存在或已过期，请刷新「今天」页面', 409)
    const scope = new Set(goal.topicIds)
    const byId = new Map(nodes.map(n => [n.id, n]))
    const selected = topicIds.map(id => byId.get(id))
    check(selected.every(n => canSchedule(n) && scope.has(n.id) && !covered(n)),
      '请选择考试范围内仍可安排且尚未覆盖的知识点，请刷新「今天」页面后重试', 409)
    const subject = selected[0].subject
    check(selected.every(n => n.subject === subject), '每次摸底请选择同一学科的知识点')
    const topics = selected.map(n => n.topic)
    check(subject.length + topics.join('').length <= catalogLimit.characters, '含学科最多 6000 字，请分批摸底')
    return { goal, subject, topics }
  }
  const initial = selection()
  const { subject, topics } = initial
  const smart = input.mix === 'smart'
  const combined = input.combinedKind !== undefined
  return {
    goalId,
    config: smart ? {
      subject, source: 'generate', topics, mix: 'smart', count: input.count ?? null, kind: input.kind ?? '',
      request: '对未覆盖考点做一次考试摸底，每个考点优先考查一次，避免照搬例题或重复历史题目。',
    } : combined ? {
      subject, source: 'generate', topics, mix: 'combined', count: 1, kind: input.combinedKind,
      request: '用一道新题摸底，避免重复历史题目和照搬例题。',
    } : {
      subject, source: 'generate', count: topics.length,
      ...(topics.length === 1 ? { topic: topics[0] } : { topics, mix: 'balanced' }),
      request: '每个主考点出一道独立的新题，单独检验当前考点，不依赖其他题的题干或答案。避免重复历史题目和照搬例题。',
    },
    // During generation a different tab can change the goal, mark a topic
    // unstudied, or cover it. Unrelated scheduling changes are harmless.
    verify() {
      check(isDeepStrictEqual(initial, selection()), '考试目标已更新，请刷新「今天」页面后重试', 409)
    },
  }
}

// Keep the practice link out of the AI request and reusable practice settings.
// If a different plan has replaced the task while the first question was being
// generated, the new practice is still available in the learner's history.
export function linkStudyTask(db, userId, spaceId, key, session) {
  if (!key) return
  const row = db.prepare('SELECT tasks FROM study_plans WHERE userId=? AND spaceId=?').get(userId, spaceId)
  if (!row) return
  const tasks = JSON.parse(row.tasks)
  const { config } = session
  const combined = config.mix === 'combined' || config.mix === 'smart'
  const selected = combined && Array.isArray(key) ? tasks.filter(t => key.includes(t.key)) : tasks.filter(t => t.key === key)
  if (selected.length !== (combined ? config.topics.length : 1) || selected.some(task =>
    task.activity || config.subject !== task.subject ||
    (combined ? !config.topics.includes(task.topic) : !config.retry && config.topic !== task.topic))) return
  for (const task of selected) task.sessionId = session.id
  db.prepare('UPDATE study_plans SET tasks=? WHERE userId=? AND spaceId=?')
    .run(JSON.stringify(tasks), userId, spaceId)
}

export function initStudyPlan(db, ai, holidays, coach) {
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
  const source = db.prepare('SELECT practiceId,position FROM attempts WHERE id=?')

  function stillWrong(node, retryId) {
    // A newer attempt may change the suggested retry without invalidating
    // yesterday's mistake. Match its exact position in this learner's map.
    if (node.retryId === retryId) return true
    const row = source.get(retryId)
    return row && node.evidence.some(e => e.kind === 'practice' && e.outcome === 'wrong' &&
      e.sessionId === row.practiceId && e.position === row.position)
  }

  // The caller has just read this learner's roadmap and checked membership.
  return function studyDay(req, map, format = calendar(req.body?.timeZone), pool, history) {
    const userId = req.user.id
    const { spaceId } = req.params
    const now = Date.now()
    const today = format.format(now)
    const calendar = holidayCalendar(holidays.read())
    const row = read.get(userId, spaceId)
    const editing = req.method === 'PUT'
    const stored = row ? JSON.parse(row.settings) : { minutes: 45, priority: '', goals: [] }
    let settings = readSettings(stored, today)
    const monday = weekStart(today)
    const weeks = Object.fromEntries(Object.entries(stored.weekOverrides || {}).filter(([start]) => start >= monday))
    let version = row?.version || 0
    const nodes = map.nodes
    for (const node of nodes) {
      if (canSchedule(node)) {
        node.planExcluded = false
        node.planCovered = covered(node)
      } else if (node.subject && unstudied(node)) node.planExcluded = true
    }
    let replan = editing
    if (editing) {
      check(req.body.version === version, '计划已在其他页面更新，请刷新后再调整', 409)
      if (req.body.week !== undefined) {
        const { start, current, hours } = req.body.week || {}
        // A dialog left open across midnight on Sunday must not overwrite
        // the just-started week with an edit meant for next week.
        replan = current === true
        check(replan ? start === monday && weeks[start] : start === shiftDate(monday, 7),
          '周次已变化，请重新打开计划', 409)
        if (hours === null) delete weeks[start]
        else weeks[start] = schedule(hours, weeks[start] || settings, nodes)
      } else settings = validate(req.body.settings, settings, nodes, today)
      version++
    }
    settings.weekOverrides = weeks
    const byId = new Map(nodes.map(node => [node.id, node]))
    const localOnly = !ai.ready(userId)
    const minutes = dailyMinutes(settings, today, calendar.days)
    const week = coach.week(userId, spaceId, monday)
    const rankedSettings = week?.priority && !settings.priority ? { ...settings, priority: week.priority } : settings
    const { tasks, goals } = dailySchedule(nodes, rankedSettings, today, now, localOnly, calendar.days, pool)
    // Freeze the assignment for the day. A correct answer often removes the
    // very candidate we need to show as completed. Always derive progress live.
    const saved = row?.day === today ? JSON.parse(row.tasks) : []
    const attemptsToday = node => node.evidence.filter(e => e.kind === 'practice' && !e.clue && !e.indirect &&
      e.outcome !== 'unknown' && format.format(e.at) === today)
    const refresh = (pool || saved.some(t => t.activity)) &&
      studyActivities(db, userId, spaceId, nodes, settings, format, now, pool)
    let assigned = []
    for (const task of saved) {
      if (task.activity) {
        const active = refresh(task)
        if (active) assigned.push(active)
        continue
      }
      const node = byId.get(task.id)
      if (!canSchedule(node)) continue
      // A disputed or corrected answer may have been the only basis for
      // a frozen retry. Keep credit for a completed task, never its old link.
      if ((task.retryId && !stillWrong(node, task.retryId)) || (task.category !== 'unseen' && node.status === 'unseen')) {
        if (attemptsToday(node).length >= task.count)
          assigned.push({ ...task, retryId: undefined, sessionId: undefined, reason: '', request: '' })
      } else assigned.push(task)
    }
    const priorMinutes = stored.scheduledMinutes ?? dailyMinutes(settings, today, {})
    const rebuild = replan || (!assigned.length && tasks.length) || (saved.length && minutes !== priorMinutes)
    if (rebuild) {
      const retained = assigned
      assigned = tasks.map(task => {
        const prior = retained.find(t => t.id === task.id)
        return { ...task, key: randomUUID(), sessionId: prior?.sessionId }
      })
    }
    if (editing || rebuild || row?.day !== today)
      store.run(userId, spaceId, JSON.stringify({ ...settings, scheduledMinutes: minutes }), version, today,
        JSON.stringify(rebuild ? assigned : saved))

    const progress = assigned.map(task => {
      if (task.activity) return task
      const node = byId.get(task.id)
      const attempts = attemptsToday(node)
      return {
        ...task, bankCount: node.bankCount, completed: Math.min(task.count, attempts.length),
        last: attempts.length ? { sessionId: attempts[0].sessionId, position: attempts[0].position, at: attempts[0].at } : null,
      }
    })
    const cards = cardOverview(db, userId, spaceId, format, now)
    const lessons = lessonOverview(db, userId, spaceId, format, today)
    const plan = { today, minutes, calendar, settings, version, tasks: progress, goals, cards, lessons }
    coach.decorate(userId, spaceId, plan, rebuild, editing, history && dayPace(history, plan, format))
    plan.coach.week = week
    return { map, plan }
  }
}
