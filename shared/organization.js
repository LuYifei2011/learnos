import { aliasResolver, skillOf, topicKey } from './topics.js'

const text = value => typeof value === 'string' ? value.trim() : ''
const subjectOf = key => JSON.parse(key)[0] || '未分学科'
const name = key => key ? '「' + JSON.parse(key)[1] + '」' : '未指定'
const mapFields = ['topic', 'aliases', 'book', 'chapter', 'parent', 'prerequisites']

export function organizationPatch(material, fields, direction = 'after') {
  const next = { ...material }
  if (fields.tags) next.tags = fields.tags[direction] ?? []
  const keys = mapFields.filter(key => fields[key])
  if (keys.length) {
    const roadmap = { ...material.meta?.roadmap }
    for (const key of keys) {
      const value = fields[key][direction]
      if (value == null) delete roadmap[key]
      else roadmap[key] = value
    }
    next.meta = { ...material.meta, roadmap }
    if (!Object.keys(roadmap).length) delete next.meta.roadmap
  }
  return next
}

// Work only with library names and relationships. Private attempts and exam
// results can follow an alias but must never be included in the shared preview.
function index(materials) {
  const skills = materials.map(skillOf)
  const { resolve } = aliasResolver(skills)
  const primary = new Map(), aliases = new Map(), nodes = new Set()
  const parents = new Map(), prerequisites = new Map(), conflicts = new Map()
  function link(graph, a, b) {
    if (!graph.has(a)) graph.set(a, new Set())
    graph.get(a).add(b)
  }
  for (const [i, skill] of skills.entries()) {
    if (!skill.topic) continue
    const { id, meta } = materials[i]
    const { subject } = skill
    const key = t => topicKey(subject, resolve(subject, t))
    const main = key(skill.topic)
    primary.set(id, main)
    if (text(meta?.roadmap?.parent)) link(parents, main, key(text(meta.roadmap.parent)))
    for (const p of [skill, ...skill.prerequisites]) {
      const target = key(p.topic)
      nodes.add(target)
      if (p !== skill) link(prerequisites, main, target)
      for (const value of p.aliases) {
        const label = text(value)
        if (!label) continue
        const alias = topicKey(subject, label)
        if (alias === target) continue
        if (key(label) === target) aliases.set(alias, target)
        else conflicts.set(JSON.stringify(['alias', alias, target]),
          `${subjectOf(alias)} · ${name(alias)}已是其他知识点的标准名或同义名，无法归入${name(target)}。`)
      }
    }
  }
  for (const [child, targets] of parents) {
    if (targets.size < 2) continue
    for (const target of targets) conflicts.set(JSON.stringify(['parent', child, target]),
      `${subjectOf(child)} · ${name(child)}有多个上位知识点，请核对${name(target)}。`)
  }
  return { primary, aliases, nodes, parents, prerequisites, conflicts }
}

// Check reachability only for changed edges. An unrelated cycle already
// present in imported materials doesn't block a tag or chapter correction.
function cycleMembers(graph, start, target) {
  if (start === target) return [start]
  const seen = new Set([start])
  const incoming = new Map()
  for (const node of seen) {
    if (node === target) continue
    for (const next of graph.get(node) ?? []) {
      seen.add(next)
      if (!incoming.has(next)) incoming.set(next, [])
      incoming.get(next).push(node)
    }
  }
  if (!seen.has(target)) return
  const members = new Set([target])
  for (const node of members) for (const prev of incoming.get(node) ?? []) members.add(prev)
  return [...members].sort()
}

function difference(before, after, notes, adding, aliasChanges) {
  const errors = new Map([...after.conflicts].filter(([id]) => !before.conflicts.has(id)))
  const groups = new Map()
  for (const [alias, target] of after.aliases) {
    if (before.aliases.get(alias) === target) continue
    if (!groups.has(target)) groups.set(target, [])
    groups.get(target).push(JSON.parse(alias)[1])
  }
  for (const [target, names] of groups) {
    aliasChanges.push(JSON.stringify([adding, target, names.sort()]))
    notes.add(`${subjectOf(target)} · ${adding ? '新增' : '解除'}同义归并「${names.join('、')}」→${name(target)}。`)
    notes.add('同义名变动会让每位成员的同名练习和考卷按新关系汇总学情。原始记录保留。')
  }
  for (const kind of ['parents', 'prerequisites']) {
    const parent = kind === 'parents'
    const relation = parent ? '上位' : '前置'
    for (const [from, links] of after[kind]) for (const to of links) {
      const changed = !before[kind].get(from)?.has(to)
      const availabilityChanged = parent && adding && after.nodes.has(to) !== before.nodes.has(to)
      if (!changed && !availabilityChanged) continue
      const label = `${subjectOf(from)} · ${name(from)}`
      if (parent && adding && !after.nodes.has(to))
        notes.add(`${label}的上位点${name(to)}没有对应资料，只在地图中有该点时显示关系。`)
      if (!changed && availabilityChanged && after.nodes.has(to))
        notes.add(`${label}原有的上位点${name(to)}现在能在本空间资料中找到。`)
      if (!changed) continue
      const cycle = cycleMembers(after[kind], to, from)
      if (cycle) {
        errors.set(JSON.stringify(['cycle', kind, from, to, cycle]),
          `${label}以${name(to)}为${relation}点将形成循环。`)
      }
      notes.add(`${label}${adding ? '新增' : '移除'}${relation}点${name(to)}。`)
      const other = parent ? after.prerequisites : after.parents
      if (adding && (other.get(from)?.has(to) || other.get(to)?.has(from)))
        notes.add(`${label}与${name(to)}既有上下位关系，又有前置关系，请核对。`)
    }
  }
  return errors
}

export function organizationImpact(materials, selectedItems) {
  const selected = new Map(selectedItems.map(item => [item.id, item.fields]))
  const messages = new Set()
  const before = index(materials)
  const patched = materials.map(m => selected.has(m.id) ? organizationPatch(m, selected.get(m.id)) : m)
  const after = index(patched)
  const aliasChanges = []
  const added = difference(before, after, messages, true, aliasChanges)
  const removed = difference(after, before, messages, false, aliasChanges)
  const moved = []
  let indirect = 0
  for (const m of patched) {
    const fields = selected.get(m.id)
    const old = before.primary.get(m.id), next = after.primary.get(m.id)
    if (old !== next) {
      moved.push(JSON.stringify([m.id, old, next]))
      if (!fields) indirect++
      else {
        const fallback = m.tags?.length && !skillOf(m).explicit ? '（按首个标签）' : ''
        messages.add(`${subjectOf(old || next)} · 资料主考点${fallback}从${name(old)}改为${name(next)}。`)
        if (old && !aliasChanges.length) messages.add('已有练习保留出题时的考点名称，地图按当前同义名汇总学情。')
      }
    }
    if (!fields) continue
    if (fields.aliases && old) {
      const kept = (fields.aliases.before || []).filter(t => {
        const key = topicKey(text(m.subject), text(t))
        return !fields.aliases.after?.includes(t) && before.aliases.get(key) === old && after.aliases.get(key) === old
      })
      if (kept.length) messages.add(`${subjectOf(old)} · 仍有其他声明将「${kept.sort().join('、')}」归入${name(old)}。`)
    }
    const meta = m.meta || {}
    for (const [field, label, legacy] of [
      ['topic', '知识点', text(meta.知识点)],
      ['book', '教材', text(meta.教材?.册) || text(meta.教材)],
      ['chapter', '章节', text(meta.章节) || text(meta.教材?.章节)],
    ]) {
      if (fields[field] && !fields[field].after && legacy)
        messages.add(`清空${label}后，地图仍沿用原资料的${label}「${legacy}」。`)
    }
  }
  if (indirect) messages.add(`另有 ${indirect} 份未选资料在地图上的归属随同义名调整，资料原文不变。`)
  const notes = [...messages].sort()
  const introduced = [...added.keys()].sort(), resolved = [...removed.keys()].sort()
  const errors = introduced.map(key => added.get(key))
  // Revision checks protect the selected fields. Only effects relevant to
  // this selection are compared for changes elsewhere in the space.
  const key = JSON.stringify([moved.sort(), aliasChanges.sort(), notes, introduced, resolved])
  return { key, notes, errors, introduced, resolved }
}
