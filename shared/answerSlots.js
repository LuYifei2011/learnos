// Answer arrays, ink pages and PencilKit archives all use one stable 1-based
// slot number. Part and blank numbering remain local to the printed paper.
export const slotCount = question => question.answerSlots?.length ?? question.partCount ?? 0

export function slotLabel({ part, blank, short }) {
  return '第 ' + part + ' 问' + (blank ? '第 ' + blank + ' 空' : short ? '简答' : '')
}

export function answerLabel(question, page) {
  if (question.answerSlots) return slotLabel(question.answerSlots[page - 1])
  return '第 ' + page + (question.partCount ? ' 问' : ' 空')
}
