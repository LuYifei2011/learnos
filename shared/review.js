const day = 24 * 60 * 60 * 1000

// Recall uses calendar days, while the map measures elapsed 24-hour periods.
export function reviewDaysAfterGap(days) {
  return days >= 7 ? 21 : days >= 1 ? 7 : 1
}

// Evidence is newest first. Expand the interval only after a new correct
// answer following a break. Doing extra questions in one sitting doesn't
// demonstrate retention.
function interval(records) {
  let days = 1
  let last = records[0].at
  for (const item of records) {
    if (item.outcome !== 'correct') break
    days = Math.max(days, reviewDaysAfterGap((last - item.at) / day))
    if (days === 21) return days
    last = item.at
  }
  return days
}

export function compareReviews(a, b) {
  if (!a || !b) return Number(!!b) - Number(!!a)
  return a.priority - b.priority || b.overdue - a.overdue || b.evidence.at - a.evidence.at
}

export const reviewEvidence = e => !e.coverageOnly && !e.repeat && !['unknown', 'unstudied'].includes(e.outcome)

export function reviewQueue(nodes, now = Date.now(), adjustInterval) {
  const studied = new Map()
  for (const node of nodes) {
    if (node.excluded || node.status === 'unseen') continue
    const records = node.evidence.filter(reviewEvidence)
    if (records.length) studied.set(node.id, { node, records, evidence: records[0] })
  }

  const queue = new Map()
  const retested = new Set()
  function suggest({ node, evidence }, priority, reason, request, overdue = 0) {
    if (queue.has(node.id) && queue.get(node.id).priority <= priority) return
    queue.set(node.id, { node, evidence, priority, reason, request, overdue })
  }

  for (const current of studied.values()) {
    const { node, evidence, records } = current
    const focus = studied.get(evidence.focusId)
    if (node.status === 'review' && focus) {
      if (focus.node.status === 'steady') {
        retested.add(focus.node.id)
        suggest(current, 0, `「${focus.node.topic}」近期稳定，回测原考点。`,
          `用新情境检验能否独立运用「${focus.node.topic}」完成「${node.topic}」。`)
      } else {
        suggest(focus, 1, `「${node.topic}」作答有误，先核实这项技能。`,
          '先用一道变式单独检验该技能，不要暗示错误或答案。')
      }
      continue
    }
    if (node.status === 'review' || evidence.clue) {
      suggest(current, 2, node.reason, '请换情境出题，核实是否还会出现同类错误。')
    } else if (evidence.outcome !== 'correct') {
      suggest(current, 3, node.reason, '用新题检验能否独立完成，必要时要求展示关键步骤。')
    } else {
      const elapsed = Math.floor((now - evidence.at) / day)
      const normal = node.status === 'steady' ? interval(records) : 1
      const due = adjustInterval ? adjustInterval(node, normal) : normal
      if (elapsed >= due) {
        suggest(current, 4, `上次答对距今 ${elapsed} 天，换一道题复测。`,
          '出一道不同情境的新题检验记忆和运用，不给提示。', elapsed - due)
      }
    }
  }

  // A transfer question also exercises its prerequisite.
  for (const id of retested) queue.delete(id)
  return [...queue.values()].sort(compareReviews)
}
