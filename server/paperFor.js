import { selectedExam } from './exams.js'
import { roadmap } from './roadmap.js'
import { needsReview } from '../shared/worksheet.js'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const normalize = s => s.trim().normalize('NFKC')

export function paperFor(db, core, userId, spaceId, config) {
  let title, items
  if (config.examRef) {
    const exam = selectedExam(db, userId, spaceId, config.examRef)
    title = exam.title
    items = exam.items.filter(i => i.outcome === 'wrong')
  } else if (config.followupOf) {
    const row = db.prepare('SELECT config FROM practice WHERE id=? AND userId=? AND spaceId=?')
      .get(config.followupOf, userId, spaceId)
    if (!row) throw fail('找不到这份练习。', 404)
    const source = JSON.parse(row.config)
    const attempts = db.prepare('SELECT position,snapshot,state,result FROM attempts WHERE practiceId=? ORDER BY position')
      .all(config.followupOf)
    if (!source.worksheet || attempts.length !== source.count || attempts.some(i => !i.result))
      throw fail('整份练习批改完成后才能规划补练。')
    title = [source.subject, source.topic].filter(Boolean).join(' · ') || '上次练习'
    items = attempts.flatMap(row => {
      const result = JSON.parse(row.result), state = JSON.parse(row.state)
      if (!needsReview({ result, uncertain: state.uncertain })) return []
      const { subject, tags, question } = JSON.parse(row.snapshot)
      return [{
        number: String(row.position + 1), subject, topic: tags[0] || source.topic, gap: result.gap,
        prompt: question.prompt.slice(0, 400), answer: JSON.stringify(state.answer).slice(0, 400),
        outcome: result.correct === false || result.reasoningValid === false ? 'wrong' : 'verify',
        evidence: result.feedback.slice(0, 500), uncertain: state.uncertain, assisted: result.assisted,
      }]
    })
  } else return null

  const nodes = roadmap(db, core, userId, spaceId).nodes
  const excluded = (subject, topic) => nodes.some(n => n.excluded && normalize(n.subject) === normalize(subject) &&
    [n.topic, ...n.aliases].some(name => normalize(name) === normalize(topic)))
  items = items.filter(i => (!config.subject || normalize(config.subject) === normalize(i.subject)) &&
    !excluded(i.subject, i.topic))
  for (const item of items) {
    if (item.gap && excluded(item.subject, item.gap.focus)) delete item.gap
  }
  if (!items.length) throw fail('没有可补练的题目。请检查所选学科、作答结果和未学标记。')
  const subjects = new Set(items.map(i => i.subject))
  if (subjects.size > 1) throw fail('这份卷子含多个学科，请先填写其中一个学科。')
  return { title, items }
}
