import { createHash } from 'node:crypto'
import { topicKey } from '../shared/topics.js'

export const topicId = (key) => createHash('sha256').update(key).digest('base64url')

// For old diagnoses without a parent, accept only an explicit context followed
// by an existing skill name. "用 X 求 Y" describes a task, not a subtopic.
function* qualifiedNames(topic) {
  if (/^(?:用|运用|利用|使用|采用|通过|借助|根据|由|从|求)/u.test(topic)) return
  for (const match of topic.matchAll(/(?:中|内|下)的?/gu)) {
    const context = topic.slice(0, match.index)
    const name = topic.slice(match.index + match[0].length)
    if (/^[\p{Script=Han}\d]{2,16}$/u.test(context) && name.length >= 3) yield name
  }
}

const priority = { name: 1, ai: 2, material: 3 }
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

// Resolve after all materials, prerequisites and personal evidence are present.
// A parent proposal never creates a node or contributes learning evidence.
export function applyParents(nodes, resolve, proposals, manual, change) {
  const byId = new Map([...nodes.values()].map((node) => [node.id, node]))
  const candidates = new Map()
  for (const { node, source, name } of proposals) {
    for (const label of source === 'name' ? qualifiedNames(node.topic) : [name]) {
      const parent = nodes.get(topicKey(node.subject, resolve(node.subject, label)))
      if (!parent || parent === node) continue
      const prior = candidates.get(node)
      if (!prior || priority[source] > priority[prior.source]) {
        candidates.set(node, { source, parent })
      } else if (source === prior.source && parent !== prior.parent) {
        prior.parent = null // conflicting at this priority; keep independent
      }
    }
  }

  if (change) {
    const { topicId, parentId } = change
    const node = byId.get(topicId)
    if (!node) throw fail('当前地图中没有这个知识点。', 404)
    if (parentId === null) manual.delete(topicId)
    else {
      if (parentId !== '' && byId.get(parentId)?.subject !== node.subject)
        throw fail('请选择当前学科中已有的上位知识点。')
      manual.set(topicId, parentId)
    }
  }
  for (const [id, parentId] of manual) {
    const node = byId.get(id)
    const parent = byId.get(parentId)
    if (node && (parentId === '' || parent?.subject === node.subject))
      candidates.set(node, { source: 'manual', parent })
  }

  // Drop every link on a cycle, independent of material/import order.
  const done = new Set()
  for (const first of candidates.keys()) {
    const path = new Set()
    let node = first
    while (node && !done.has(node)) {
      done.add(node)
      path.add(node)
      node = candidates.get(node)?.parent
    }
    if (!path.has(node)) continue
    const loop = node
    do {
      const link = candidates.get(node)
      if (node.id === change?.topicId && change.parentId) throw fail('上位知识点不能是自身或下级知识点。')
      candidates.delete(node)
      node = link.parent
    } while (node !== loop)
  }

  for (const [node, { source, parent }] of candidates) {
    if (parent || source === 'manual') node.parentSource = source
    if (parent) node.parentId = parent.id
  }
  function ancestor(ancestorId, id) {
    for (let node = byId.get(id); node?.parentId; node = byId.get(node.parentId)) {
      if (node.parentId === ancestorId) return true
    }
    return false
  }
  return (edge) => edge.source === 'material' || !(ancestor(edge.from, edge.to) || ancestor(edge.to, edge.from))
}
