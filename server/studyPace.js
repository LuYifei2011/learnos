import { topicKey } from '../shared/topics.js'
import { causeLabels } from '../shared/mistakeCauses.js'

// Observe the same chronological replay as the weekly report. Keep detailed
// timing and attribution local, outside the roadmap sent to the browser.
export function studyRecords() {
  const causes = new Map(), attempts = [], timings = new Map(), latestType = new Map()
  function record(subject, topic, evidence, attribution, cause) {
    if (evidence.outcome !== 'wrong') return []
    const key = topicKey(subject, topic)
    const codes = attribution?.codes ?? (cause ? [cause.code] : [])
    const labels = codes.map(code => causeLabels[code]).filter(Boolean)
    if (labels.length) causes.set(key, [{ at: evidence.at, labels, confirmed: !!attribution }, ...(causes.get(key) || [])]
      .sort((a, b) => b.at - a.at).slice(0, 3))
    return labels
  }
  function sample(key, ms) {
    const times = timings.get(key) || []
    times.push(ms)
    if (times.length > 15) times.shift()
    timings.set(key, times)
  }
  function estimate(subject, topic) {
    const skill = topicKey(subject, topic)
    const type = latestType.get(skill)
    const values = [type && JSON.stringify([skill, type]), skill, type, JSON.stringify([subject])]
      .map(key => timings.get(key)).find(times => times?.length >= 3)
    if (!values || values.length < 3) return { unit: 4 }
    const median = values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
    return { unit: Math.min(12, Math.max(2, Math.ceil(median / 60000))), samples: values.length }
  }
  return {
    causes, attempts, estimate, includeCauses: true,
    practice({ subject, topic, evidence, attribution, result, kind, level, elapsed, assisted, repeat, outcomes }) {
      const focus = outcomes?.find(o => o.outcome === 'wrong') || outcomes?.find(o => o.topic === topic)
      if (focus) topic = focus.topic
      const outcome = focus?.outcome || evidence.outcome
      const labels = record(subject, topic, { ...evidence, outcome }, attribution, result.cause)
      const independent = !assisted && !repeat && !result.self
      if (independent && elapsed >= 5000 && elapsed <= 3600000) {
        const skill = topicKey(subject, topic)
        const type = JSON.stringify([subject, kind, level])
        latestType.set(skill, type)
        sample(JSON.stringify([skill, type]), elapsed)
        sample(skill, elapsed)
        sample(type, elapsed)
        sample(JSON.stringify([subject]), elapsed)
      }
      const correct = result.reasoningValid === false ? false : result.correct
      attempts.push({ subject, topic, correct, at: evidence.at, outcome, independent, elapsed: elapsed || 0, labels,
        ...(outcomes && { outcomes: outcomes.map(({ topic, outcome }) => ({ topic, outcome })) }) })
    },
    exam({ item, topic, evidence }) {
      record(item.subject, topic, evidence, item.attribution, item.cause)
    },
  }
}

export function dayPace(history, plan, format) {
  const rows = history.attempts.filter(a => format.format(a.at) === plan.today)
  const elapsed = Math.ceil(rows.reduce((sum, row) => sum + row.elapsed, 0) / 60000)
  const last = rows.at(-1)
  const same = last && rows.filter(r => r.subject === last.subject && r.topic === last.topic).slice(-3)
  const task = last && plan.tasks.find(t => !t.activity && t.subject === last.subject && t.topic === last.topic)
  const target = task ? task.minutes / task.count : 4
  let signal
  if (same?.length >= 2 && same.slice(-2).every(r => r.outcome === 'wrong')) {
    const shared = last.labels.find(label => same.at(-2).labels.includes(label))
    signal = last.topic + '连续两次出错' + (shared ? '，都涉及' + shared : '') + '。建议先安排讲解，再用新题验证。'
  } else if (same?.length >= 2 && same.every(r => r.independent && r.outcome === 'correct' &&
    r.elapsed > 0 && r.elapsed < target * 45000)) {
    signal = last.topic + '连续独立答对且用时较短，可把剩余时间留给薄弱项。'
  } else if (last?.elapsed > target * 90000 || elapsed >= plan.minutes) {
    signal = '今天已用约 ' + elapsed + ' 分钟练习，建议缩减剩余任务。'
  } else if (last?.outcome === 'wrong') {
    signal = '最近一次练习出现错误，可以重新安排补弱顺序。'
  }
  return { elapsed, signal, count: rows.length, lastAt: last?.at }
}
