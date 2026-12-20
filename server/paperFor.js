import { confirmedExams, selectedExam } from './exams.js'
import { roadmap } from './roadmap.js'
import { examNumber, examSourceRevision } from '../shared/examSources.js'
import { topicKey } from '../shared/topics.js'
import { needsReview } from '../shared/worksheet.js'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const normalize = s => s.trim().normalize('NFKC')

function exclusions(db, core, userId, spaceId) {
  const { nodes } = roadmap(db, core, userId, spaceId)
  const skipped = new Set(nodes.filter(n => n.excluded).flatMap(n =>
    [n.topic, ...n.aliases].map(topic => topicKey(n.subject, topic))))
  return (subject, topic) => skipped.has(topicKey(subject.trim(), topic.trim()))
}

export function planningExams(db, core, userId, spaceId) {
  const exams = confirmedExams(db, userId, spaceId, { withAttachments: true })
  if (!exams.length) return []
  const excluded = exclusions(db, core, userId, spaceId)
  return exams.sort((a, b) => b.at - a.at).map(exam => {
    const { threadId, requestId, title, at, items, attachments } = exam
    const choices = items.map(({ number, subject, topic, outcome, evidence }) => ({
      number, subject, topic, outcome, evidence, excluded: outcome === 'unstudied' || excluded(subject, topic),
    }))
    return {
      ref: { threadId, requestId, revision: examSourceRevision(exam) }, title, at, attachments, items: choices,
      subjects: [...new Set(items.map(i => i.subject))],
      wrong: choices.filter(i => i.outcome === 'wrong' && !i.excluded).length,
    }
  })
}

function selectedPapers(db, userId, spaceId, selections) {
  const items = []
  const sources = selections.map(({ ref, subject, numbers, attachmentIds }, index) => {
    const exam = selectedExam(db, userId, spaceId, ref, attachmentIds)
    const byNumber = new Map(exam.items.filter(i => i.subject === subject).map(i => [i.number, i]))
    for (const number of numbers) {
      const item = byNumber.get(number)
      if (!item) throw fail('找不到所选的原卷题号，请重新选择并规划。', 409)
      items.push({ ...item, number: examNumber(index, number), originalNumber: number, source: index + 1 })
    }
    return { title: exam.title, at: exam.at, attachments: exam.attachments }
  })
  const title = sources.length === 1 ? sources[0].title : `${sources.length} 份参考考卷`
  return { title, items, sources }
}

function sourcePaper(db, userId, spaceId, config) {
  if (config.examSources) {
    const subject = normalize(config.subject || config.examSources[0].subject)
    if (config.examSources.some(s => normalize(s.subject) !== subject))
      throw fail('请确认参考考卷和练习的学科一致。')
    return selectedPapers(db, userId, spaceId, config.examSources)
  }
  if (config.examRef) {
    const exam = selectedExam(db, userId, spaceId, config.examRef)
    return { title: exam.title, items: exam.items.filter(i => i.outcome === 'wrong') }
  }
  if (config.followupOf) {
    const row = db.prepare('SELECT config FROM practice WHERE id=? AND userId=? AND spaceId=?')
      .get(config.followupOf, userId, spaceId)
    if (!row) throw fail('找不到这份练习。', 404)
    const source = JSON.parse(row.config)
    const attempts = db.prepare('SELECT position,snapshot,state,result,excluded FROM attempts WHERE practiceId=? ORDER BY position')
      .all(config.followupOf)
    if (!source.worksheet || attempts.length !== source.count || attempts.some(i => !i.result))
      throw fail('整份练习批改完成后才能规划补练。')
    const title = [source.subject, source.topic].filter(Boolean).join(' · ') || '上次练习'
    const items = attempts.flatMap(row => {
      const result = JSON.parse(row.result), state = JSON.parse(row.state)
      if (!needsReview({ result, uncertain: state.uncertain, excluded: row.excluded })) return []
      const { subject, tags, question, rubric } = JSON.parse(row.snapshot)
      const errors = result.steps?.filter(s => s.status === 'error').map(s => ({
        topic: rubric[s.id - 1].topic, part: rubric[s.id - 1].part, evidence: s.evidence,
      }))
      return [{
        number: String(row.position + 1), subject, topic: errors?.[0]?.topic || tags[0] || source.topic, gap: result.gap,
        ...(errors?.length && { errors }),
        prompt: question.prompt.slice(0, 400), answer: JSON.stringify(state.answer).slice(0, 400),
        outcome: result.correct === false || result.reasoningValid === false ? 'wrong' : 'verify',
        evidence: result.feedback.slice(0, 500), uncertain: state.uncertain, assisted: result.assisted,
      }]
    })
    return { title, items }
  }
}

export function paperFor(db, core, userId, spaceId, config) {
  const paper = sourcePaper(db, userId, spaceId, config)
  if (!paper) return null
  const excluded = exclusions(db, core, userId, spaceId)
  for (const item of paper.items) {
    if (!item.errors) continue
    item.errors = item.errors.filter(e => !excluded(item.subject, e.topic))
    if (item.errors.length) item.topic = item.errors[0].topic
  }
  const items = paper.items.filter(i => (!config.subject || normalize(config.subject) === normalize(i.subject)) &&
    i.outcome !== 'unstudied' && !excluded(i.subject, i.topic))
  // A hand-picked list must not silently shrink when the learner changes the map.
  if (paper.sources && items.length !== paper.items.length)
    throw fail('所选题目包含未学考点，请重新选择并规划。', 409)
  if (config.examMode === 'remedy' && !items.some(i => i.outcome === 'wrong'))
    throw fail('错因补练需要选入错题，也可以改用考点复习或变式提高。')
  for (const item of items) {
    if (item.gap && excluded(item.subject, item.gap.focus)) delete item.gap
  }
  if (!items.length) throw fail('没有可补练的题目。请检查所选学科、作答结果和未学标记。')
  const subjects = new Set(items.map(i => i.subject))
  if (subjects.size > 1) throw fail('这份卷子含多个学科，请先填写其中一个学科。')
  return { ...paper, items }
}
