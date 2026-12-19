import { isDeepStrictEqual } from 'node:util'
import { examCause, examSourceRevision } from '../shared/examSources.js'
import { causeTask, readAttribution, readCause } from '../shared/mistakeCauses.js'

export const examTask =
  '本轮专门分析考卷，practice:null。先区分题干、学生作答、教师批注、参考答案和未学范围。只根据本轮上传的考卷或学生明确描述的作答、批改记录，不凭参考资料或历史成绩猜测。' +
  'reply 简明说明主要发现、未能辨认的范围和需要核对的地方。仅提出草稿，经用户确认才记入学习地图。' +
  '另返回 exam:{title,items:[{number,subject,stage,topic,outcome,evidence,gap?,cause?}]}。每道可辨认题或小题独占一行，最多100项。number 是卷面题号字符串，如 12(2)。topic 是本题主要知识点。stage 是知识点所属学段，不确定留空。' +
  '与本轮 required 或 sources 中的知识点同义时，沿用其名称（meta.roadmap.topic、前置知识名称或标签）。也可提出资料之外的概念。若有 parentTopics，对 topic 和 gap.focus 分别判断，归属写在 item.parent 和 item.gap.parent。' +
  'outcome 取 correct、wrong、unknown、unstudied。看不清、空白、没有作答证据、只有标准答案或无法确定评分的题一律 unknown。明确尚未学过的题设为 unstudied。' +
  'evidence 简短注明页码、具体作答或卷面批改依据，分清教师给分和你的判断。只在 wrong 且有具体推导错误支持时附 gap:{focus,stage}，focus 填需要验证的前置技能，可跨学段。只选错、丢分或偶发笔误不足以推断前置技能。' +
  'topic 和 gap.focus 都用于汇总知识点，必须是简短、可复用的教材术语或规则名称，通常 2 至 12 字。同一知识点采用同名。不要写成问句、建议或“验证能否……”等句子。' +
  '仅对 outcome 为 wrong 的小题逐题分析错因，建议写在对应的 item.cause。' + causeTask +
  '不要提取考生姓名、学校、准考证号等身份信息。题目都无法辨认时设 exam:null，并说明需要补充什么。'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const outcomes = new Set(['correct', 'wrong', 'unknown', 'unstudied'])

function fields(value, accept, previous) {
  const draft = !previous
  function text(input, limit) {
    const s = typeof input === 'string' ? input.trim() : ''
    if (!draft && s.length > limit) throw fail('考卷条目超长，请缩短后再保存。')
    return s.slice(0, limit)
  }
  const title = text(value.title, 160)
  if (!draft && !title) throw fail('请填写试卷名称。')
  const numbers = new Set()
  const items = value.items.map((item) => {
    if (!item || typeof item !== 'object') throw fail('考卷条目格式不完整。', draft ? 502 : 400)
    const number = text(Number.isInteger(item.number) ? String(item.number) : item.number, 40)
    const subject = text(item.subject, 80)
    const stage = text(item.stage, 80)
    const topic = text(item.topic, 120)
    const evidence = text(item.evidence, 500)
    let { outcome } = item
    if (!outcomes.has(outcome) || (!evidence && ['correct', 'wrong'].includes(outcome))) {
      if (!draft) throw fail('请检查判定，答对或答错的题需要作答或批改依据。')
      outcome = 'unknown'
    }
    if (!draft && !(number && subject && topic)) throw fail('请补全每一项的题号、学科和知识点。')
    const key = JSON.stringify([subject, number.normalize('NFKC')])
    if (!draft && numbers.has(key)) throw fail('同一学科的题号不能重复，请标明小题号。')
    numbers.add(key)
    const focus = outcome === 'wrong' && text(item.gap?.focus, 120)
    const gap = focus && focus !== topic ? { focus, stage: text(item.gap?.stage, 80) } : null
    const parent = accept?.(subject, topic, item.parent)
    if (gap && accept?.(subject, focus, item.gap.parent)) gap.parent = item.gap.parent
    const row = { number, subject, stage, topic, evidence, outcome, ...(parent && { parent }), ...(gap && { gap }) }
    if (outcome === 'wrong') {
      const cause = draft ? readCause(item.cause) : examCause(previous.items, row)
      if (cause) row.cause = cause
      // Recording the paper alone does not confirm the model's attribution.
      const attribution = !draft && readAttribution(item.attribution)
      if (attribution) row.attribution = attribution
    }
    return row
  })
  return { title: title || '考卷', items }
}

export function examDraft(value, accept) {
  if (!Array.isArray(value?.items) || !value.items.length) return
  if (value.items.length > 100) throw fail('一次最多记录 100 道小题，请分开上传。', 502)
  return { ...fields(value, accept), at: Date.now(), revision: 1, confirmed: false }
}

// Only these fields enter worksheet planning and generation. Changes to a
// private note must neither reach the model nor invalidate a running stream.
function worksheetSource({ title, at, confirmed, items }) {
  return { title, at, confirmed, items: items.map(({ attribution, cause, ...item }) => item) }
}

// A conversation turn owns the exam. Editing replaces its evidence and deletion removes it.
export function reviseExam(previous, body) {
  if (!previous) throw fail('找不到对应的考卷分析。', 404)
  const { at, confirmed, revision } = body
  if (typeof confirmed !== 'boolean') throw fail('请选择确认或撤回记录。')
  let next = { ...previous, confirmed }
  if (confirmed) {
    if (!Number.isSafeInteger(at) || at <= 0 || at > Date.now()) throw fail('考试日期无效。')
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) throw fail('请保留 1 到 100 道题。')
    // Retain or discard the original suggestion. A renamed topic or a
    // changed subject must not inherit a classification for a different skill.
    const accept = (subject, topic, parent) => parent && previous.items.some(i =>
      i.subject === subject && ((i.parent === parent && i.topic === topic) ||
        (i.gap?.parent === parent && i.gap.focus === topic))) ? parent : undefined
    next = { ...next, at, ...fields(body, accept, previous) }
  }
  if (isDeepStrictEqual(previous, next)) return previous
  if (revision !== previous.revision) throw fail('这份考卷已更新，请重新打开对话。', 409)
  if (isDeepStrictEqual(worksheetSource(previous), worksheetSource(next)))
    next.sourceRevision = examSourceRevision(previous)
  else delete next.sourceRevision
  return { ...next, revision: revision + 1 }
}

export function confirmedExams(db, userId, spaceId, { withAttachments = false } = {}) {
  // Original files belong to the analysis turn. Only the paper picker needs
  // to list them, not the learning map or assistant's study lookups.
  const files = withAttachments ? ", entry -> '$.attachments' attachments" : ''
  return db.prepare(
    `SELECT threadId,requestId,json_extract(entry,'$.exam') AS exam${files}
     FROM conversations JOIN turns ON conversations.id=turns.threadId
     WHERE userId=? AND spaceId=? AND json_extract(entry,'$.exam.confirmed')=1`
  ).all(userId, spaceId).map(({ threadId, requestId, exam, attachments }) => ({
    threadId, requestId, ...JSON.parse(exam), ...(withAttachments && { attachments: JSON.parse(attachments) || [] }),
  }))
}

// Recheck at planning and creation time. Never fall back to a more recent
// paper, an old draft in chat history, or another member's exam.
export function selectedExam(db, userId, spaceId, ref, attachmentIds) {
  if (!ref || typeof ref.threadId !== 'string' || typeof ref.requestId !== 'string')
    throw fail('请选择已确认的考卷。')
  const row = db.prepare(
    `SELECT entry -> '$.exam' exam, entry -> '$.attachments' attachments
      FROM conversations JOIN turns ON conversations.id=turns.threadId
      WHERE userId=? AND spaceId=? AND threadId=? AND requestId=?`
  ).get(userId, spaceId, ref.threadId, ref.requestId)
  if (!row?.exam) throw fail('找不到这份考卷，请重新选择。', 404)
  const record = JSON.parse(row.exam)
  if (!record.confirmed || examSourceRevision(record) !== ref.revision)
    throw fail('考卷已修改或撤回，请重新选择并规划。', 409)
  const exam = { ...worksheetSource(record), revision: ref.revision }
  if (!attachmentIds) return exam
  const files = JSON.parse(row.attachments) || []
  const attachments = attachmentIds.map(id => {
    const file = files.find(a => a.id === id)
    if (!file) throw fail('请选择这份考卷分析时上传的附件。')
    return file
  })
  return { ...exam, attachments }
}
