export const lessonSteps = {
  diagnostic: '课前诊断', guide1: '讲解与示范', guide2: '分步练习', independent: '独立练习',
  summary: '课堂小结', retest: '隔日复测', result: '复测反馈',
}

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export function lessonSeed(node, step) {
  // Restrict the default selection to this occurrence in the textbook.
  const materials = step?.materials ?? node.materials
  return {
    subject: node.subject, topic: node.topic, stageLabel: node.stageSource === 'material' ? node.stage : '',
    materialIds: materials.slice(0, 3).map(m => m.id),
  }
}

export function references(selected) {
  return selected.map(({ id, revision }) => ({ id, revision }))
}
