import { practiceCandidates } from './practiceCandidates.js'
import { dailyMinutes, isWeekend, scheduleForDate, shiftDate } from '../shared/studyDays.js'
import { holidayCalendar } from './holidayCalendar.js'

const minutesPerQuestion = 4
const questionCounts = { mistake: 3, verify: 2, unseen: 3, review: 1, challenge: 2 }
const order = {
  全面摸底: ['unseen', 'mistake', 'verify', 'review'],
  集中补弱: ['mistake', 'verify', 'review', 'unseen'],
  考前复测: ['review', 'mistake', 'verify', 'unseen'],
}

export function unstudied(node) {
  return node.excluded || (node.status === 'unseen' && node.evidence.some(e => e.outcome === 'unstudied'))
}

export function canSchedule(node) {
  return !!node && !unstudied(node) && !!node.subject.trim() && node.subject.length <= 80 &&
    !!node.topic.trim() && node.topic.length <= 200 && (node.status !== 'unseen' || node.materials.length > 0)
}

export function covered(node) {
  return node.evidence.some(e => !e.clue && !e.indirect && ['correct', 'wrong', 'verify'].includes(e.outcome))
}

function examBudget(settings, today, end, days, holidays) {
  // Count whole weeks first, then at most six more days. A few minutes
  // left over on one day cannot be carried into the next day's question.
  let rest = Math.floor(days / 7) * 2
  const first = new Date(today).getUTCDay()
  for (let i = 0; i < days % 7; i++) {
    const weekday = (first + i) % 7
    if (weekday === 0 || weekday === 6) rest++
  }
  const usable = minutes => Math.floor(minutes / minutesPerQuestion) * minutesPerQuestion
  const workday = usable(settings.minutes)
  const weekend = usable(settings.weekendMinutes ?? settings.minutes)
  let budget = (days - rest) * workday + rest * weekend
  // Correct the regular budget once per date, even when a school override,
  // a holiday and a temporary week all coincide.
  const exceptions = new Set([...Object.keys(holidays), ...Object.keys(settings.dayOverrides || {})])
  for (const start of Object.keys(settings.weekOverrides || {}))
    for (let i = 0; i < 7; i++) exceptions.add(shiftDate(start, i))
  for (const date of exceptions) {
    if (date >= today && date <= end)
      budget += usable(dailyMinutes(settings, date, holidays)) - (isWeekend(date) ? weekend : workday)
  }
  return budget
}

function summarize(goal, today, byId, targets, settings, holidays) {
  // Subtract calendar dates at UTC midnight, independent of DST or the server's time zone.
  const days = (Date.parse(goal.date) - Date.parse(today)) / 86_400_000
  const phase = days < 0 ? '已结束' : days <= 2 ? '考前复测' : days <= 7 ? '集中补弱' : '全面摸底'
  const stats = { id: goal.id, days, phase, total: 0, covered: 0, steady: 0, weak: 0, excluded: 0, missing: 0 }
  for (const id of new Set(goal.topicIds)) {
    const node = byId.get(id)
    if (node && unstudied(node)) stats.excluded++
    else if (!canSchedule(node)) stats.missing++
    else {
      stats.total++
      if (covered(node)) stats.covered++
      if (node.status === 'steady') stats.steady++
      if (node.status === 'review') stats.weak++
      if (days >= 0) {
        if (!targets.has(id)) targets.set(id, [])
        targets.get(id).push(stats)
      }
    }
  }
  stats.diagnosticMinutes = (stats.total - stats.covered) * minutesPerQuestion
  if (days >= 0) stats.availableMinutes = examBudget(settings, today, goal.date, days + 1, holidays)
  return stats
}

function nextRound(rounds, key) {
  const round = rounds.get(key) || 0
  rounds.set(key, round + 1)
  return round
}

export function dailySchedule(nodes, settings, today, now, localOnly = false, holidays = holidayCalendar().days) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const targets = new Map()
  const goals = settings.goals.map(goal => summarize(goal, today, byId, targets, settings, holidays))
  const preparing = goals.some(goal => goal.days >= 0)
  const scope = nodes.filter(node => preparing ? targets.has(node.id) : canSchedule(node))

  // Consider the full scope before prioritizing. Otherwise a small subject or a
  // near exam could be lost past the normal suggestion preview's 24-item limit.
  const candidates = practiceCandidates(scope, { now, limit: scope.length })
  const localCount = item => item.retryId ? 1 : byId.get(item.id).bankCount || 0
  if (localOnly && !candidates.some(localCount)) {
    // A recent success can be the only topic available without AI. Include
    // the bank's own fallback in that case, even if other topics are due.
    const bank = scope.filter(node => node.bankCount)
    candidates.push(...practiceCandidates(bank, { now, limit: bank.length }))
  }
  const categories = new Map()
  const ranked = candidates.map(item => {
    const exams = (targets.get(item.id) || []).sort((a, b) => a.days - b.days)
    const first = exams[0]
    const available = localOnly && localCount(item)
    const needsAI = Number(localOnly && !available)
    let rank = 0
    if (first && item.category !== 'challenge') {
      const sequence = order[first.phase]
      const round = nextRound(categories, JSON.stringify([item.subject, first.days, item.category, needsAI]))
      rank = round * sequence.length + sequence.indexOf(item.category)
    }
    // A short runway calls for sampling more new topics instead of spending
    // the whole session on a few three-question diagnostics.
    const pace = first && item.category === 'unseen' && first.diagnosticMinutes
      ? Math.max(1, Math.floor(first.availableMinutes / first.diagnosticMinutes))
      : Infinity
    const count = Math.min(questionCounts[item.category], available || Infinity, pace)
    return { item, exams, days: first?.days ?? 0, rank, count, needsAI }
  })
  // Rotate categories within each exam, then take one topic per subject before
  // repeating. The nearest exam breaks ties before the preferred subject.
  ranked.sort((a, b) => a.needsAI - b.needsAI || a.days - b.days || a.rank - b.rank)
  const subjects = new Map()
  for (const row of ranked) row.round = nextRound(subjects, row.item.subject)
  const { priority } = scheduleForDate(settings, today)
  ranked.sort((a, b) => a.needsAI - b.needsAI || a.round - b.round || a.days - b.days ||
    Number(b.item.subject === priority) - Number(a.item.subject === priority))

  let remaining = Math.floor(dailyMinutes(settings, today, holidays) / minutesPerQuestion)
  const tasks = []
  for (const { item, exams, count: desired } of ranked) {
    if (!remaining) break
    const count = Math.min(remaining, desired)
    tasks.push({ ...item, count, minutes: count * minutesPerQuestion, goalIds: exams.map(g => g.id) })
    remaining -= count
  }
  return { tasks, goals }
}
