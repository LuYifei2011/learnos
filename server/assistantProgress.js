import { isDeepStrictEqual } from 'node:util'
import { chapterOrdinals, chapterRoutes } from '../shared/chapters.js'
import { roadmap, setStudyStatus } from './roadmap.js'

export const progressTask =
  '学生明确要求标为未学或恢复复习时，返回简短 reply 和 progressChange:{subject?,book?,chapter?,endChapter?,range?,topic?,excluded:布尔值}。' +
  '名称取自本轮原话。chapter 是完整起点，保留上级编号，例如“专题3 第二单元”。book 只填用户指明的教材册名。' +
  '按教材目录选章：only 表示指定章节，from 表示从起点起（含），after 严格在其后，through 到该章为止（含），before 严格在其前，between 为 chapter 至 endChapter（两端都含）。' +
  '“及之后”“及后续”用 from。一个知识点用 topic。服务端查实际目录、展开范围并展示核对清单，学生确认后才更新自己的地图。'

const fail = (message, status) => Object.assign(new Error(message), { status })
const norm = value => value.normalize('NFKC').replace(/\s+/gu, '')
const same = (a, b) => norm(a) === norm(b)
const dividers = /[·/／>›、，,的\s-]/gu

// Accept equivalent ordinal spellings from the model without accepting a
// different location. “专题三 · 第二单元” and “专题3 第二单元” name the same path.
function chapterKey(value) {
  const text = norm(value)
  let result = '', at = 0
  for (const m of chapterOrdinals(text)) {
    result += text.slice(at, m.index) + '[' + m.kind + m.number + ']'
    at = m.index + m.raw.length
  }
  return (result + text.slice(at)).replace(/\][·/／›>的]*\[/gu, '][')
}

function chapterMatches(title, query) {
  const clean = norm(query)
  if (same(title, query) || title.split(/[·/／>›]/u).some(part => same(part, query))) return true
  const wanted = chapterOrdinals(clean)
  let rest = clean
  for (const { raw } of wanted) rest = rest.replace(raw, '')
  if (!wanted.length || rest.replace(dividers, '')) return false
  const found = chapterOrdinals(title)
  return found.some((_, start) => wanted.every(({ kind, number }, i) =>
    found[start + i]?.kind === kind && found[start + i].number === number))
}

function anchor(chapters, query) {
  const hits = chapters.flatMap(({ title }, i) => chapterMatches(title, query) ? [i] : [])
  if (hits.length <= 1) return hits
  // A named parent can contain several units. Repeated child labels alone
  // (“第二单元”) do not identify one parent or one continuous block.
  // Structured paths can share a unit across lessons, or a lesson across subheadings.
  const path = chapters[hits[0]].path
  if (path.length > 1) {
    const prefix = path.findIndex((_, i) => chapterMatches(path.slice(0, i + 1).join(' · '), query))
    return prefix >= 0 && hits.every((index, i) => index === hits[0] + i &&
      path.slice(0, prefix + 1).every((part, j) => chapters[index].path[j] === part)) ? hits : null
  }
  const parent = chapters[hits[0]].title.split(/[·/／>›]/u)[0]
  if (chapterMatches(parent, query) && hits.every((index, i) => index === hits[0] + i &&
      chapters[index].title.split(/[·/／>›]/u)[0] === parent)) return hits
  return null
}

function match(nodes, selector) {
  const { subject, book, chapter, topic, range = 'only', endChapter } = selector
  const bookMatches = title => !book || same(title, book) ||
    (title && subject && (same(title, subject + book) || same(subject + title, book)))
  const inScope = nodes.filter(n => !subject || same(n.subject, subject))
  const missing = { message: '当前空间的目录里找不到对应条目。请核对学科、教材和章节名称。' }
  if (topic) {
    const hits = inScope.filter(n => (!book || n.books.some(bookMatches)) &&
      [n.topic, ...n.aliases].some(t => same(t, topic)))
    return hits.length === 1 ? { nodes: hits } : hits.length
      ? { message: '同名知识点出现在多个学科，请补充学科。' } : missing
  }
  const choices = [], ambiguous = []
  for (const route of chapterRoutes(inScope).filter(b => bookMatches(b.book))) {
    const { chapters } = route
    const start = anchor(chapters, chapter)
    if (start?.length === 0) continue
    const end = endChapter ? anchor(chapters, endChapter) : start
    if (end?.length === 0) continue
    if (!start || !end) {
      ambiguous.push(...chapters.filter(c => chapterMatches(c.title, !start ? chapter : endChapter))
        .map(c => [route.book, c.title].filter(Boolean).join(' · ')))
      continue
    }
    const low = start[0], high = start.at(-1)
    const bounds = { only: [low, high+1], from: [low, chapters.length], after: [high+1, chapters.length],
      before: [0, low], through: [0, high+1], between: [low, end.at(-1)+1] }
    const chaptersInRange = chapters.slice(...bounds[range])
    choices.push({ route, chaptersInRange })
  }
  if (ambiguous.length || choices.length > 1) {
    const names = [...new Set([...ambiguous, ...choices.map(({ route }) => route.subject + ' · ' + (route.book || '未指定教材'))])]
    return { message: '目录中有多个匹配位置，请指明教材或上级章节。\n\n' + names.slice(0, 8).map(n => '- ' + n).join('\n') }
  }
  if (!choices.length) return missing
  const [{ route, chaptersInRange }] = choices
  if (!chaptersInRange.length) return { message: '按这本教材的顺序，这个范围内没有章节。' }
  const coverage = { subject: route.subject, book: route.book, chapters: chaptersInRange.map(c => c.title) }
  return { nodes: [...new Set(chaptersInRange.flatMap(c => c.nodes))], coverage }
}

function affected(selection, excluded, withCoverage) {
  const coverage = withCoverage && selection.coverage
  const titles = new Set(coverage?.chapters)
  return (selection.nodes || []).filter(n => n.excluded !== excluded)
    .map(({ id, topic, subject, materials }) => ({ id, topic, subject,
      ...(coverage && materials.some(m => m.chapter && (m.book !== coverage.book || !titles.has(m.chapter))) && { shared: true }),
    })).sort((a, b) => a.id.localeCompare(b.id))
}

export function progressDraft(db, core, userId, spaceId, message, value) {
  const unclear = { message: '请写明要更新的知识点或章节范围，以及要标为未学还是恢复复习。' }
  const { excluded } = value
  if (typeof excluded !== 'boolean') return unclear
  const selector = {}
  for (const k of ['subject', 'book', 'chapter', 'endChapter', 'topic']) {
    if (value[k] == null || value[k] === '') continue
    const key = k === 'chapter' || k === 'endChapter' ? chapterKey : norm
    if (typeof value[k] !== 'string' || !value[k].trim() || value[k].length > 400 ||
      !key(message).includes(key(value[k]))) return unclear
    selector[k] = value[k].trim()
  }
  if (!!selector.chapter === !!selector.topic) return unclear
  const range = value.range ?? (selector.endChapter ? 'between' : 'only')
  if (!['only','from','after','before','through','between'].includes(range) ||
      (range === 'between') !== !!selector.endChapter || (selector.topic && range !== 'only')) return unclear
  selector.range = range
  const selection = match(roadmap(db, core, userId, spaceId).nodes, selector)
  if (!selection.nodes) return selection
  const items = affected(selection, excluded, true)
  if (!items.length) return { message: '匹配的知识点已经是所选状态，无需更新。' }
  return { message: '请核对本次范围和知识点，再确认更新个人学习地图。',
    proposal: { state: 'pending', selector, excluded, items, coverage: selection.coverage } }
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
        const selection = match(nodes, proposal.selector)
        if ((proposal.coverage && !isDeepStrictEqual(selection.coverage, proposal.coverage)) ||
            !isDeepStrictEqual(affected(selection, proposal.excluded, !!proposal.coverage), proposal.items))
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
