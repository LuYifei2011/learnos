import { isDeepStrictEqual } from 'node:util'
import { organizationImpact, organizationPatch } from '../shared/organization.js'

const textFields = ['topic', 'book', 'chapter', 'parent']
const listFields = ['tags', 'aliases', 'prerequisites']
const record = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const nameKey = (s) => s.trim().normalize('NFKC')

function plain(value, limit = 120) {
  if (typeof value !== 'string' || value.length > limit) return
  const unsafe =
    /[\p{Cc}\p{Cf}]|<\/?[a-z][^>]*>|https?:\/\/|(?:javascript|data):|\/api\/(?:assets|attachments)\//iu
  if (!unsafe.test(value.normalize('NFKC'))) return value.trim()
}

function replacement(field, before, value) {
  if (textFields.includes(field)) {
    if (before !== undefined && typeof before !== 'string') return
    const text = plain(value)
    if (text === undefined || (!text && value !== '') || text === (before ?? '')) return
    return text || null
  }
  if (!Array.isArray(value) || value.length > 24 || (before !== undefined && !Array.isArray(before))) return
  const names = value.map((s) => plain(s))
  if (names.some((s) => !s)) return
  const labels = [...new Set(names)]
  if (field !== 'prerequisites') {
    if (before?.some((s) => typeof s !== 'string')) return
    return labels
  }
  // The model can propose names only. Retain opaque metadata, such as a
  // prerequisite's stage and aliases, when its name stays in the new list.
  const existing = new Map()
  for (const ref of before ?? []) {
    const topic = typeof ref === 'string' ? ref : ref?.topic
    if (typeof topic !== 'string' || !topic.trim() || existing.has(nameKey(topic))) return
    existing.set(nameKey(topic), ref)
  }
  if (new Set(labels.map(nameKey)).size !== labels.length) return
  return labels.map((name) => existing.get(nameKey(name)) ?? name)
}

export function organizationDraft(changes, candidates) {
  if (!Array.isArray(changes) || !candidates?.length) return
  const allowed = new Map(candidates.map((m) => [m.id, m]))
  const items = []
  for (const candidate of changes.slice(0, 24)) {
    if (typeof candidate?.id !== 'string') continue
    const source = allowed.get(candidate.id)
    if (!source || !record(candidate.patch)) continue
    const { id, title, subject, revision, meta = {} } = source
    const fields = {}
    for (const field of [...textFields, ...listFields]) {
      if (!Object.hasOwn(candidate.patch, field)) continue
      if (field !== 'tags' && Object.hasOwn(meta, 'roadmap') && !record(meta.roadmap)) continue
      // A free-form suggestion cannot rewrite a verified directory path.
      if (field === 'chapter' && meta.roadmap?.chapterPath?.length) continue
      const before = field === 'tags' ? source.tags : meta.roadmap?.[field]
      const after = replacement(field, before, candidate.patch[field])
      if (after === undefined || isDeepStrictEqual(before ?? [], after)) continue
      if (before !== undefined && JSON.stringify(before).length > 32000) continue
      fields[field] = { before: before ?? null, after }
    }
    if (!Object.keys(fields).length) continue
    const item = { id, title, subject, revision, reason: plain(candidate.reason, 300) || '', fields }
    if (record(meta.roadmap) && !Object.keys(meta.roadmap).length) item.emptyRoadmap = true
    items.push(item)
    allowed.delete(id)
  }
  if (items.length) return { state: 'draft', items }
}

function select(organization, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > organization.items.length)
    throw fail('请勾选要整理的资料。')
  const wanted = new Set(ids)
  const selected = organization.items.filter((item) => wanted.has(item.id))
  if (selected.length !== ids.length) throw fail('所选资料不在提案中或重复。')
  return selected
}

function reverse(item) {
  const fields = {}
  for (const [name, { before, after }] of Object.entries(item.fields))
    fields[name] = { before: after, after: before }
  return { ...item, revision: item.revision + 1, fields }
}

export function initOrganization(app, db, core, { path, lookup, pending }) {
  app.put(path + '/:id/organization', core.auth, (req, res) => {
    const { id, spaceId } = req.params
    const userId = req.user.id
    const { requestId, action, ids, impactKey } = req.body ?? {}
    if (typeof requestId !== 'string' || !['apply', 'undo'].includes(action)) throw fail('请指定整理提案和操作。')

    const output = core.transaction(() => {
      core.space(userId, spaceId, true)
      lookup(userId, spaceId, id)
      if (pending.has(id)) throw fail('当前对话仍在等待回答，请稍后再试。', 409)
      const row = db.prepare('SELECT entry FROM turns WHERE threadId=? AND requestId=?').get(id, requestId)
      const pair = row && JSON.parse(row.entry)
      const organization = pair?.organization
      if (!organization) throw fail('这轮对话没有可操作的整理提案。', 404)

      const undo = action === 'undo'
      if (undo && organization.state === 'draft') throw fail('这份提案尚未应用。', 409)
      const selected = select(organization, undo && ids === undefined ? organization.appliedIds : ids)
      const appliedIds = selected.map((item) => item.id)
      if (organization.appliedIds && !isDeepStrictEqual(appliedIds, organization.appliedIds))
        throw fail('提案已更新，请重新打开对话。', 409)
      const materials = core.materials(userId, spaceId)
      const target = undo ? 'undone' : 'applied'
      if (organization.state === target) return { organization, materials }
      if (organization.state !== (undo ? 'applied' : 'draft')) throw fail('提案已撤销，请重新生成。', 409)

      const current = new Map(materials.map((m) => [m.id, m]))
      for (const item of selected) {
        const expected = item.revision + (undo ? 1 : 0)
        if (current.get(item.id)?.revision !== expected)
          throw fail(`「${item.title}」已修改或删除。请核对最新资料。`, 409)
      }
      const impact = organizationImpact(materials, undo ? selected.map(reverse) : selected)
      if (undo) {
        const conflicts = new Set(organization.resolved)
        const index = impact.introduced.findIndex((id) => !conflicts.has(id))
        if (index >= 0) throw fail('撤销会与后续修改冲突。' + impact.errors[index], 409)
      } else {
        if (impact.key !== impactKey) throw fail('知识库已变更，请刷新并重新检查影响。', 409)
        if (impact.errors.length) throw fail(impact.errors[0])
        // Undo may restore pre-existing issues, but must not introduce new ones.
        if (impact.resolved.length) organization.resolved = impact.resolved
      }
      // Only the saved server-side differences can be committed or undone.
      for (const item of selected) {
        const previous = current.get(item.id)
        const next = organizationPatch(previous, item.fields, undo ? 'before' : 'after')
        if (undo && item.emptyRoadmap) next.meta.roadmap = {}
        const saved = core.updateMaterial(userId, spaceId, next)
        if (saved.revision !== previous.revision + 1) throw fail('资料版本不符，请重新检查提案。', 409)
        current.set(item.id, saved)
      }
      organization.state = target
      organization.appliedIds = appliedIds
      db.prepare('UPDATE turns SET entry=? WHERE threadId=? AND requestId=?').run(
        JSON.stringify(pair),
        id,
        requestId
      )
      return { organization, materials: [...current.values()] }
    })
    res.json(output)
  })
}
