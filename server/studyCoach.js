import { createHash, randomUUID } from 'node:crypto'
import { scheduleForDate } from '../shared/studyDays.js'
import { initStrategy, targets } from './studyStrategy.js'
import { studyRecords } from './studyPace.js'
import { topicKey } from '../shared/topics.js'
import { structured } from './tutor.js'

const prompt =
  '给学生规划今天的学习。只返回 {summary,minutes,items:[{index,count,why}]}。summary 是简明的学情判断和学习策略，最多180字；' +
  'minutes 为今天总分钟数，遵守用户临时缩短时间的要求，不超过 budget。locked 是已开始或已完成的保留任务，不再选择。' +
  '从 choices 按 index 选择互不重复的任务并排序，count 为 1 到 max 的整数，按 unit 分钟一份，reserved 已包含今日作答实际用时和保留任务的剩余预计用时，reserved 加新增用时不超过 minutes。' +
  'teach 新课讲解，continue 续课，retest 课程复测，recall 每份一张记忆卡，其余为练习。兼顾到期任务，连续答错时优先讲解。' +
  '结合 week 的阶段目标和 signal 动态调整，手动优先学科与考试范围优先于阶段目标，若无新时长要求沿用 previousLimit。' +
  '结合考试剩余天数、阶段、重点（focus 2 核心，1 重点）、优先学科、先修关系、错因和最近表现，兼顾复测和覆盖面。' +
  'recent 按从新到旧排列，verify 不代表独立答对，suspected 只是待核实线索。why 用一句中文解释每项的依据或练法，最多80字。' +
  '无证据不推断，不承诺分数。所有字段用纯文本，勿在说明中重复题量、分钟数或编号。'

const stale = '计划或学习记录已变化，请刷新后重新规划。'
function check(ok, message = stale, status = 409) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function line(value, limit) {
  check(typeof value === 'string' && value.trim() && value.length <= limit, 'AI 未返回可用的学习建议，请重试。', 502)
  return value.trim()
}

function context(read, request, format) {
  const pool = [], history = studyRecords()
  const day = read(pool, history)
  const { map, plan } = day
  const { today, version, settings, minutes, tasks, goals } = plan
  const byId = new Map(map.nodes.map(n => [n.id, n]))
  const { pace, applied } = plan.coach
  const locked = tasks.filter(t => t.completed || t.sessionId || t.started)
  const lessons = new Set(locked.filter(t => t.lessonId).map(t => t.lessonId))
  const fixed = new Set(locked.map(t => t.id))
  const attempted = new Set(map.nodes.filter(n => n.evidence.some(e =>
    e.kind === 'practice' && !e.clue && !e.indirect && e.outcome !== 'unknown' && format.format(e.at) === today
  )).map(n => n.id))
  const candidates = pool.filter(t => !fixed.has(t.id) && !attempted.has(t.id) && !lessons.has(t.lessonId))
    .map(t => t.activity ? t : { ...t, ...history.estimate(t.subject, t.topic) })
  const positions = new Map(candidates.map((t, i) => [t.id, i]))
  const prerequisites = new Map()
  for (const { from, to } of map.edges) {
    if (!positions.has(from) || !positions.has(to)) continue
    if (!prerequisites.has(to)) prerequisites.set(to, [])
    prerequisites.get(to).push(positions.get(from))
  }
  const exams = goals.filter(g => g.days >= 0)
  const choices = candidates.map(({ id, nodeId, subject, topic, category, count, focus, goalIds, unit, samples }, index) => {
    const node = byId.get(nodeId || id)
    return {
      index, subject, topic, category, max: count, unit, samples, focus,
      exams: goalIds.map(key => exams.findIndex(g => g.id === key)),
      prerequisites: prerequisites.get(id)?.slice(0, 6),
      recent: node?.evidence.slice(0, 5).map(e => e.clue ? 'suspected' : e.outcome),
      causes: history.causes.get(topicKey(subject, topic))?.map(({ labels, confirmed }) => ({ labels, confirmed })),
    }
  })
  const reserved = locked.reduce((total, t) => total + (t.activity ? t.minutes : t.minutes * (t.count - t.completed) / t.count), pace.elapsed)
  const data = {
    request, week: plan.coach.week, budget: minutes, previousLimit: applied?.limit,
    reserved, signal: pace.signal, practiceMinutes: pace.elapsed, priority: scheduleForDate(settings, today).priority,
    exams: exams.map(({ days, phase, total, covered, weak, steady }) => ({ days, phase, total, covered, weak, steady })),
    locked: locked.map(({ subject, topic, category, count, completed, minutes }) => ({
      subject, topic, category, count, completed, minutes,
      recent: history.attempts.filter(a => a.subject === subject && a.topic === topic).slice(-3)
        .map(({ outcome, independent, labels }) => ({ outcome, independent, labels })),
    })),
    choices,
  }
  // Only apply the server-stored proposal against the same inputs. Starting
  // an exercise or editing its result does not bump the settings version.
  const stamp = createHash('sha256').update(JSON.stringify([today, version, tasks, candidates, { ...data, request: '' }])).digest('hex')
  return { day, data, candidates, locked, stamp, started: !!(attempted.size || locked.length || plan.cards?.reviewed || pace.count ||
    (plan.lessons?.next?.updatedAt && format.format(plan.lessons.next.updatedAt) === today)) }
}

function proposal(result, ctx) {
  const { choices, budget } = ctx.data
  const { items, minutes } = result
  const summary = line(result.summary, 400)
  check(Number.isInteger(minutes) && minutes > 0 && Array.isArray(items) && items.length <= choices.length,
    'AI 返回的计划时长或任务数量无效。', 502)
  const temporary = ctx.data.request.match(/(?:只有|最多|仅有|只学|仅学|限时|不超过)\s*(\d{1,3})\s*分钟/)?.[1]
  const cap = ctx.data.request.trim() ? Number(temporary) || budget : ctx.data.previousLimit ?? budget
  const limit = Math.min(budget, minutes, cap)
  let remaining = limit - ctx.data.reserved
  const tasks = []
  const used = new Set()
  for (const item of items) {
    const { index, count, why } = item || {}
    check(Number.isInteger(index) && choices[index] && !used.has(index) && Number.isInteger(count) && count > 0,
      'AI 返回了重复或不可用的任务。', 502)
    used.add(index)
    const { unit, max } = choices[index]
    const size = Math.min(max, count, Math.floor(remaining / unit))
    if (size < 1) continue
    const task = { ...ctx.candidates[index], count: size, minutes: unit * size, why: line(why, 200), key: randomUUID() }
    if (task.cardIds) task.cardIds = task.cardIds.slice(0, size)
    tasks.push(task)
    remaining -= unit * size
  }
  check(tasks.length || (ctx.locked.length && !choices.some(c => c.unit <= remaining)), '可用时间内没有合适的新任务，原计划已保留。', 422)
  return { id: randomUUID(), stamp: ctx.stamp, summary, limit, reserved: ctx.data.reserved, tasks }
}

export function initCoach(db, ai) {
  db.exec(`CREATE TABLE IF NOT EXISTS study_coach (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(userId,spaceId,day),
    FOREIGN KEY(userId,spaceId) REFERENCES members(userId,spaceId) ON DELETE CASCADE
  )`)
  const get = db.prepare('SELECT data FROM study_coach WHERE userId=? AND spaceId=? AND day=?')
  const put = db.prepare('INSERT OR REPLACE INTO study_coach VALUES(?,?,?,?)')
  const strategy = initStrategy(db, ai)
  const pending = new Map()
  const load = key => JSON.parse(get.get(...key)?.data || '{}')
  const save = (key, state) => put.run(...key, JSON.stringify(state))

  function decorate(userId, spaceId, plan, rebuild, editing, pace) {
    const key = [userId, spaceId, plan.today]
    const state = load(key)
    if ((rebuild && state.applied) || ((editing || rebuild) && state.draft)) {
      if (rebuild) {
        delete state.applied
        delete state.targets
      }
      delete state.draft
      save(key, state)
    }
    const { draft, applied, attempted } = state
    plan.coach = {
      attempted: !!attempted, running: pending.has(JSON.stringify(key)), applied, pace,
      adjustment: (applied || plan.settings.autoPlan) && pace?.lastAt && applied?.lastAt !== pace.lastAt ? pace.signal : undefined,
      draft: draft && { id: draft.id, summary: draft.summary, limit: draft.limit, reserved: draft.reserved, tasks: draft.tasks },
    }
  }

  async function handle(req, read, format) {
    const { action, today, version, request = '', id } = req.body
    const userId = req.user.id
    const key = [userId, req.params.spaceId, today]
    const name = JSON.stringify(key)
    check(today === format.format(Date.now()))
    check(typeof request === 'string' && request.length <= 500, '学习需求最多 500 字。', 400)
    if (action === 'wait') {
      read()
      await pending.get(name)
      return read()
    }
    if (typeof action === 'string' && action.startsWith('strategy-')) return strategy.handle(req, read, format)
    const snapshot = () => context(read, request, format)
    const ctx = snapshot()
    const { plan } = ctx.day
    const state = load(key)
    const auto = action === 'auto'
    if (auto && state.attempted) {
      await pending.get(name)
      return read()
    }
    check(plan.version === version && !pending.has(name))
    if (action === 'discard') {
      check(state.draft && state.draft.id === id)
      delete state.draft
      save(key, state)
      return read()
    }

    function apply(current, draft) {
      check(draft && draft.stamp === current.stamp)
      const locked = current.locked.map(({ completed, started, remainingIds, last, bankCount, ...task }) => task)
      db.exec('BEGIN IMMEDIATE')
      try {
        const replace = db.prepare('UPDATE study_plans SET tasks=?,version=version+1 WHERE userId=? AND spaceId=? AND day=? AND version=?')
        check(replace.run(JSON.stringify([...locked, ...draft.tasks]), ...key, version).changes)
        state.targets = targets([...locked, ...draft.tasks])
        state.applied = { summary: draft.summary, limit: draft.limit, lastAt: current.day.plan.coach.pace.lastAt }
        delete state.draft
        save(key, state)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }

    if (action === 'accept') {
      check(ai.ready(userId), '请重新连接 AI 后采用方案。', 422)
      check(state.draft?.id === id)
      apply(ctx, state.draft)
      return read()
    }
    check((auto && plan.settings.autoPlan) || action === 'preview', '请检查规划方式。', 400)
    check(ai.ready(userId), '请先连接 AI。', 422)
    if (!ctx.candidates.length && !(ctx.locked.length && ctx.data.reserved >= plan.minutes)) {
      check(auto, '暂无可重新安排的任务。', 422)
      return ctx.day
    }
    // Reserve before the first await. Reloads, concurrent tabs and failures
    // cannot silently consume another day's worth of automatic requests.
    state.attempted = true
    save(key, state)
    async function generate() {
      const result = await structured(ai, userId, prompt, ctx.data, [], { task: 'study' })
      const draft = proposal(result, ctx)
      const current = snapshot()
      check(draft.stamp === current.stamp && ai.ready(userId))
      if (auto && !current.started) apply(current, draft)
      else save(key, { ...state, draft })
    }
    const work = generate()
    pending.set(name, work)
    try {
      await work
    } finally {
      pending.delete(name)
    }
    return read()
  }
  return { decorate, handle, week: strategy.week }
}
