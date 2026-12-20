import { isDeepStrictEqual } from 'node:util'
import { categories, decisions } from '../shared/correction.js'
import { checkAnswer, requiresReasoning } from './tutor.js'
import { reviewQuestion } from './correctionReview.js'

function check(value, message) {
  if (!value) throw Object.assign(new Error(message), { status: 400 })
}

function validateReference(core, question, input) {
  const { prompt, answer, solution = '' } = input
  const array = ['blanks', 'multiple'].includes(question.mode)
  const validText = s => typeof s === 'string' && s.length <= 8000
  check(validText(prompt) && validText(solution) &&
    (array ? Array.isArray(answer) && answer.length <= 100 : typeof answer === 'string') &&
    [answer].flat().every(s => validText(s) && s.trim()), '请核对订正后的题干、参考答案与解析')
  check(question.mode !== 'blanks' || answer.length === question.answer.length, '请保留原题的填空数量')
  const reference = { prompt, answer, solution }
  const links = value => JSON.stringify(value).match(/\/api\/(?:assets|attachments)\/[\w-]+|data:image\//gi) || []
  const allowed = new Set(links(question))
  check(links(reference).every(url => allowed.has(url)), '订正时不能引入新的图片或附件')
  core.validateQuestion({ ...question, ...reference })
  return reference
}

// The original snapshot never changes. If the wording changes, keep both the
// original prompt and its reference together on the submitted paper.
export function applyReference(snapshot, correction, retry = false) {
  const reference = retry ? correction?.reference : correction?.current
  if (reference) snapshot.question = { ...snapshot.question, ...reference }
  return snapshot
}

function correctedGrade(item, decision, correction, config) {
  const correct = decision === 'unknown' ? null : decision === 'correct'
  const { state, question } = item
  const current = { ...question, ...correction.current }
  const assisted = item.result.assisted || item.chat.some(c => !c.after)
  const verified = correct !== null && !state.handwritten.length && !requiresReasoning(current, config.request, item.source) &&
    correction.original.result.reasoningValid !== false && item.result.reasoningValid !== false &&
    !item.events.some(event => event.type === 'stroke') && !Object.keys(state.values).length &&
    checkAnswer(current, state.answer) === correct
  const mastery = correct === null ? 'unknown' : !correct || state.uncertain ? 'review' :
    assisted || config.target && state.elapsed > config.target * 1000 ? 'unknown' : 'mastered'
  return {
    method: 'manual', correct, mastery, feedback: '人工订正后，' + decisions[decision] + '。',
    ...(assisted && { assisted: true }), ...(!verified && correct !== null && { self: true }),
  }
}

export async function correctAttempt({ item, input, config, userId, spaceId, core, ai }) {
  const { action, category, note = '', excluded = false, decision, reference, captures } = input
  const prior = item.correction
  if (action === 'restore') {
    check(prior, '这道题还没有纠错记录')
    return { correction: null, result: prior.original?.result ?? item.result, excluded: false }
  }
  check(['report', 'review', 'resolve'].includes(action) && categories.includes(category), '请选择问题类型')
  check(typeof note === 'string' && note.length <= 2000 && typeof excluded === 'boolean', '请检查纠错说明和统计设置')
  const correction = { ...prior, status: 'open', category, note: note.trim() }
  delete correction.decision
  if (category !== prior?.category || correction.note !== prior?.note || prior?.status === 'resolved')
    delete correction.review
  let result = item.result
  if (action === 'review') {
    check(result, '请先完成批改，再让 AI 独立解题')
    correction.review = await reviewQuestion({ item, userId, spaceId, core, ai, category, note, captures })
  } else if (action === 'resolve') {
    check(typeof decision === 'string' && Object.hasOwn(decisions, decision), '请选择处理方式')
    const changeGrade = !['keep', 'omit'].includes(decision)
    check(result || decision === 'keep', '请先完成批改再订正')
    check(!changeGrade || !result.skipped, '跳过或未答的题目不能改判')
    if (reference != null) {
      check(result, '请先完成批改再订正')
      correction.reference = validateReference(core, item.question, reference)
      if (reference.prompt === item.question.prompt) {
        if (!isDeepStrictEqual(reference.answer, item.question.answer))
          check(changeGrade || decision === 'omit' || result.skipped, '参考答案已改变，请重新选择作答判定')
        correction.current = { answer: reference.answer, solution: reference.solution || '' }
      }
    }
    if (changeGrade || reference != null) {
      const { answer, solution } = item.question
      correction.original ??= { result, answer, solution }
      if (changeGrade) result = correctedGrade(item, decision, correction, config)
    }
    correction.status = 'resolved'
    correction.decision = decision
  }
  correction.at = Date.now()
  return { correction, result, excluded: action === 'resolve' ? decision === 'omit' : excluded }
}
