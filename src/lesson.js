import { routeSteps } from '../shared/directory.js'
import { covered, unstudied } from '../shared/study.js'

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

// The same skill may occur in several books. Follow the first matching
// source selected for this lesson, never a chapter with a similar title.
function occurrence(course, main, materials) {
  if (!main || !materials.length) return {}
  const routes = routeSteps(course)
  for (const { id } of materials) {
    for (const { steps } of routes) {
      const index = steps.findIndex(s => s.node === main && s.materials.some(m => m.id === id))
      if (index < 0) continue
      const following = steps.slice(index + 1).find(s => s.node !== main)
      return {
        next: following && lessonSeed(following.node, following),
        chapter: steps.filter(s => s.path[0] === steps[index].path[0]),
      }
    }
  }
  return {}
}

export function lessonLinks({ subject, topic, materials, prerequisites }, { nodes, edges }, lessons) {
  const course = nodes.filter(node => node.subject === subject)
  const names = new Map()
  for (const node of course) {
    for (const name of [node.topic, ...node.aliases]) names.set(name.normalize('NFKC'), node)
  }
  const resolve = name => names.get(name.normalize('NFKC'))
  const main = resolve(topic)
  const { next, chapter = [] } = occurrence(course, main, materials)
  const items = [{ subject, topic, detail: '本课', required: true }]
  const seen = new Set([main])
  function add(node, detail) {
    if (seen.has(node) || unstudied(node)) return
    seen.add(node)
    items.push({ subject, topic: node.topic, detail })
  }

  // Sources from other subjects and prerequisite clues inferred from a
  // learner's mistakes must not silently expand the lesson's scope.
  const ids = new Set(materials.map(m => m.id))
  const sources = ids.size ? course.filter(n => n.materials.some(m => ids.has(m.id))) : [main]
  const targets = new Set(sources.map(node => node?.id))
  const declared = new Set(prerequisites.map(resolve))
  const required = new Set(edges.filter(e => e.source === 'material' && targets.has(e.to)).map(e => e.from))
  for (const node of course) {
    if (required.has(node.id) && (!ids.size || declared.has(node))) add(node, '前置知识点')
  }

  const completed = new Set(lessons.filter(l => l.subject === subject && l.completedAt != null).map(l => resolve(l.topic)))
  for (const { node } of chapter) {
    if (completed.has(node)) add(node, '同章 · 已完成新课')
    else if (covered(node)) add(node, '同章 · 已作答')
  }
  return { next, items }
}

export function references(selected) {
  return selected.map(({ id, revision }) => ({ id, revision }))
}
