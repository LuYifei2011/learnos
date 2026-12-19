export const maxExamItems = 300
export const examModes = {
  review: '考点复习',
  remedy: '错因补练',
  challenge: '变式提高',
  reference: '自由参考',
}

// Printed numbers (including subquestions like 12(2)) are only unique within a paper and subject.
export const examNumber = (index, number) => '卷' + (index + 1) + '·' + number

// Earlier records use a single revision for both editing and worksheet sources.
export const examSourceRevision = exam => exam.sourceRevision ?? exam.revision

// A deleted or reordered row can change position. Only reuse an AI suggestion
// for the same question and the evidence that originally supported it.
export function examCause(previous, item) {
  if (item.outcome !== 'wrong') return
  return previous.find(i => i.outcome === 'wrong' && i.subject === item.subject.trim() &&
    i.number === item.number.trim() && i.topic === item.topic.trim() && i.evidence === item.evidence.trim())?.cause
}
