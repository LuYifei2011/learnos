import { aliasResolver, skillOf, topicKey } from '../shared/topics.js'

// A worksheet reuses the catalog for each subject. Local checks and attempts
// with no diagnosable work never query the catalog or the learner's history.
export function gradingTopics(db, userId, spaceId) {
  const catalogs = new Map()
  return context => {
    const { subject } = context
    if (!catalogs.has(subject)) {
      const materials = db.prepare(`
        SELECT id, data -> 'tags' tags, data -> 'meta' meta
        FROM materials WHERE spaceId=? AND data ->> 'subject'=?
      `).all(spaceId, subject).map(m => ({ id: m.id, subject, tags: JSON.parse(m.tags), meta: JSON.parse(m.meta) }))
      const recent = db.prepare(`
        SELECT a.submittedAt at,
          coalesce(nullif(a.snapshot ->> '$.meta.roadmap.topic',''), a.snapshot ->> '$.tags[0]', p.config ->> 'topic') topic,
          a.result ->> '$.gap.focus' focus
        FROM practice p JOIN attempts a ON p.id=a.practiceId
        WHERE p.userId=? AND p.spaceId=? AND a.snapshot ->> 'subject'=?
          AND a.excluded=0 AND a.result IS NOT NULL AND NOT coalesce(a.result ->> 'skipped',0)
        UNION ALL
        SELECT t.entry ->> '$.exam.at', i.value ->> 'topic', i.value ->> '$.gap.focus'
        FROM conversations c JOIN turns t ON c.id=t.threadId, json_each(t.entry,'$.exam.items') i
        WHERE c.userId=? AND c.spaceId=? AND t.entry ->> '$.exam.confirmed'=1
          AND i.value ->> 'subject'=? AND i.value ->> 'outcome' IN ('correct','wrong')
        ORDER BY at DESC LIMIT 80
      `).all(userId, spaceId, subject, userId, spaceId, subject).map(r => ({ ...r, subject }))
      catalogs.set(subject, parentCatalog(materials, recent))
    }
    return catalogs.get(subject)(context)
  }
}

export const parentTask =
  'parentTopics 按学科列出可归属的已有知识点名称，仅作分类候选。先独立定位具体技能，保留可单独补练的细分名称。' +
  '如果该技能是同学科某候选的严格子类（在更窄条件下运用同一规则），请在对应对象中加 parent，逐字采用最直接上位知识点的名称。' +
  'gap.parent 分类的是 gap.focus，不能因为它影响本题就填本题知识点。仅有前置、应用、相似或并列关系时不填。' +
  '同义时用标准名且不填 parent。没有可靠候选时省略 parent，不得根据候选推断学情。'

// Rank a chapter's own skills and declared prerequisites together. Only
// canonical names go to the model, never the rest of a student's library.
export function parentCatalog(materials, recent = []) {
  const skills = materials.map(skillOf)
  const { resolve } = aliasResolver(skills)
  const rows = []
  for (const [index, m] of skills.entries()) {
    if (!m.subject || !m.topic || m.subject.length > 80) continue
    const subject = m.subject
    const labels = [m, ...m.prerequisites].map(p => resolve(subject, p.topic))
    const { book, chapter } = materials[index].meta?.roadmap || {}
    const section = chapter && JSON.stringify([subject, book, chapter])
    rows.push({ id: materials[index].id, subject, labels, section })
  }
  for (const { subject, topic, focus } of recent) {
    const labels = [topic, focus].filter(t => typeof t === 'string' && t.trim()).map(t => resolve(subject, t.trim()))
    if (labels.length) rows.push({ subject, labels, personal: true })
  }
  return ({ subject, topics = [], message = '', materialIds = [] }) => {
    const eligible = subject ? rows.filter(r => r.subject === subject) : rows
    const targets = new Set(topics.filter(Boolean).map(t => resolve(subject, t)))
    const required = new Set(materialIds)
    const matches = new Set(eligible.filter(r =>
      required.has(r.id) || targets.has(r.labels[0]) || message.includes(r.labels[0])))
    const sections = new Set([...matches].map(r => r.section).filter(Boolean))
    const ranked = new Map()
    function add(subject, topic, rank) {
      if (!topic || topic.length > 80 || subject.length > 80) return
      const key = topicKey(subject, topic)
      if (!ranked.has(key) || rank > ranked.get(key).rank)
        ranked.set(key, { subject, topic, rank })
    }
    for (const topic of targets) add(subject, topic, 8)
    for (const row of eligible) {
      const score = matches.has(row) ? 4 : sections.has(row.section) ? 2 :
        row.personal || message.includes(row.subject) ? 1 : 0
      for (const topic of row.labels) {
        add(row.subject, topic, message.includes(topic) ? score + 3 : score)
      }
    }
    const names = new Map()
    let remaining = subject ? 450 : 1100
    let count = subject ? 24 : 64
    for (const { subject, topic } of [...ranked.values()].sort((a, b) => b.rank - a.rank)) {
      const size = topic.length + (names.has(subject) ? 0 : subject.length)
      if (size > remaining) continue
      if (!names.has(subject)) names.set(subject, [])
      names.get(subject).push(topic)
      remaining -= size
      if (!--count) break
    }
    if (!names.size) return
    return {
      topics: Object.fromEntries(names),
      accept(subject, child, parent) {
        if (child && names.get(subject)?.includes(parent) &&
          topicKey(subject, resolve(subject, child)) !== topicKey(subject, parent)) return parent
      },
    }
  }
}
