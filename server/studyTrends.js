import { isDeepStrictEqual } from 'node:util'
import { weekStart, shiftDate } from '../shared/studyDays.js'
import { topicKey } from '../shared/topics.js'
import { roadmap } from './roadmap.js'
import { canSchedule } from './dailySchedule.js'
import { calendar } from './studyPlan.js'
import { recallHistory } from './recallHistory.js'
import { structured } from './tutor.js'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const sample = () => ({ count: 0, hits: 0, total: 0 })

// Unknown answers contribute time and volume but neither a win nor a loss.
function score(bucket, hit) {
  bucket.count++
  if (hit === null) return
  bucket.total++
  if (hit) bucket.hits++
}

function weekStats(week) {
  return {
    week, count: 0, elapsed: 0, activeDays: 0,
    independent: sample(), repeat: sample(), assisted: sample(), self: sample(),
    day: sample(), weekRetention: sample(), recurrence: sample(),
    recall: { hits: 0, total: 0, hard: 0, again: 0 },
  }
}

function link({ kind, title, at, sessionId, position, threadId, requestId, number }) {
  return kind === 'exam' ? { kind, title, at, threadId, requestId, number } : { kind, title, at, sessionId, position }
}

// The device's local dates determine both week boundaries and retest intervals.
// Use the complete history for repeats and baselines, including before the chart.
function report(db, core, userId, spaceId, input, includeRecall) {
  const format = calendar(input?.timeZone)
  const today = format.format(Date.now())
  const currentWeek = weekStart(today)
  const { subject = '', week = currentWeek } = input
  if (typeof subject !== 'string' || subject.length > 4000) throw fail('请选择有效的学科。')
  if (typeof week !== 'string' || !/^[1-9]\d{3}-\d\d-\d\d$/.test(week) ||
      !Number.isFinite(Date.parse(week)) || weekStart(week) !== week || week > currentWeek)
    throw fail('请选择本周或过去一周的周一。')
  const weeks = Array.from({ length: 6 }, (_, i) => weekStats(shiftDate(week, (i - 5) * 7)))
  const days = Array.from({ length: 7 }, (_, i) => ({ date: shiftDate(week, i), count: 0, elapsed: 0 }))
  const subjects = new Set()
  const last = new Map()
  const records = []
  const kinds = new Map()
  const transitions = new Map(weeks.map(w => [w.week, new Map()]))
  let earliest = today
  let lastDay

  function matches(name, date) {
    if (name) subjects.add(name)
    if (date < earliest) earliest = date
    return (!subject || name === subject) && date <= days[6].date
  }

  function practice({ subject, topic, kind, elapsed, assisted, result, evidence, repeat, outcomes }) {
    const { sessionId, position, title, at } = evidence
    const date = format.format(at)
    if (!matches(subject, date)) return
    const group = assisted ? 'assisted' : result.self ? 'self' : repeat ? 'repeat' : 'independent'
    const correct = result.reasoningValid === false ? false : result.correct ?? null
    // Compare consecutive judged, unaided first attempts on the same primary
    // skill. A successful retry or a hint cannot reset a previous mistake.
    let previous
    const skillCorrect = outcomes
      ? ({ correct: true, wrong: false }[outcomes.find(o => o.topic === topic)?.outcome] ?? null) : correct
    if (group === 'independent' && topic && skillCorrect !== null) {
      const skill = topicKey(subject, topic)
      previous = last.get(skill)
      last.set(skill, { date, sessionId, position, title, correct: skillCorrect })
    }
    if (date < weeks[0].week) return
    const stats = weeks.findLast(w => w.week <= date)
    if (date !== lastDay) stats.activeDays++
    lastDay = date
    stats.count++
    stats.elapsed += elapsed
    score(stats[group], correct)
    const recurrence = previous?.correct === false
    if (recurrence) score(stats.recurrence, !skillCorrect)
    let retention = null
    if (previous?.correct && date > previous.date) {
      retention = date >= shiftDate(previous.date, 7) ? 'week' : 'day'
      score(retention === 'week' ? stats.weekRetention : stats.day, correct)
    }

    if (group === 'independent' && date >= weeks.at(-2).week) {
      const type = JSON.stringify([subject, kind])
      if (!kinds.has(type)) kinds.set(type, { subject, kind, count: 0, elapsed: 0, previousCount: 0, previousElapsed: 0 })
      const timing = kinds.get(type)
      if (date < week) {
        timing.previousCount++
        timing.previousElapsed += elapsed
      } else {
        timing.count++
        timing.elapsed += elapsed
      }
    }
    if (date < week) return
    const daily = days.find(d => d.date === date)
    daily.count++
    daily.elapsed += elapsed
    records.push({
      sessionId, position, title, subject, topic, kind, at, elapsed, date, group, correct, retention, recurrence,
      ...((retention || recurrence) && { previous }),
    })
  }

  // Count each skill at most once per week, from its opening status to its
  // closing status. Keep the evidence that actually triggered that last move.
  function change({ subject, topic, id }, evidence, before, to) {
    const date = format.format(evidence.at)
    if (!matches(subject, date) || date < weeks[0].week) return
    const changes = transitions.get(weekStart(date))
    const from = changes.get(id)?.from ?? before
    if (from === to) changes.delete(id)
    else changes.set(id, { subject, topic, from, to, evidence: link(evidence) })
  }

  const { nodes } = roadmap(db, core, userId, spaceId, undefined, { practice, change })
  // Preserve the selected week's closing status and evidence. Later progress
  // can remove a topic from follow-up practice without rewriting that week.
  const selected = transitions.get(week)
  const weak = status => status === 'review' || status === 'verify'
  for (const node of nodes) {
    const row = selected.get(node.id)
    if (row && weak(row.to) && weak(node.status) && canSchedule(node)) row.practiceStatus = node.status
  }
  const reviews = includeRecall ? recallHistory(db, userId, spaceId, format) : []
  for (const { subject, date, rating } of reviews) {
    if (!matches(subject, date) || date < weeks[0].week) continue
    const { recall } = weeks.findLast(w => w.week <= date)
    recall.total++
    if (rating === 'good') recall.hits++
    else if (rating === 'hard') recall.hard++
    else recall.again++
  }
  for (const stats of weeks) {
    const counts = new Map()
    for (const { from, to } of transitions.get(stats.week).values()) {
      const key = from + '-' + to
      if (!counts.has(key)) counts.set(key, { from, to, count: 0 })
      counts.get(key).count++
    }
    stats.transitions = [...counts.values()]
  }
  return {
    today, currentWeek, earliestWeek: weekStart(earliest), week, subject, subjects: [...subjects].sort(),
    weeks, days, records: records.reverse(),
    kinds: [...kinds.values()].filter(k => k.count).sort((a, b) => b.count - a.count),
    changes: [...selected.values()].sort((a, b) => b.evidence.at - a.evidence.at),
  }
}

const task =
  '根据匿名统计写一份给学生看的简短周报。返回 {"summary":"中文纯文本"}，约 150 字。' +
  'selected 为所选周，previous 为前一整周。days 从周一排到本周已过的最后一天，少于七天说明这周尚未结束。' +
  'count 是作答次数，elapsed 为毫秒，activeDays 是练习天数。' +
  'independent 独立新题，repeat 原题重做，assisted 用过助教，self 自评。hits/total 是判定正确数/可判断数。' +
  'day、weekRetention 为同考点上次独立新题答对后，分别隔 1–6 天和至少 7 天再做独立新题的答对数/样本数。' +
  'recurrence 为同考点上次独立新题答错后，再做独立新题的答错数/样本数。' +
  'transitions 为地图状态净变化，包含确认的考卷。unseen 未评估，verify 待验证，review 需巩固，steady 近期稳定。' +
  '指出最值得关注的一两个变化和下一周能执行的建议。注明关键样本量，分母为零时不判断趋势。' +
  '样本少或周未结束时避免下定论，不推断学科、知识点、错因和个人情况，不声称已调整计划。'

// Allow only aggregate numeric measures and fixed map status codes. No dates,
// labels, practice or exam links, answers, comments or client-supplied stats.
function summaryData({ weeks, days, today }) {
  function aggregate({ count, elapsed, activeDays, independent, repeat, assisted, self, day, weekRetention, recurrence, transitions }) {
    return { count, elapsed, activeDays, independent, repeat, assisted, self, day, weekRetention, recurrence, transitions }
  }
  return {
    selected: aggregate(weeks.at(-1)), previous: aggregate(weeks.at(-2)),
    days: days.filter(d => d.date <= today).map(({ count, elapsed }) => ({ count, elapsed })),
  }
}

export function initStudyTrends(app, db, core, ai) {
  const path = '/api/study/:spaceId/trends'
  const read = (req, includeRecall = false) => report(db, core, req.user.id, req.params.spaceId, req.body, includeRecall)
  app.post(path, core.auth, (req, res) => res.json(read(req, true)))
  app.post(path + '/summary', core.auth, async (req, res) => {
    const data = summaryData(read(req))
    if (!data.selected.count && !data.selected.transitions.length) throw fail('本周暂无可以总结的记录。')
    const { summary } = await structured(ai, req.user.id, task, data, [], { task: 'study' })
    if (typeof summary !== 'string' || !summary.trim() || summary.length > 2000)
      throw fail('AI 没有返回可用的周报，请重试。', 502)
    if (!isDeepStrictEqual(data, summaryData(read(req)))) throw fail('学习记录已变化，请刷新周报后重新生成。', 409)
    res.json({ summary: summary.trim() })
  })
}
