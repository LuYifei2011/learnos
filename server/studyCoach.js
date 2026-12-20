import { createHash, randomUUID } from 'node:crypto'
import { scheduleForDate } from '../shared/studyDays.js'
import { causeLabels } from '../shared/mistakeCauses.js'
import { topicKey } from '../shared/topics.js'
import { structured } from './tutor.js'

const prompt =
  '给学生规划今天的学习。只返回 {summary,minutes,items:[{index,count,why}]}。summary 是简明的学情判断和学习策略，最多180字；' +
  'minutes 为今天总分钟数，遵守用户临时缩短时间的要求，不超过 budget。locked 是已开始或已完成的保留任务，不再选择。' +
  '从 choices 按 index 选择互不重复的任务并排序，count 为 1 到 max 的整数，按 unit 分钟一份，保留任务和所选项目合计不超时。' +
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

function records() {
  const causes = new Map()
  function record(subject, topic, evidence, attribution, cause) {
    if (evidence.outcome !== 'wrong') return
    const key = topicKey(subject, topic)
    const codes = attribution?.codes ?? (cause ? [cause.code] : [])
    const labels = codes.map(code => causeLabels[code]).filter(Boolean)
    if (labels.length) causes.set(key, [{ at: evidence.at, labels, confirmed: !!attribution }, ...(causes.get(key) || [])]
      .sort((a, b) => b.at - a.at).slice(0, 3))
  }
  return {
    causes,
    includeCauses: true,
    practice({ subject, topic, evidence, attribution, result }) {
      record(subject, topic, evidence, attribution, result.cause)
    },
    exam({ item, topic, evidence }) {
      record(item.subject, topic, evidence, item.attribution, item.cause)
    },
  }
}

function context(read, request, format) {
  const pool = [], history = records()
  const day = read(pool, history)
  const { map, plan } = day
  const { today, version, settings, minutes, tasks, goals } = plan
  const byId = new Map(map.nodes.map(n => [n.id, n]))
  const locked = tasks.filter(t => t.completed || t.sessionId)
  const fixed = new Set(locked.map(t => t.id))
  const attempted = new Set(map.nodes.filter(n => n.evidence.some(e =>
    e.kind === 'practice' && !e.clue && !e.indirect && e.outcome !== 'unknown' && format.format(e.at) === today
  )).map(n => n.id))
  const candidates = pool.filter(t => !fixed.has(t.id) && !attempted.has(t.id))
  const positions = new Map(candidates.map((t, i) => [t.id, i]))
  const prerequisites = new Map()
  for (const { from, to } of map.edges) {
    if (!positions.has(from) || !positions.has(to)) continue
    if (!prerequisites.has(to)) prerequisites.set(to, [])
    prerequisites.get(to).push(positions.get(from))
  }
  const exams = goals.filter(g => g.days >= 0)
  const choices = candidates.map(({ id, subject, topic, category, count, focus, goalIds }, index) => {
    const node = byId.get(id)
    return {
      index, subject, topic, category, max: count, unit: 4, focus,
      exams: goalIds.map(key => exams.findIndex(g => g.id === key)),
      prerequisites: prerequisites.get(id)?.slice(0, 6),
      recent: node.evidence.slice(0, 5).map(e => e.clue ? 'suspected' : e.outcome),
      causes: history.causes.get(topicKey(subject, topic))?.map(({ labels, confirmed }) => ({ labels, confirmed })),
    }
  })
  const data = {
    request, budget: minutes, priority: scheduleForDate(settings, today).priority,
    exams: exams.map(({ days, phase, total, covered, weak, steady }) => ({ days, phase, total, covered, weak, steady })),
    locked: locked.map(({ subject, topic, count, completed, minutes }) => ({ subject, topic, count, completed, minutes })),
    choices,
  }
  // The client receives only a preview. Resolve its indexes again against a
  // fresh snapshot when accepting, including changes that do not bump version.
  const stamp = createHash('sha256').update(JSON.stringify([today, version, tasks, candidates, { ...data, request: '' }])).digest('hex')
  return { day, data, candidates, locked, stamp, started: !!(attempted.size || locked.length) }
}

function proposal(result, ctx) {
  const { choices, budget } = ctx.data
  const { items, minutes } = result
  const summary = line(result.summary, 400)
  check(Number.isInteger(minutes) && minutes > 0 && Array.isArray(items) && items.length <= choices.length,
    'AI 返回的计划时长或任务数量无效。', 502)
  const limit = Math.min(budget, minutes)
  let remaining = limit - ctx.locked.reduce((total, t) => total + t.minutes, 0)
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
    tasks.push({ ...ctx.candidates[index], count: size, minutes: unit * size, why: line(why, 200), key: randomUUID() })
    remaining -= unit * size
  }
  check(tasks.length || (ctx.locked.length && remaining < 4), '可用时间内没有合适的新任务，原计划已保留。', 422)
  return { id: randomUUID(), stamp: ctx.stamp, summary, limit, tasks }
}

export function initCoach(db, ai) {
  db.exec(`CREATE TABLE IF NOT EXISTS study_coach (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY(userId,spaceId,day),
    FOREIGN KEY(userId,spaceId) REFERENCES members(userId,spaceId) ON DELETE CASCADE
  )`)
  const get = db.prepare('SELECT data FROM study_coach WHERE userId=? AND spaceId=? AND day=?')
  const put = db.prepare('INSERT OR REPLACE INTO study_coach VALUES(?,?,?,?)')
  const pending = new Map()
  const load = key => JSON.parse(get.get(...key)?.data || '{}')
  const save = (key, state) => put.run(...key, JSON.stringify(state))

  function decorate(userId, spaceId, plan, rebuild, editing) {
    const key = [userId, spaceId, plan.today]
    const state = load(key)
    if ((rebuild && state.applied) || ((editing || rebuild) && state.draft)) {
      if (rebuild) delete state.applied
      delete state.draft
      save(key, state)
    }
    const { draft, applied, attempted } = state
    plan.coach = {
      attempted: !!attempted, applied,
      draft: draft && { id: draft.id, summary: draft.summary, limit: draft.limit, tasks: draft.tasks },
    }
  }

  async function handle(req, read, format) {
    const { action, today, version, request = '', id } = req.body
    const userId = req.user.id
    const key = [userId, req.params.spaceId, today]
    const name = JSON.stringify(key)
    check(today === format.format(Date.now()))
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
      const locked = current.locked.map(({ completed, last, bankCount, ...task }) => task)
      db.exec('BEGIN IMMEDIATE')
      try {
        const replace = db.prepare('UPDATE study_plans SET tasks=?,version=version+1 WHERE userId=? AND spaceId=? AND day=? AND version=?')
        check(replace.run(JSON.stringify([...locked, ...draft.tasks]), ...key, version).changes)
        state.applied = { summary: draft.summary, limit: draft.limit }
        delete state.draft
        save(key, state)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }

    if (action === 'accept') {
      check(state.draft?.id === id && ai.ready(userId))
      apply(ctx, state.draft)
      return read()
    }
    check((auto && plan.settings.autoPlan) || action === 'preview', '请检查规划方式。', 400)
    check(typeof request === 'string' && request.length <= 500, '学习需求最多 500 字。', 400)
    check(ai.ready(userId), '请先连接 AI。', 422)
    check(ctx.candidates.length, '暂无可重新安排的考点。', 422)
    // Reserve before the first await. Reloads, concurrent tabs and failures
    // cannot silently consume another day's worth of automatic requests.
    state.attempted = true
    save(key, state)
    async function generate() {
      const result = await structured(ai, userId, prompt, ctx.data)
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
      return read()
    } finally {
      pending.delete(name)
    }
  }
  return { decorate, handle }
}
