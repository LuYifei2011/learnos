import { aiTasks } from '../shared/aiTasks.js'

// Keep one counter per day and configuration. Never retain request or output content.
const dimensions = ['provider', 'task', 'model', 'effort', 'tier', 'actualModel', 'actualEffort', 'actualTier']
const counters = ['completed', 'failed', 'elapsedMs', 'failedMs', 'firstCount', 'firstMs',
  'input', 'cached', 'output', 'reasoning', 'total', 'missing']
const key = ['user_id', 'day', ...dimensions].join(',')
const token = n => Number.isSafeInteger(n) && n >= 0 ? n : 0
const label = text => typeof text === 'string' && /^[\w.:-]{1,200}$/.test(text) ? text : ''

export function initPerformance(app, db, core, today) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_task_usage (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    ${dimensions.map(name => name + ' TEXT NOT NULL').join(',')},
    ${counters.map(name => name + ' INTEGER NOT NULL').join(',')},
    PRIMARY KEY(${key})
  )`)
  const add = db.prepare(`INSERT INTO ai_task_usage(${key},${counters.join(',')})
    VALUES(?,?,${[...dimensions, ...counters].map(() => '?').join(',')})
    ON CONFLICT(${key}) DO UPDATE SET
    ${counters.map(name => name + '=' + name + '+excluded.' + name).join(',')}`)
  const summary = db.prepare(`SELECT ${dimensions.join(',')},
    ${counters.map(name => 'sum(' + name + ') AS ' + name).join(',')}
    FROM ai_task_usage WHERE user_id=? AND day BETWEEN ? AND ?
    GROUP BY ${dimensions.join(',')} ORDER BY task, model, total DESC`)

  app.get('/api/ai/performance', core.auth, (req, res) => {
    const day = today()
    const period = req.query.period ?? 'month'
    const starts = { today: day, month: day.slice(0, 7), all: '' }
    if (typeof period !== 'string' || !Object.hasOwn(starts, period))
      return res.status(400).json({ error: '请选择有效的统计时段' })
    res.json(summary.all(req.user.id, starts[period], day))
  })

  return function save({ id, provider, task, model, effort, tier }, response, success, duration, first) {
    const usage = response?.usage
    const input = token(usage?.input_tokens)
    const output = token(usage?.output_tokens)
    const known = usage?.input_tokens === input && usage?.output_tokens === output
    const detail = {
      provider, task: Object.hasOwn(aiTasks, task) || task === 'image' ? task : 'other',
      model, effort: effort || '', tier: tier || '',
      actualModel: label(response?.model), actualEffort: label(response?.reasoning?.effort),
      actualTier: label(response?.service_tier),
      completed: Number(success), failed: Number(!success),
      elapsedMs: success ? duration : 0, failedMs: success ? 0 : duration,
      firstCount: Number(success && first != null), firstMs: success ? first ?? 0 : 0,
      input, output, total: token(usage?.total_tokens) || input + output,
      cached: token(usage?.input_tokens_details?.cached_tokens),
      reasoning: token(usage?.output_tokens_details?.reasoning_tokens),
      missing: Number(!known),
    }
    add.run(id, today(), ...dimensions.map(name => detail[name]), ...counters.map(name => detail[name]))
  }
}
