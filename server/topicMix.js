import { mixLabels, catalogLimit, combinedLimit, combinedModes, topicSelection, topicKey } from '../shared/topics.js'
import { randomInt } from 'node:crypto'
import { shuffleRequested } from './variation.js'
import { roadmap } from './roadmap.js'
import { structured } from './tutor.js'
import { maxWorksheetCount } from '../shared/worksheet.js'

const invalid = message => { throw Object.assign(new Error(message), { status: 400 }) }

export function mixSettings(config, subject, topic, groups) {
  if (config.mix === 'smart' && (config.source !== 'generate' || !config.topics ||
      (config.kind?.trim() && !Object.hasOwn(combinedModes, config.kind.trim()))))
    invalid('智能综合需要 AI 出题和多个考点，题型可选自动、单选题、多选题、解答题或实验题')
  if (config.mix === 'combined') {
    if (config.source !== 'generate' || config.count !== 1 || !Array.isArray(config.topics) ||
        config.topics.length < 2 || config.topics.length > combinedLimit)
      invalid(`合成一题需要 AI 出题，请选同一学科的 2–${combinedLimit} 个知识点，题量为 1`)
    if (typeof config.kind !== 'string' || !Object.hasOwn(combinedModes, config.kind.trim()) ||
        groups?.some(g => g.kind && g.kind !== config.kind.trim()))
      invalid('合成一题请选择单选题、多选题、解答题或实验题')
  }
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
  if (mix === 'smart' && groups && !validGroups(names, groups, config.kind?.trim()))
    invalid('智能综合方案需覆盖全部所选考点，每组一道题，可单独考查')
  return { topics: names, mix }
}

export const smartTask =
  '智能综合：先看知识点的内在联系，再决定题量和顺序。能在同一真实考试情境中共同推理的考点才合并，关联弱的单独出题。' +
  '每题考点数不固定。禁止按列表相邻、均分、凑题量或把无关小题拼在一起。覆盖全部所选考点，自动题量时尽量避免重复。' +
  '题型 kind 有指定时遵守，否则逐题选单选题、多选题、解答题或实验题。选择题共用一组选项，综合解答题可设递进小问，生物、化学等实验情境可选多问多空实验题，也可混合简答。' +
  '兼顾难度、可用时间和考查价值。若指定题量下无法自然覆盖，返回 infeasible:true，不能硬凑。'

function validGroups(topics, groups, kind) {
  const covered = new Set()
  for (const g of groups) {
    const names = [g.topic, ...g.related]
    if (g.count !== 1 || !Object.hasOwn(combinedModes, g.kind) || (kind && g.kind !== kind) ||
        new Set(names).size !== names.length || !names.every(t => topics.includes(t))) return false
    for (const name of names) covered.add(name)
  }
  return covered.size === topics.length
}

// Only the topic names and learning requirements go to this short planning
// pass. Store the validated slots once for resume, prefetch and sheet retries.
export async function groupTopics(ai, userId, config) {
  const { subject, topics, kind, count, level, request, target } = config
  const max = config.worksheet ? maxWorksheetCount : 100
  const data = { subject, topics, kind, count, max, level, request, targetSeconds: target }
  const task = smartTask +
    '只规划，不写题干和答案。返回 {"groups":[{"points":[1,3],"kind":"单选题","goal":"具体的情境与考查思路"}]}。' +
    'points 填 topics 中从 1 开始的编号，第一项为主考点，单考点题只写一个编号。goal 一句话。每组一道题，组数等于 count，若为 null 则自动安排，最多 max 题。'
  const result = await structured(ai, userId, task, data, [], { task: 'practice' })
  if (result.infeasible) throw Object.assign(new Error('当前题量难以自然覆盖所选考点，请留空让 AI 安排、增加题量或缩小范围。'), { status: 422 })
  const groups = result.groups
  const fail = () => { throw Object.assign(new Error('AI 分组的题量、题型或考点覆盖不完整，请重新安排。'), { status: 502 }) }
  if (!Array.isArray(groups) || !groups.length || groups.length > max || (count && groups.length !== count)) fail()
  const slots = groups.map(g => {
    if (!Array.isArray(g?.points) || !g.points.length || g.points.length > topics.length ||
        !g.points.every(i => Number.isInteger(i) && i > 0 && i <= topics.length) ||
        typeof g.kind !== 'string' || typeof g.goal !== 'string' || !g.goal.trim() || g.goal.length > 500) fail()
    const [topic, ...related] = g.points.map(i => topics[i - 1])
    return { topic, related, kind: g.kind, goal: g.goal.trim(), count: 1 }
  })
  if (!validGroups(topics, slots, kind)) fail()
  config.topicGroups = slots
  config.topicOrder = slots.map(g => topics.indexOf(g.topic))
  config.count = slots.length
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
  if (!weights || config.mix === 'smart') return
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
