import { mixLabels, catalogLimit, topicSelection, topicKey } from '../shared/topics.js'
import { randomInt } from 'node:crypto'
import { shuffleRequested } from './variation.js'
import { roadmap } from './roadmap.js'

const invalid = message => { throw Object.assign(new Error(message), { status: 400 }) }

export function mixSettings(config, subject, topic, groups) {
  if (config.topics == null) return {}
  const { topics, mix = 'balanced' } = config
  if (topic || config.adaptive === true || config.catalogTopics || !subject)
    invalid('多选请指定一个学科，并关闭自动题量和目录练习')
  if (typeof mix !== 'string' || !Object.hasOwn(mixLabels, mix) || !Array.isArray(topics) ||
      topics.length < 2 || topics.length > catalogLimit.count ||
      !topics.every(t => typeof t === 'string' && t.trim() && t.length <= 4000) ||
      topics.join('').length + subject.length > catalogLimit.characters)
    invalid('请检查组题方式和知识点，多选限 2–256 个，含学科最多 6000 字')
  const names = topics.map(t => t.trim())
  if (groups?.some(g => !names.includes(g.topic))) invalid('方案中的主考点须在已选知识点内')
  return { topics: names, mix }
}

// Cover each point once if possible, then apportion the remaining slots
// by weight. Stable ties preserve the learner's order within a tier.
export function topicOrder(weights, count) {
  const ranked = weights.map((weight, index) => ({ weight, index, used: 0 }))
    .sort((a, b) => b.weight - a.weight)
  return Array.from({ length: count }, () => {
    const next = ranked.reduce((a, b) => a.used * b.weight <= b.used * a.weight ? a : b)
    next.used++
    return next.index
  })
}

export function topicWeights(db, core, userId, spaceId, config) {
  const { subject, mix } = config
  const { identity, unique } = topicSelection(core.materials(userId, spaceId), subject)
  const topics = unique(config.topics)
  if (topics.length !== config.topics.length) invalid('已选知识点有重复或同义名称，请合并后再试')
  if (config.plan) return
  const weights = new Map()
  if (mix === 'weak') {
    const { nodes } = roadmap(db, core, userId, spaceId)
    for (const node of nodes) {
      weights.set(topicKey(node.subject, node.topic), { review: 4, verify: 2, unseen: 1, steady: 1 }[node.status])
    }
  }
  return topics.map(t => weights.get(topicKey(subject, identity(t))) || 1)
}

// Freeze at creation. Later grades, prefetch and worksheet retries must not
// silently change the allocation. Ignore any client-supplied order.
export function prepareMix(db, core, userId, spaceId, config) {
  if (!config.topics) return
  const weights = topicWeights(db, core, userId, spaceId, config)
  if (!weights) return
  const order = topicOrder(weights, config.count)
  if (config.source === 'generate' && shuffleRequested(config.request)) {
    // Shuffle the assigned slots once. Keep the original allocation, including weakness weights.
    for (let i = order.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      const temp = order[i]
      order[i] = order[j]
      order[j] = temp
    }
  }
  config.topicOrder = order
}
