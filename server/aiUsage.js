import { initPerformance } from './aiPerformance.js'

// Standard USD per million tokens: input, cached input, output, 30-minute write.
// https://developers.openai.com/api/docs/pricing/ (2026-12-17)
// Image generations here accept only text prompts.
const rates = new Map([
  ['gpt-6.3-astra', [8, 0.4, 40, 10]],
  ['gpt-6.2-sol', [2, 0.1, 10, 2.5]],
  ['gpt-6.1-terra', [1, 0.05, 5, 1.25]],
  ['gpt-6-luna', [0.1, 0.01, 0.5, 0.125]],
  ['gpt-5.4', [2.5, 0.25, 15]],
  ['gpt-4.1', [2, 0.5, 8]],
  ['gpt-image-2.5-flare', [5, 1.25, 30]],
  ['gpt-image-2.6-flare', [5, 1.25, 30]],
  ['gpt-image-2.6-sunburst', [5, 1.25, 30]],
])

const valid = n => Number.isSafeInteger(n) && n >= 0

function estimate(model, input, output, details) {
  const rate = rates.get(model)
  if (!rate || input > 272000) return null
  const [base, hit, generated, write = base] = rate
  const cached = details?.cached_tokens ?? 0
  const written = details?.cache_write_tokens ?? 0
  if (!valid(cached) || !valid(written) || cached + written > input) return null
  return Math.round(1000 * ((input - cached - written) * base + cached * hit + written * write + output * generated))
}

export function initUsage(app, db, core) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    day TEXT, provider TEXT, model TEXT,
    calls INTEGER, missing INTEGER, input INTEGER, output INTEGER, total INTEGER,
    priced INTEGER, nanodollars INTEGER,
    PRIMARY KEY(user_id, day, provider, model)
  )`)
  const columns = db.prepare('PRAGMA table_info(ai_usage)').all()
  for (const name of ['fast_requested', 'fast_confirmed', 'fast_standard']) {
    if (!columns.some(c => c.name === name)) db.exec(`ALTER TABLE ai_usage ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`)
  }
  const add = db.prepare(`INSERT INTO ai_usage(user_id,day,provider,model,calls,missing,input,output,total,
    priced,nanodollars,fast_requested,fast_confirmed,fast_standard) VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(user_id,day,provider,model) DO UPDATE SET
    calls=calls+1, missing=missing+excluded.missing, input=input+excluded.input,
    output=output+excluded.output, total=total+excluded.total,
    priced=priced+excluded.priced, nanodollars=nanodollars+excluded.nanodollars,
    fast_requested=fast_requested+excluded.fast_requested, fast_confirmed=fast_confirmed+excluded.fast_confirmed,
    fast_standard=fast_standard+excluded.fast_standard`)
  const summary = db.prepare(`SELECT provider, model, sum(calls) calls, sum(missing) missing,
    sum(input) input, sum(output) output, sum(total) total,
    sum(priced) priced, sum(nanodollars)/1e9 usd,
    sum(fast_requested) fastRequested, sum(fast_confirmed) fastConfirmed, sum(fast_standard) fastStandard
    FROM ai_usage WHERE user_id=? AND day>=? GROUP BY provider, model ORDER BY total DESC`)
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })

  app.get('/api/ai/usage', core.auth, (req, res) => {
    const day = today()
    const since = start => summary.all(req.user.id, start)
    res.json({ today: since(day), month: since(day.slice(0, 7)), all: since('') })
  })

  const savePerformance = initPerformance(app, db, core, today)

  // Time the actual provider call, excluding model discovery and local settings.
  return async function measure(details, run) {
    const start = performance.now()
    const elapsed = () => Math.round(performance.now() - start)
    let response, failure, first, success = false
    try {
      const result = await run({
        delta(text) { if (first == null && text?.trim()) first = elapsed() },
        completed(data) { response = data || {} },
        failed(data) { failure = data },
      })
      success = true
      return result
    } finally {
      try {
        savePerformance(details, response ?? failure, success, elapsed(), first)
      } catch (err) {
        console.warn('AI performance write failed', err.code)
      }
      if (response) record(details.id, details.provider, details.model, response.usage, details.tier, response.service_tier)
    }
  }

  function record(id, provider, model, usage, requested, actual) {
    const { input_tokens: input, output_tokens: output, total_tokens: total } = usage ?? {}
    const known = valid(input) && valid(output)
    const fast = requested === 'priority' || requested === 'fast'
    const confirmed = actual === 'priority' || actual === 'fast'
    // Do not estimate a premium request at the standard price when the tier is unknown.
    const standard = actual === 'default' || (!actual && !fast)
    const cost = provider === 'key' && known && standard ? estimate(model, input, output, usage.input_tokens_details) : null
    try {
      add.run(id, today(), provider, model, known ? 0 : 1,
        valid(input) ? input : 0, valid(output) ? output : 0,
        valid(total) ? total : known ? input + output : 0, cost === null ? 0 : 1, cost ?? 0,
        Number(fast), Number(fast && confirmed), Number(fast && actual === 'default'))
    } catch (err) {
      // Never turn a completed generation into a retry just because accounting failed.
      console.warn('AI usage write failed', err.code)
    }
  }
}
