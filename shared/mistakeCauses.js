// Keep the type of error separate from the knowledge point (gap.focus).
export const causeLabels = {
  reading: '审题遗漏',
  sign: '符号与方向',
  unit: '单位换算',
  condition: '公式适用条件',
  calculation: '计算失误',
  concept: '概念混淆',
  reasoning: '推理缺漏',
  balance: '方程式配平',
  expression: '表述不规范',
  other: '其他',
}

export const causeTask =
  '只对答案或推导有误且有具体作答证据的题，可另附 cause:{code,evidence}。code 只取最有依据的一类：' +
  Object.entries(causeLabels).filter(([key]) => key !== 'other').map(([key, name]) => key + '=' + name).join('、') +
  '。evidence 用一句话指明学生哪一步体现了这类错误，最多 200 字。仅选错选项、只有分数或错因不明时省略 cause。不得猜测心理或习惯。'

const validCode = code => typeof code === 'string' && Object.hasOwn(causeLabels, code)

export function readCause(value) {
  if (!validCode(value?.code) || value.code === 'other' || typeof value.evidence !== 'string') return
  const evidence = value.evidence.trim()
  if (evidence && evidence.length <= 200) return { code: value.code, evidence }
}

export const causeLimit = 3
export const causeNoteLimit = 300

// Null restores the unreviewed suggestion. An explicit empty selection
// dismisses it, so that it stays out of the learner's review queue.
export function readAttribution(value) {
  if (value == null) return null
  const { codes, note = '' } = value
  if (!Array.isArray(codes) || codes.length > causeLimit || !codes.every(validCode) ||
      new Set(codes).size !== codes.length || typeof note !== 'string' || note.length > causeNoteLimit ||
      (!codes.length && note.trim()))
    throw Object.assign(new Error('请检查错因类型和备注。'), { status: 400 })
  return { codes, note: note.trim() }
}
