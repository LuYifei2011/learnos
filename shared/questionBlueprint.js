export const difficultyLevels = ['基础', '中等', '进阶']

// Use absolute positions so a resumed sheet keeps its original progression.
export function blueprint(slot, index, count, request = '', sheet = false) {
  const science = /数学|物理|生物|化学|地理|科学/.test(slot.subject)
  const visual = science && !/纯文字|不[用要含带]图|无图|不要表|不要.*图表/.test(request)
  const gradient = sheet && count >= 3
  const position = (index + 0.5) / count
  const rank = position < 0.3 ? 0 : position <= 0.75 ? 1 : 2
  const level = slot.level || (gradient ? difficultyLevels[rank] : '')
  const extended = /解答|实验|论述|探究/.test(slot.kind) || (gradient && index === count - 1 && !slot.kind)
  const read = visual && (index % 3 === 1 || extended || (!sheet && (level === '进阶' || /图像|读图|实验|数据|曲线/.test(slot.topic))))
  const goals = level === '基础' ? ['直接应用', '辨认概念'] :
    level === '进阶' ? ['临界条件或反例', '新情境迁移', '比较方案并论证'] :
      ['辨析易错条件', '转换表示', '根据结果反推条件']
  const plan = { skill: goals[index % goals.length] }
  if (read) plan.presentation = '读图或读表，结合信息推断'
  if (extended && /实验/.test(slot.kind)) plan.skill = '从实验数据或操作缺陷推导结论并评价方案'
  if (gradient && !slot.level) plan.suggestedLevel = level
  if (gradient && !slot.kind) plan.suggestedKind = extended ? '解答题' : index % 3 === 2 ? '填空题' : '单选题'
  return plan
}

export function layoutSummary(count, kind, level) {
  if (!Number.isInteger(count) || count < 3 || count > 20) return ''
  const slots = Array.from({ length: count }, (_, i) => blueprint({ kind, level }, i, count, '', true))
  const groups = []
  if (!level) groups.push(difficultyLevels.map(name =>
    name + ' ' + slots.filter(p => p.suggestedLevel === name).length + ' 题').join('、'))
  if (!kind) groups.push([...new Set(slots.map(s => s.suggestedKind))].map(name =>
    name + ' ' + slots.filter(p => p.suggestedKind === name).length + ' 题').join('、'))
  return groups.join('。')
}
