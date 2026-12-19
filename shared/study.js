import { searchText } from './topics.js'
import { causeLabels } from './mistakeCauses.js'

export const retryLimit = 20

// Only direct evidence counts for exam coverage and chapter practice.
export function unstudied(node) {
  return node.excluded || (node.status === 'unseen' && node.evidence.some(e => e.outcome === 'unstudied'))
}

export function covered(node) {
  return node.evidence.some(e => !e.clue && !e.indirect && ['correct', 'wrong', 'verify'].includes(e.outcome))
}

// A correct choice can hide a reasoning error. Uncertainty alone isn't a mistake.
export function isMistake({ result, excluded }) {
  return !excluded && !!result && !result.skipped && (result.correct === false || result.reasoningValid === false)
}

export const subjectOf = record => record.subject || record.session.config.subject

// Resolve repeats across the entire space before filtering. A search for an old
// grading comment must not hide the later independent success that cleared it.
export function pendingMistakes(records) {
  const latest = new Map()
  for (const record of records) {
    if (record.excluded || (!isMistake(record) && !record.independent)) continue
    const key = JSON.stringify([subjectOf(record), record.questionKey || record.id])
    const prior = latest.get(key)
    if (!prior || record.submittedAt > prior.submittedAt ||
        (record.submittedAt === prior.submittedAt && isMistake(record))) latest.set(key, record)
  }
  return new Set([...latest.values()].filter(isMistake))
}

export function historyGroups(records, subject, query) {
  const words = searchText(query).trim().toLowerCase().split(/\s+/).filter(Boolean)
  const groups = {
    sessions: new Set(), all: [], mistakes: [], flag: [], uncertain: [], open: [], pending: [],
    mastered: [], review: [], unknown: [], disputes: [], resolved: [],
  }
  for (const record of records) {
    if (subject && subject !== subjectOf(record)) continue
    const { session, result } = record
    if (words.length) {
      const text = searchText([
        subjectOf(record), session.config.topic, ...record.tags, record.title, record.kind,
        record.prompt, result?.feedback, record.correction?.category,
        record.attribution?.codes.map(code => causeLabels[code]).join(' '), record.attribution?.note,
      ].join('\n')).toLowerCase()
      if (!words.every(word => text.includes(word))) continue
    }
    groups.sessions.add(session)
    groups.all.push(record)
  }
  // Opening an old answer updates the session time, not the submission time.
  const at = r => r.submittedAt ?? r.session.updatedAt
  groups.all.sort((a, b) => at(b) - at(a))
  for (const record of groups.all) {
    const { result } = record
    if (isMistake(record)) groups.mistakes.push(record)
    if (record.correction?.status === 'open') groups.disputes.push(record)
    if (record.correction?.status === 'resolved') groups.resolved.push(record)
    if (record.flag) groups.flag.push(record)
    if (record.uncertain) groups.uncertain.push(record)
    // A worksheet locks all answers at once, but grading can be interrupted.
    if (!result) {
      if (record.submittedAt != null) groups.pending.push(record)
      else groups.open.push(record)
    } else if (!record.excluded) groups[result.mastery].push(record)
  }
  return { ...groups, sessions: [...groups.sessions] }
}
