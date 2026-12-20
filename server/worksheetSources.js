import { examModes, maxExamItems } from '../shared/examSources.js'

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status })
}

function examReference(ref) {
  check(typeof ref?.threadId === 'string' && ref.threadId && ref.threadId.length <= 120 &&
    typeof ref.requestId === 'string' && ref.requestId && ref.requestId.length <= 120 &&
    Number.isSafeInteger(ref.revision), '请选择已确认的考卷')
  return { threadId: ref.threadId, requestId: ref.requestId, revision: ref.revision }
}

// Keep legacy shortcuts and saved worksheets tied to their single-paper, mistake-only scope.
export function worksheetSources({ worksheet, followupOf, examRef, examSources, examMode = 'review', examExpand = false }) {
  const selected = [followupOf, examRef, examSources].filter(Boolean)
  if (!selected.length) return {}
  check(worksheet === true && selected.length === 1, '请检查整卷练习的参考来源')
  if (followupOf) {
    check(typeof followupOf === 'string', '请检查补练来源')
    return { followupOf }
  }
  if (examRef) return { examRef: examReference(examRef) }
  check(Array.isArray(examSources) && examSources.length > 0 && examSources.length <= maxExamItems &&
    typeof examMode === 'string' && Object.hasOwn(examModes, examMode) &&
    typeof examExpand === 'boolean', '请检查参考考卷和使用方式')
  const seen = new Set()
  let total = 0
  const sources = examSources.map(entry => {
    const ref = examReference(entry?.ref)
    const key = JSON.stringify([ref.threadId, ref.requestId])
    check(!seen.has(key), '请勿重复选择同一份考卷')
    seen.add(key)
    const { subject, numbers, attachmentIds = [] } = entry
    check(typeof subject === 'string' && subject.trim() && subject.length <= 80 &&
      Array.isArray(numbers) && numbers.length > 0 && numbers.length <= 100 &&
      numbers.every(n => typeof n === 'string' && n && n.length <= 40) &&
      new Set(numbers).size === numbers.length, '请检查参考考卷的学科和题号')
    check(Array.isArray(attachmentIds) && attachmentIds.length <= 6 &&
      attachmentIds.every(id => typeof id === 'string' && id && id.length <= 120), '请检查原卷附件')
    total += numbers.length
    check(total <= maxExamItems, '参考考卷合计最多选择 ' + maxExamItems + ' 道题')
    return { ref, subject: subject.trim(), numbers, attachmentIds: [...new Set(attachmentIds)] }
  })
  return { examSources: sources, examMode, examExpand }
}

// Paper files stay separate from manual uploads in saved settings, including on retries.
export function worksheetFiles(core, userId, config, paper) {
  const originals = paper?.sources?.flatMap(s => s.attachments) || []
  if (!originals.length) return core.fileContext(userId, config.attachments)
  const files = core.attachments(userId, config.attachments)
  const unique = new Map([...files, ...originals].map(file => [file.id, file]))
  return core.fileContext(userId, [...unique.values()])
}

export function checkEvidence(config, paper) {
  const numbers = new Set(paper?.items.map(i => i.number))
  if (paper) check(config.plan && (config.examExpand || config.plan.every(g => g.evidence.length)),
    '请先规划练习，并为限定范围内的每组选择来源题目')
  check(!config.plan?.some(g => g.evidence.some(n => !numbers.has(n))),
    '来源题号或作答已变化，请重新规划', 409)
}

const purposes = {
  remedy: '以有证据的错因为主，跨卷合并重复错误。必要时先验证疑点，再回测原考点。其他题只作对照。',
  review: '围绕所选题的知识点安排复习，兼顾已答对和需要巩固的内容。',
  challenge: '围绕选题设计提高变式，变化情境或推理要求，遵守指定难度。',
  reference: '根据学生的文字要求灵活使用选题，可借鉴考点、题型、难度或命题风格。',
}

export function examInstructions(config, list) {
  return purposes[config.examMode] +
    'wrong 表示有误，correct 表示答对，unknown 只代表待核对。不得把答对、待核对或空白题当作错题。' +
    '按 ' + list + ' 的顺序从 1 起算卷号，保留完整编号，如卷1·3、卷2·12(2)。按附件 id 对照 files。' +
    '原卷文件可能含未选题，仅参考选中部分，不扩大选题或修改作答判定，不把含答案或批注的整页图放入题面。' +
    '仅有分析摘要时不要假设见过完整原题。' +
    (config.examExpand
      ? '允许结合要求、资料及其他考点拓展，独立拓展组的 evidence 留空数组，不虚构关联。'
      : '每组均须围绕所选题目，evidence 必须非空，不另外引入无关考点。')
}
