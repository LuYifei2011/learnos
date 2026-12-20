const text = (value) => (typeof value === 'string' ? value.trim() : '')
const list = (value) => (Array.isArray(value) ? value : [])
const key = (subject, topic) => JSON.stringify([subject.normalize('NFKC'), topic.normalize('NFKC')])
const primary = (meta) => text(meta?.roadmap?.topic) || text(meta?.知识点)

export { key as topicKey }

// A primary skill can be supplied separately from the library's free-form tags.
export function topicsOf(item) {
  const aliases = list(item.meta?.roadmap?.aliases).filter((t) => typeof t === 'string')
  return [...new Set([primary(item.meta), ...(item.tags ?? []), ...aliases].filter(Boolean))]
}

export function skillOf({ subject, meta, tags }) {
  const map = meta?.roadmap || {}
  const topic = topicsOf({ meta, tags })[0]
  const prerequisites = list(map.prerequisites)
    .map((item) => ({
      topic: text(item?.topic) || text(item),
      stage: text(item?.stage),
      aliases: list(item?.aliases),
    }))
    .filter((p) => p.topic)
  return {
    subject: text(subject),
    topic: text(topic),
    explicit: !!primary(meta),
    aliases: list(map.aliases),
    prerequisites,
  }
}

// Resolve only declared, unambiguous aliases within a subject. Don't guess
// dependencies from co-occurring tags, similar spelling, or book order.
export function aliasResolver(materials) {
  const canonical = new Set()
  const aliases = new Map()
  for (const m of materials) {
    if (!m.topic) continue
    for (const item of [m, ...m.prerequisites]) {
      const id = key(m.subject, item.topic)
      if (item.explicit || item.aliases.length) canonical.add(id)
      for (const alias of item.aliases) {
        if (!text(alias)) continue
        const name = key(m.subject, text(alias))
        if (!aliases.has(name)) aliases.set(name, { id, topic: item.topic })
        else if (aliases.get(name)?.id !== id) aliases.set(name, null)
      }
    }
  }
  const names = new Map()
  for (const [alias, target] of aliases) {
    if (!target || canonical.has(alias)) continue
    if (!names.has(target.id)) names.set(target.id, [])
    names.get(target.id).push(JSON.parse(alias)[1])
  }
  function resolve(subject, topic) {
    const id = key(subject, topic)
    return canonical.has(id) ? topic : aliases.get(id)?.topic || topic
  }
  return { resolve, names }
}

// A guide may declare aliases once for a whole set of exercises. Share them
// only across an explicit topic in the same subject, never via a loose tag.
export function aliasesByTopic(items) {
  const { names } = aliasResolver(items.map(skillOf))
  return (item) => names.get(key(text(item.subject), primary(item.meta))) ?? []
}

export function practiceTopics(materials, primaryOnly = false) {
  // Roadmap suggestions must train the same skill the answer will be
  // attributed to. Ordinary bank searches may also use secondary tags.
  if (primaryOnly) {
    const { resolve } = aliasResolver(materials.map(skillOf))
    return item => {
      const { subject, topic } = skillOf(item)
      return topic ? [resolve(subject, topic)] : []
    }
  }
  const aliases = aliasesByTopic(materials)
  return (item) => [...topicsOf(item), ...aliases(item)]
}

export const catalogLimit = { count: 256, characters: 6000 }

export function catalogBatches({ subject, catalogTopics }) {
  const batches = []
  let size = 0
  for (const name of catalogTopics || []) {
    if (!batches.length || batches.at(-1).length >= catalogLimit.count || size + name.length > catalogLimit.characters) {
      batches.push([])
      size = subject.length
    }
    batches.at(-1).push(name)
    size += name.length
  }
  return batches
}

// A chosen topic, document or paper already defines the scope of a practice.
export function canUseTopicCatalog(config) {
  return config.source === 'generate' && !text(config.topic) && !config.topics && !config.materialIds?.length &&
    !config.attachments?.length && !config.examRef && !config.examSources?.length &&
    !config.followupOf && !config.plan && !config.planning
}

export function usesTopicCatalog(config, materials) {
  if (!canUseTopicCatalog(config)) return false
  if (typeof config.catalog === 'boolean') return config.catalog
  const subject = text(config.subject).normalize('NFKC')
  return !text(config.request) && materials.some(m =>
    text(m.subject) && (!subject || text(m.subject).normalize('NFKC') === subject) && text(topicsOf(m)[0]))
}

// CO₂, CO_2 and CO_{2} are all commonly entered as CO2.
export const searchText = (text) => text.normalize('NFKC').replace(/([a-z])_(?:\{(\d+)\}|(\d+))/gi, '$1$2$3')

export function searchMaterials(items, query) {
  const key = searchText(query.trim()).toLowerCase()
  if (!key) return items
  const aliases = aliasesByTopic(items)
  const includes = (value) => value && searchText(value).toLowerCase().includes(key)
  return items.filter(
    (item) =>
      [
        item.title,
        item.subject,
        item.type,
        ...topicsOf(item),
        ...aliases(item),
        item.question?.kind,
        item.question?.prompt,
        item.body,
      ].some(includes) || includes(JSON.stringify(item.meta ?? {}))
  )
}

export const mixLabels = { balanced: '均衡练习', weak: '薄弱优先', smart: '智能综合', integrated: '综合运用', combined: '合成一题' }
export const combinedLimit = 5
export const combinedModes = { 单选题: 'single', 多选题: 'multiple', 解答题: 'text', 实验题: 'text' }

// Resolve only within the selected subject. Keep the first spelling so a
// typed name and its directory entry can be removed as one selection.
export function topicSelection(materials, subject) {
  const { resolve } = aliasResolver(materials.map(skillOf))
  const identity = name => resolve(subject.trim(), name.trim()).normalize('NFKC')
  function unique(names) {
    const result = new Map()
    for (const name of names) {
      if (!name.trim()) continue
      const id = identity(name)
      if (!result.has(id)) result.set(id, name.trim())
    }
    return [...result.values()]
  }
  return { identity, unique }
}

// Both the form's available count and the server use the same union.
// A question covering several selected topics is still one candidate.
export function bankScope(materials, config, names = practiceTopics(materials, config.primaryOnly), selection) {
  if (!config.topics) return { matches: m => !config.topic || names(m).includes(config.topic) }
  const { identity } = selection || topicSelection(materials, config.subject)
  const selected = new Set(config.topics.map(identity))
  const matches = m => names(m).some(name => selected.has(identity(name)))
  const hits = m => new Set(names(m).map(identity).filter(t => selected.has(t)))
  return { matches, hits, identity }
}
