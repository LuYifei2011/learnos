import { createHash, randomUUID } from 'node:crypto'
import { dailyMinutes, scheduleForDate, shiftDate, weekStart } from '../shared/studyDays.js'
import { topicKey } from '../shared/topics.js'
import { studyRecords } from './studyPace.js'
import { structured } from './tutor.js'

const prompt =
  '依据最近四个自然周的学习表现和未来四周可用时间，制定跨周学习策略。只返回 {review,weeks:[{priority,goal}]}。' +
  'review 用简短中文复盘完成情况和独立新题表现，区分相关性与因果，样本不足要说明。' +
  'history 按周从早到晚排列。days 是采用 AI 计划的天数，done/tasks 是完成任务数/计划任务数，' +
  'hits/judged 是全周独立新题答对数/可判断数，followHits/followTotal 是计划练习考点首次隔日独立验证的答对数/可判断数。' +
  'exams 中 projected 是按剩余时间一半用于摸底估算的覆盖数量，并非分数。先考虑最近考试和薄弱学科，安排复测与巩固。' +
  'weeks 必须与 future 一一对应，共四项。priority 从 subjects 的 subject 选择一个或留空，遵守已有优先学科，' +
  'goal 用一句纯文本给出可执行的阶段目标与检验方式。第一周只含今天到周日。不得虚构已学内容，不承诺成绩。'

function check(ok, message = '学习记录或四周策略已更新，请刷新后重试。', status = 409) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

// A diagnostic consumes capacity once, even when it counts toward two exams.
// Later deadlines inherit the time already allocated to nearer exams.
export function forecast(plan, map, estimate) {
  const nodes = new Map(map.nodes.map(n => [n.id, n]))
  const scheduled = new Set()
  const today = Math.min(plan.minutes, plan.coach.applied?.limit ?? plan.minutes)
  const unavailable = plan.minutes - today + Math.min(today, plan.coach.pace.elapsed)
  let used = 0
  return plan.goals.filter(g => g.days >= 0).sort((a, b) => a.days - b.days).map(g => {
    const goal = plan.settings.goals.find(v => v.id === g.id)
    const gaps = goal.topicIds.map(id => nodes.get(id)).filter(n => n?.planCovered === false)
      .sort((a, b) => (goal.focus?.[b.id] || 0) - (goal.focus?.[a.id] || 0))
    const budget = Math.max(0, Math.floor((g.availableMinutes - unavailable) / 2))
    let projected = g.covered
    for (const node of gaps) {
      if (!scheduled.has(node.id)) {
        const { unit } = estimate(node.subject, node.topic)
        if (used + unit > budget) continue
        used += unit
        scheduled.add(node.id)
      }
      projected++
    }
    return { id: g.id, days: g.days, total: g.total, covered: g.covered, weak: g.weak, projected }
  })
}

export function targets(tasks) {
  return tasks.map(({ activity, subject, topic, category, count, lessonId, cardIds }) => ({
    skill: topicKey(subject, topic), activity, category, count, lessonId, cardIds,
  }))
}

function review(db, key, first, today, format, records) {
  const history = Array.from({ length: 4 }, (_, i) => ({
    start: shiftDate(first, i * 7), days: 0, tasks: 0, done: 0, judged: 0, hits: 0, followTotal: 0, followHits: 0,
  }))
  const byDate = new Map(), follow = new Map()
  const rows = db.prepare(`SELECT day, data -> 'targets' targets FROM study_coach
    WHERE userId=? AND spaceId=? AND day BETWEEN ? AND ? AND json_type(data,'$.targets')='array' ORDER BY day`)
  for (const row of rows.iterate(...key, first, today)) {
    const stats = history.find(w => w.start === weekStart(row.day))
    const tasks = JSON.parse(row.targets)
    stats.days++
    stats.tasks += tasks.length
    byDate.set(row.day, { tasks, stats, counts: new Map() })
  }
  for (const a of records.attempts) {
    const date = format.format(a.at)
    if (date < first || date > today) continue
    const plan = byDate.get(date)
    for (const { topic, outcome } of a.outcomes || [a]) {
      if (!topic || outcome === 'unknown') continue
      const skill = topicKey(a.subject, topic)
      if (plan) plan.counts.set(skill, (plan.counts.get(skill) || 0) + 1)
      const correct = a.outcomes ? ({ correct: true, wrong: false }[outcome]) : a.correct
      if (!a.independent || correct == null) continue
      if (!follow.has(skill)) follow.set(skill, [])
      follow.get(skill).push({ date, correct })
    }
    if (!a.independent || a.correct == null) continue
    const stats = history.find(w => w.start === weekStart(date))
    stats.judged++
    if (a.correct) stats.hits++
  }
  if (!byDate.size) return history
  const cards = new Set()
  for (const { cardId, at } of db.prepare(`SELECT cardId,at FROM memory_reviews r JOIN memory_cards c ON c.id=r.cardId
    WHERE c.userId=? AND c.spaceId=? AND at>=?`).iterate(...key, Date.parse(first) - 86400000))
    cards.add(format.format(at) + cardId)
  const lessons = db.prepare('SELECT id,subject,topic,stage,completedAt,updatedAt FROM lessons WHERE userId=? AND spaceId=?').all(...key)
  for (const [date, { tasks, stats, counts }] of byDate) {
    for (const task of tasks) {
      if (task.activity === 'cards') {
        if (task.cardIds.every(id => cards.has(date + id))) stats.done++
      } else if (task.activity === 'lesson') {
        const completed = lessons.some(l => {
          if (task.lessonId ? task.lessonId !== l.id : task.skill !== topicKey(l.subject, l.topic)) return false
          return task.category === 'retest' ? l.stage === 'result' && format.format(l.updatedAt) === date
            : l.completedAt && format.format(l.completedAt) === date
        })
        if (completed) stats.done++
      } else if (counts.get(task.skill) >= task.count) {
        stats.done++
        const next = follow.get(task.skill)?.find(a => a.date > date)
        if (next) {
          stats.followTotal++
          if (next.correct) stats.followHits++
        }
      }
    }
  }
  return history
}

export function initStrategy(db, ai) {
  db.exec(`CREATE TABLE IF NOT EXISTS study_strategies (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(userId, spaceId),
    FOREIGN KEY(userId,spaceId) REFERENCES members(userId,spaceId) ON DELETE CASCADE
  )`)
  const get = db.prepare('SELECT data FROM study_strategies WHERE userId=? AND spaceId=?')
  const put = db.prepare('INSERT OR REPLACE INTO study_strategies VALUES(?,?,?)')
  const load = key => JSON.parse(get.get(...key)?.data || '{}')
  function week(userId, spaceId, start) {
    return load([userId, spaceId]).active?.weeks.find(w => w.start === start)
  }

  async function handle(req, read, format) {
    const key = [req.user.id, req.params.spaceId]
    const { action, id, today } = req.body
    function snapshot() {
      const records = studyRecords()
      const { map, plan } = read(undefined, records)
      check(plan.today === today)
      const { settings, calendar } = plan
      const monday = weekStart(today)
      const state = load(key)
      const history = review(db, key, shiftDate(monday, -21), today, format, records)
      const exams = forecast(plan, map, records.estimate)
      const future = Array.from({ length: 4 }, (_, i) => {
        const start = shiftDate(monday, i * 7)
        let minutes = 0
        for (let j = 0; j < 7; j++) {
          const day = shiftDate(start, j)
          if (day === today) minutes += Math.max(0, (plan.coach.applied?.limit ?? plan.minutes) - plan.coach.pace.elapsed)
          else if (day > today) minutes += dailyMinutes(settings, day, calendar.days)
        }
        return { start, minutes, priority: scheduleForDate(settings, start).priority }
      })
      const scope = new Set(settings.goals.filter(g => g.date >= today).flatMap(g => g.topicIds))
      const available = map.nodes.filter(n => n.planExcluded === false && (!exams.length || scope.has(n.id)))
      const subjects = Array.from(Map.groupBy(available, n => n.subject), ([subject, nodes]) => ({
        subject, total: nodes.length, weak: nodes.filter(n => n.status === 'review').length,
        unseen: nodes.filter(n => !n.planCovered).length,
      })).slice(0, 40)
      const data = {
        history: history.map(({ start, ...w }) => w), exams: exams.map(({ id, ...g }) => g),
        future: future.map(({ start, ...w }) => w), subjects,
      }
      const stamp = createHash('sha256').update(JSON.stringify([today, plan.version, state.active?.id, data])).digest('hex')
      return { state, stamp, data, future, history, exams, plan, map }
    }

    const current = snapshot()
    const { state, data, stamp, future } = current
    if (action === 'strategy-preview') {
      check(ai.ready(key[0]), '请先连接 AI。', 422)
      const { weeks, review } = await structured(ai, key[0], prompt, data, [], { task: 'study' })
      check(typeof review === 'string' && review.trim() && review.length <= 600 && Array.isArray(weeks) &&
        weeks.length === 4, 'AI 没有返回完整的四周策略。', 502)
      const draft = { id: randomUUID(), stamp, review: review.trim(), weeks: weeks.map((w, i) => {
        check(typeof w?.goal === 'string' && w.goal.trim() && w.goal.length <= 240 &&
          (w.priority === '' || data.subjects.some(s => s.subject === w.priority) || w.priority === future[i].priority),
          'AI 返回了无效的阶段目标或学科。', 502)
        return { start: future[i].start, goal: w.goal.trim(), priority: future[i].priority || w.priority }
      }) }
      const latest = snapshot()
      check(latest.stamp === stamp && latest.state.draft?.id === state.draft?.id)
      state.draft = draft
    } else if (action === 'strategy-accept') {
      check(state.draft && state.draft.id === id && state.draft.stamp === stamp)
      state.active = state.draft
      delete state.draft
    } else if (action === 'strategy-clear') {
      check(state.active && state.active.id === id)
      delete state.active
      delete state.draft
    } else if (action === 'strategy-discard') {
      check(state.draft && state.draft.id === id)
      delete state.draft
    } else check(action === 'strategy-view', '未知的规划操作。', 400)
    if (action !== 'strategy-view') put.run(...key, JSON.stringify(state))
    const { plan, map, history, exams } = current
    plan.coach.week = week(...key, weekStart(today))
    const active = state.active?.weeks.at(-1).start >= weekStart(today) ? state.active : undefined
    return { plan, map, strategy: { history, exams, future, active, draft: state.draft?.stamp === stamp ? state.draft : undefined } }
  }
  return { handle, week }
}
