import { topicKey } from '../shared/topics.js'
import { roadmap } from './roadmap.js'
import { calendar } from './studyPlan.js'

// Retain only links for follow-up evidence, never a second copy of a private
// note, the student's answer or the solution.
function link({ kind, at, title, sessionId, position, threadId, requestId, number }) {
  return kind === 'exam' ? { kind, at, title, threadId, requestId, number } : { kind, at, title, sessionId, position }
}

function report(db, core, userId, spaceId, timeZone) {
  const format = calendar(timeZone)
  const today = format.format(Date.now())
  const mistakes = []
  const latestTest = new Map()
  const retries = new Map()
  const questions = new Map()

  function add(evidence, subject, topic, revision, cause, attribution, key, repeat) {
    const { at, itemId, detail } = evidence
    if (!questions.has(key)) questions.set(key, questions.size)
    mistakes.push({
      ...link(evidence), date: format.format(at), itemId, revision, subject, topic,
      question: questions.get(key), repeat, cause, attribution, feedback: detail?.slice(0, 400),
      recurrences: [],
    })
  }

  // This callback runs in submission order. A successful retry can clear
  // the original, but only an unaided new question tests transfer.
  function practice({ evidence, subject, topic, result, assisted, repeat, revision, attribution, outcomes }) {
    const { sourceKey, outcome } = evidence
    const key = JSON.stringify([subject, sourceKey])
    if (outcome === 'correct' && questions.has(key)) retries.set(questions.get(key), link(evidence))
    if (!repeat && !assisted && !result.self) {
      for (const point of outcomes || [{ topic, outcome }]) {
        if (point.topic && ['correct', 'wrong'].includes(point.outcome))
          latestTest.set(topicKey(subject, point.topic), { ...link(evidence), correct: point.outcome === 'correct' })
      }
    }
    if (outcome === 'wrong') {
      const focus = outcomes ? outcomes.find(o => o.outcome === 'wrong')?.topic || '' : topic
      add(evidence, subject, focus, revision, result.cause, attribution, key, repeat)
    }
  }

  function exam({ evidence, item, topic, revision }) {
    if (item.outcome !== 'wrong') return
    const key = JSON.stringify([item.subject, evidence.threadId, evidence.requestId, item.number])
    add(evidence, item.subject, topic, revision, item.cause, item.attribution, key, false)
  }

  roadmap(db, core, userId, spaceId, undefined, { includeCauses: true, practice, exam })
  const prior = new Map()
  // Papers can be recorded long after the exam. Compare by local calendar
  // day, not by insertion time or an arbitrary order within one paper.
  mistakes.sort((a, b) => a.at - b.at)
  for (const row of mistakes) {
    const test = row.topic && latestTest.get(topicKey(row.subject, row.topic))
    if (test && test.at > row.at) row.followUp = test
    const retry = retries.get(row.question)
    if (retry && retry.at > row.at) row.retry = retry
    for (const code of row.attribution?.codes || []) {
      // Free-form explanations can describe unrelated mistakes.
      if (code === 'other') continue
      const key = JSON.stringify([row.subject, code])
      const seen = prior.get(key)
      const previous = seen?.last.date === row.date ? seen.previous : seen?.last
      if (!row.repeat && previous && previous.question !== row.question)
        row.recurrences.push({ code, previous: link(previous) })
      // Keep the previous day's baseline for every new question today.
      prior.set(key, { last: row, previous })
    }
  }
  return { today, records: mistakes.reverse() }
}

export function initMistakeCauses(app, db, core) {
  app.post('/api/study/:spaceId/causes', core.auth, (req, res) => {
    res.json(report(db, core, req.user.id, req.params.spaceId, req.body?.timeZone))
  })
}
