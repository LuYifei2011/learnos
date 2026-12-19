import { catalogLimit } from './topics.js'

export const cardKinds = { basic: '问答', formula: '公式补全', image: '图片挖空' }
export const ratings = { again: '忘了', hard: '模糊', good: '记住了' }
export const retryMinutes = 10
export const marker = '{{空}}'
export const maxCardBatch = 50
export const cardTopicLength = 200

// Older cards only carry topic. Keep it as the primary label for review
// history, while a card with several labels still has just one schedule.
export function cardTopics({ topics, topic } = {}) {
  const labels = new Map()
  for (const value of topics ?? [topic]) {
    const name = value?.trim()
    if (!name) continue
    const key = name.normalize('NFKC')
    if (!labels.has(key)) labels.set(key, name)
  }
  return [...labels.values()]
}

export function cardTopicFields(names) {
  return { topic: names[0] || '', ...(names.length > 1 && { topics: names }) }
}

export function cardTopicProblem(subject, names) {
  if (names.length > 1 && !subject.trim()) return '多选知识点时，请填写一个学科。'
  if (names.some(name => name.length > cardTopicLength)) return '每个知识点最多 ' + cardTopicLength + ' 个字符。'
  if (names.length > catalogLimit.count || names.join('').length + subject.trim().length > catalogLimit.characters)
    return '最多选 ' + catalogLimit.count + ' 个知识点，含学科最多 ' + catalogLimit.characters + ' 字。'
}

export function readCardTopics({ topic = '', topics }, subject) {
  const invalid = message => { throw Object.assign(new Error(message), { status: 400 }) }
  if (typeof topic !== 'string' || (topics !== undefined && (
    !Array.isArray(topics) || topics.length > catalogLimit.count ||
    topics.some(name => typeof name !== 'string' || !name.trim()) ||
    (topic.trim() && topic.trim() !== topics[0]?.trim())
  ))) invalid('请检查卡片的知识点和顺序。')
  const names = cardTopics({ topic, topics })
  const problem = cardTopicProblem(subject, names)
  if (problem) invalid(problem)
  return names
}

// Remove inline image data before applying a card's character limits.
export function cardText(value) {
  return value.replace(/!\[[^\]]*\]\([^)]+\)|data:image\/[\w.+-]+;base64,[\w+/=]*/gi, '〔图片未带入〕')
}

// Keep case, exponents and subscripts significant. A different answer to an
// existing prompt must never silently replace the learner's original card.
export function cardKey({ subject, front, kind, imageId, masks }) {
  const clean = text => text.trim().normalize('NFC').replace(/\s+/g, ' ')
  const key = [clean(subject), clean(front)]
  if (kind === 'image') key.push(imageId, masks.map(({ x, y, w, h }) => [x, y, w, h]))
  return JSON.stringify(key)
}
