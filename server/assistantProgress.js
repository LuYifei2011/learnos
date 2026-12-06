import { isDeepStrictEqual } from 'node:util'
import { chapterRoutes } from '../shared/chapters.js'
import { roadmap, setStudyStatus } from './roadmap.js'

export const progressTask =
  '普通问答也可以帮学生更新自己的学习进度。仅在本轮明确要求把一个具体章节或知识点标为未学或恢复纳入复习时，' +
  '提供 progressChange:{subject?,book?,chapter?或topic?,excluded:布尔值} 和简短 reply。名称逐字摘自本轮问题，只填一个章节或知识点。' +
  '不明确、多个章节或相对范围（例如某章以后）先询问，不可擅自缩小范围。LearnOS 在本地匹配并展示提案，确认前不修改。' +
  '个人进度与共享资料无关，阅读成员也能设置，不返回 changes。'

const fail = (message, status) => Object.assign(new Error(message), { status })
const norm = value => value.normalize('NFKC').trim()
const same = (a, b) => norm(a) === norm(b)

// Match a chapter inside a specific book. Separately matching node.books and
// node.chapters would mix chapters when a skill appears in several textbooks.
function match(nodes, selector) {
  const { subject, book, chapter, topic } = selector
  // Catalogs may store “数学上册” while a request names subject “数学” and book “上册”.
  const bookMatches = title => !book || same(title, book) ||
    (subject && (same(title, subject + book) || same(subject + title, book)))
  const inScope = nodes.filter(n => !subject || same(n.subject, subject))
  if (topic) {
    const hits = inScope.filter(n => (!book || n.books.some(bookMatches)) &&
      [n.topic, ...n.aliases].some(t => same(t, topic)))
    return hits.length === 1 ? hits : []
  }
  const hits = chapterRoutes(inScope).filter(b => bookMatches(b.book))
    .flatMap(b => b.chapters.filter(c => same(c.title, chapter) ||
      // A standalone numbered chapter may omit the following title.
      (/^第[零〇一二三四五六七八九十百千两\d]+[章节课讲篇]$/u.test(chapter) &&
        norm(c.title).startsWith(norm(chapter)))))
  return hits.length === 1 ? hits[0].nodes : []
}

function affected(selection, excluded) {
  return selection.filter(n => n.excluded !== excluded)
    .map(({ id, topic, subject }) => ({ id, topic, subject })).sort((a, b) => a.id.localeCompare(b.id))
}

export function progressDraft(db, core, userId, spaceId, message, value) {
  const unclear = { message: '请写明一个知识点或章节的名称，以及要标为未学还是恢复复习。同名章节请补上学科和教材名称。' }
  const { excluded } = value
  if (typeof excluded !== 'boolean') return unclear
  const selector = {}
  for (const k of ['subject', 'book', 'chapter', 'topic']) {
    if (value[k] == null || value[k] === '') continue
    if (typeof value[k] !== 'string' || !value[k].trim() || value[k].length > 400 ||
      !norm(message).includes(norm(value[k]))) return unclear
    selector[k] = value[k].trim()
  }
  if (!!selector.chapter === !!selector.topic) return unclear
  const nodes = roadmap(db, core, userId, spaceId).nodes
  const selection = match(nodes, selector)
  if (!selection.length) return unclear
  const items = affected(selection, excluded)
  if (items.length > 200) return { message: '这次匹配超过 200 个知识点，请指定更小的范围。' }
  if (!items.length) return { message: '匹配的知识点已经是所选状态，无需更新。' }
  return { message: '请核对以下知识点。确认后只会更新你在当前空间的学习地图。',
    proposal: { state: 'pending', selector, excluded, items } }
}

export function initProgress(app, db, core, { path, lookup, pending }) {
  app.put(path + '/:id/progress', core.auth, (req, res) => {
    const userId = req.user.id, { spaceId, id } = req.params
    core.space(userId, spaceId)
    lookup(userId, spaceId, id)
    if (pending.has(id)) throw fail('请等待当前对话完成。', 409)
    const requestId = req.body?.requestId
    if (typeof requestId !== 'string') throw fail('请指定学习进度提案。', 400)
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT entry FROM turns WHERE threadId=? AND requestId=?').get(id, requestId)
      const pair = row && JSON.parse(row.entry)
      const proposal = pair?.progress
      if (!proposal) throw fail('找不到这条学习进度提案。', 404)
      if (proposal.state === 'pending') {
        const nodes = roadmap(db, core, userId, spaceId).nodes
        if (!isDeepStrictEqual(affected(match(nodes, proposal.selector), proposal.excluded), proposal.items))
          throw fail('学习地图或进度已变化，请重新提问并核对。', 409)
        const byId = new Map(nodes.map(n => [n.id, n]))
        for (const { id } of proposal.items) setStudyStatus(db, userId, spaceId, byId.get(id), proposal.excluded)
        proposal.state = 'applied'
        db.prepare('UPDATE turns SET entry=? WHERE threadId=? AND requestId=?').run(JSON.stringify(pair), id, requestId)
      }
      db.exec('COMMIT')
      res.json(proposal)
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  })
}
