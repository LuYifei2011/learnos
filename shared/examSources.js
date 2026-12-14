export const maxExamItems = 300
export const examModes = {
  review: '考点复习',
  remedy: '错因补练',
  challenge: '变式提高',
  reference: '自由参考',
}

// Printed numbers (including subquestions like 12(2)) are only unique within a paper and subject.
export const examNumber = (index, number) => '卷' + (index + 1) + '·' + number
