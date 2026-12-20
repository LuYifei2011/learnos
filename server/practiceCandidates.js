import { reviewQueue } from '../shared/review.js'

// Preserve the order within each group while giving smaller groups a turn.
function interleave(groups, limit) {
  const items = []
  for (let i = 0; i < limit; i++) {
    const before = items.length
    for (const group of groups) {
      if (group[i]) items.push(group[i])
      if (items.length === limit) return items
    }
    if (items.length === before) break
  }
  return items
}

function fromReview({ node, evidence, priority, reason, request }, now) {
  const { id, subject, topic } = node
  // Only the spaced-review tier is due. A prerequisite check can also
  // have a recent correct answer without being a scheduled review.
  const category = priority === 4 ? 'review' : evidence.outcome === 'wrong' ? 'mistake' : 'verify'
  if (category === 'review') {
    const days = Math.floor((now - evidence.at) / 86_400_000)
    reason = `上次答对距今 ${days} 天，到了复测时间。`
  } else if (category === 'mistake' && priority !== 0) {
    const recent = node.evidence.filter(e => !e.repeat && !e.clue && ['correct', 'wrong'].includes(e.outcome)).slice(0, 5)
    const errors = recent.filter(e => e.outcome === 'wrong').length
    reason = errors > 1 ? `最近 ${recent.length} 次有明确对错的作答中，${errors} 次出错。`
      : evidence.kind === 'exam' ? '已确认的考卷中，这个考点有错题。' : '练习中出现过错误，可以再验证一次。'
  }
  const item = { id, subject, topic, category, reason, request }
  if (category === 'mistake' && evidence.kind === 'practice' && node.retryId) item.retryId = node.retryId
  return item
}

// The caller supplies the current learner's roadmap for one space. Its nodes
// already merge aliases within a subject and separate identically named skills.
export function practiceCandidates(nodes, { subject = '', now = Date.now(), limit = 24, adjustInterval } = {}) {
  const wanted = subject.trim().normalize('NFKC')
  const scope = nodes.filter(n => !n.excluded && n.subject.trim() && n.subject.length <= 80 &&
    n.topic.trim() && n.topic.length <= 200 && (!wanted || n.subject.normalize('NFKC') === wanted))
  const items = reviewQueue(scope, now, adjustInterval).map(review => fromReview(review, now))
  for (const node of scope) {
    if (node.status !== 'unseen' || !node.materials.length || node.evidence.some(e => e.outcome === 'unstudied')) continue
    items.push({
      id: node.id, subject: node.subject, topic: node.topic, category: 'unseen',
      reason: '知识库已收录，还没有可评估的作答。',
      request: '先用基础题摸底，再尝试在不同情境中运用。',
    })
  }
  if (!items.length) {
    for (const node of scope) {
      const last = node.evidence.find(e => !e.repeat && !['unknown', 'unstudied'].includes(e.outcome))
      if (last?.outcome !== 'correct') continue
      items.push({
        id: node.id, subject: node.subject, topic: node.topic, category: 'challenge',
        reason: '近期已答对，可以试试更难的题目。',
        request: '换一个新情境，适当增加推理或应用难度。',
      })
    }
  }

  const categories = Map.groupBy(items, item => item.category)
  const balanced = Array.from(categories.values(), group => {
    const subjects = Map.groupBy(group, item => item.subject.normalize('NFKC'))
    return interleave([...subjects.values()], limit)
  })
  return interleave(balanced, limit)
}
