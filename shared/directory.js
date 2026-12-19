import { searchText } from './topics.js'
import { chapterPath, chapterRoutes, shortBookTitle } from './chapters.js'

export function routeSteps(nodes, book) {
  return chapterRoutes(nodes).filter(r => !book || r.book === book).map(({ subject, book, chapters }) => ({
    subject, book,
    steps: chapters.flatMap(({ path, title, nodes }) => {
      const key = JSON.stringify([subject, book, path])
      return nodes.map((node, i) => ({
        node, book, path, title, key, i, total: nodes.length,
        materials: node.materials.filter(m => m.book === book && JSON.stringify(chapterPath(m)) === JSON.stringify(path)),
      }))
    }),
  }))
}

export function matchesStep({ title, book, node }, search) {
  return !search || [title, book, shortBookTitle(book), node.subject, node.topic, node.stage, ...node.aliases]
    .some(label => label && searchText(label).toLowerCase().includes(search))
}

export function locate(routes, active, cursor, search) {
  const steps = routes.flatMap(r => r.steps)
  const candidates = steps.filter(s => s.node === active && matchesStep(s, search))
  const last = cursor && steps.find(s => s.key === cursor.key && s.node.id === cursor.id)
  return candidates.find(s => s.key === last?.key) || candidates.find(s => s.book === last?.book) ||
    candidates[0] || last
}

// A skill can have many textbook locations but only one learning record.
// A parent in a different lesson must never move a skill out of its printed location.
export function learningDirectory({ routes, index, matches, labels, book, search = '' }) {
  const groups = new Map()
  const roots = []
  const placed = new Map()
  function place(node, volume, path, step) {
    const levels = [node.subject || '未分类']
    if (volume || path.length) levels.push(labels.get(volume) || volume || '未指定教材', ...path)
    let parent
    for (const [i, title] of levels.entries()) {
      const key = JSON.stringify([node.subject, ...(i ? [volume, ...path.slice(0, i - 1)] : [])])
      if (!groups.has(key)) {
        const group = { key, title, levels: levels.slice(0, i + 1), trail: [...(parent?.trail || []), key],
          children: [], points: new Map(), nodes: new Set(), materials: [] }
        groups.set(key, group)
        if (parent) parent.children.push(group)
        else roots.push(group)
      }
      parent = groups.get(key)
    }
    parent.points.set(node, step)
    if (!placed.has(node)) placed.set(node, [])
    placed.get(node).push(parent)
  }
  // Keep filtered parents as context only, without counting them or offering them for range practice.
  const relevant = new Set(matches)
  for (const node of relevant) {
    const parent = index.get(node.parentId)?.node
    if (parent) relevant.add(parent)
  }
  const routed = new Set()
  for (const route of routes) {
    for (const step of route.steps) {
      routed.add(step.node)
      if (relevant.has(step.node)) place(step.node, route.book, step.path, step)
    }
  }
  const loose = []
  for (const node of relevant) {
    if (routed.has(node)) continue
    if (!node.materials.length) loose.push(node)
    else if (book && !node.books.includes(book)) place(node, '', [])
    else place(node, book || node.books[0] || '', [])
  }
  // A diagnosis without its own material can be shown with its nearest located parent.
  for (const node of loose) {
    let up = index.get(node.parentId)?.node
    while (up && !placed.has(up)) up = index.get(up.parentId)?.node
    if (up) {
      for (const group of placed.get(up)) group.points.set(node, undefined)
    } else place(node, '', [])
  }
  for (const group of [...groups.values()].reverse()) {
    for (const [node, step] of group.points) {
      if (!matches.has(node) || (step && !matchesStep(step, search))) continue
      group.nodes.add(node)
      group.materials.push(...(step?.materials ?? node.materials))
    }
    const rows = new Map()
    const included = new Set(group.nodes)
    for (const node of included) {
      const parent = index.get(node.parentId)?.node
      if (group.points.has(parent)) included.add(parent)
      rows.set(node, { node, step: group.points.get(node), context: !group.nodes.has(node),
        children: [], key: group.key + node.id })
    }
    const branches = []
    for (const row of rows.values()) {
      const parent = rows.get(index.get(row.node.parentId)?.node)
      if (parent) parent.children.push(row)
      else branches.push(row)
    }
    const chapters = group.children.filter(c => c.nodes.size)
    for (const child of chapters) {
      for (const node of child.nodes) group.nodes.add(node)
      group.materials.push(...child.materials)
    }
    group.materials.sort((a, b) => a.position - b.position)
    group.children = group.levels.length === 1 ? [...chapters, ...branches] : [...branches, ...chapters]
    if (!group.nodes.size) groups.delete(group.key)
  }
  function location(node, step) {
    if (!node) return
    return placed.get(node)?.find(g => step && g.points.get(node) === step) ||
      [...groups.values()].find(g => g.points.has(node) && g.nodes.has(node))
  }
  return { roots: roots.filter(g => g.nodes.size), groups, location }
}
