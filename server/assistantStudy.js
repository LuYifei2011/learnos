import { createHash } from 'node:crypto'
import { examSourceRevision } from '../shared/examSources.js'
import { compareReviews, reviewQueue } from '../shared/review.js'
import { isMistake } from '../shared/study.js'
import { searchText, topicKey } from '../shared/topics.js'
import { confirmedExams } from './exams.js'
import { roadmap } from './roadmap.js'

const kinds = ['mistakes', 'unfinished', 'exams', 'review']
const pageSize = 12
const normalized = s => searchText(s || '').trim().toLowerCase()
const keyFor = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 20)
const unique = strings => [...new Set(strings.filter(Boolean))]
const practiceTarget = (sessionId, position) => ({ kind: 'practice', sessionId, position })
const examTarget = ({ threadId, requestId }) => ({ kind: 'exam', threadId, requestId })

function practiceRecords(sessions, { kind, matchesSubject, matchesKeyword, excluded }) {
  const rows = []
  for (const { id, config, items, progress, updatedAt } of sessions) {
    const submitted = items.filter(i => i.result).length
    const done = progress ? progress.done : submitted >= config.count
    if (kind === 'unfinished') {
      if (done) continue
      const matching = items.filter(i => matchesSubject(i.subject || config.subject))
      if (!matching.length) continue
      const subjects = unique(matching.map(i => i.subject || config.subject))
      const topics = unique([config.topic, ...matching.flatMap(i => i.tags)])
      const title = config.topic || matching[0].title
      if (!matchesKeyword([title, ...subjects, ...topics, ...matching.map(i => i.title)])) continue
      rows.push({
        key: keyFor('session', id), title, at: updatedAt, subject: subjects.join('、'), topic: topics[0],
        submitted, count: config.count, adaptive: config.adaptive, worksheet: !!config.worksheet,
        target: practiceTarget(id),
      })
      continue
    }
    for (const [position, item] of items.entries()) {
      const grade = item.result
      if (!isMistake(item)) continue
      const subject = item.subject || config.subject
      const topic = item.tags[0] || config.topic
      if (!matchesSubject(subject) || !matchesKeyword([item.title, subject, ...item.tags, topic, item.prompt, grade.feedback])) continue
      const unstudied = excluded(subject, topic)
      rows.push({
        key: keyFor('attempt', id, position), title: item.title, at: item.submittedAt, subject, topic,
        number: String(position + 1), detail: grade.feedback, unstudied, target: practiceTarget(id, position),
        ...(config.worksheet && done && !unstudied && { practiceSource: { followupOf: id } }),
      })
    }
  }
  return rows
}

function examRecords(exams, { kind, matchesSubject, matchesKeyword, excluded }) {
  const rows = []
  for (const exam of exams) {
    const scoped = exam.items.filter(i => matchesSubject(i.subject))
    if (!scoped.length) continue
    const { title, at, threadId, requestId } = exam
    const target = examTarget(exam)
    const practiceSource = { examRef: { threadId, requestId, revision: examSourceRevision(exam) } }
    const wrong = scoped.filter(i => i.outcome === 'wrong')
    if (kind === 'exams') {
      const subjects = unique(scoped.map(i => i.subject))
      if (!matchesKeyword([title, ...subjects, ...scoped.map(i => i.topic)])) continue
      rows.push({
        key: keyFor('exam', threadId, requestId), title, at, subject: subjects.join('、'), subjects,
        count: scoped.length, wrong: wrong.length, target,
        ...(wrong.some(i => !excluded(i.subject, i.topic)) && { practiceSource }),
      })
      continue
    }
    for (const { number, subject, topic, evidence } of wrong) {
      if (!matchesKeyword([title, number, subject, topic, evidence])) continue
      const unstudied = excluded(subject, topic)
      rows.push({
        key: keyFor('exam-item', threadId, requestId, number, subject), title, at, subject, topic, number,
        detail: evidence, target, unstudied, ...(!unstudied && { practiceSource }),
      })
    }
  }
  return rows
}

function reviews(nodes, { matchesSubject, matchesKeyword }) {
  return reviewQueue(nodes).flatMap(suggestion => {
    const { node, reason, request, evidence } = suggestion
    const { id, topic, subject } = node
    if (!matchesSubject(subject) || !matchesKeyword([topic, subject, ...node.aliases, ...node.chapters, ...node.books, evidence.title])) return []
    return [{
      key: id, title: topic, topic, subject, status: node.status, at: evidence.at, detail: reason,
      request, evidence: evidence.detail?.slice(0, 300), suggestion,
      target: evidence.kind === 'exam' ? examTarget(evidence) : practiceTarget(evidence.sessionId, evidence.position),
    }]
  })
}

// Only the server supplies spaces. A model query selects fields within the user's chosen record scope.
export function studyLookup(db, core, userId, spaces, query) {
  const { kind, subject = '', keyword = '', offset = 0 } = query || {}
  if (!kinds.includes(kind) || ![subject, keyword].every(s => typeof s === 'string' && s.length <= 120) ||
      !Number.isSafeInteger(offset) || offset < 0) {
    throw Object.assign(new Error('学习记录查询条件无效，请重新指定记录类型、学科或关键词。'), { status: 400 })
  }
  const needle = normalized(keyword)
  const wanted = normalized(subject)
  const matchesSubject = value => !wanted || normalized(value) === wanted
  const matchesKeyword = values => !needle || values.some(value => normalized(value).includes(needle))
  const rows = []
  for (const { id } of spaces) {
    const space = core.space(userId, id)
    const nodes = kind === 'unfinished' ? [] : roadmap(db, core, userId, id).nodes
    const excluded = new Set(nodes.filter(n => n.excluded).flatMap(n => [n.topic, ...n.aliases]
      .map(topic => topicKey(n.subject, topic))))
    const filters = { kind, matchesSubject, matchesKeyword,
      excluded: (subject, topic) => excluded.has(topicKey(subject || '', topic || '')) }
    const add = matches => {
      for (const match of matches) rows.push({ ...match, key: keyFor(id, match.key), spaceId: id, space: space.name })
    }
    if (kind === 'review') add(reviews(nodes, filters))
    if (kind === 'unfinished' || kind === 'mistakes') add(practiceRecords(core.practiceSessions(userId, id), filters))
    if (kind === 'exams' || kind === 'mistakes') add(examRecords(confirmedExams(db, userId, id), filters))
  }
  rows.sort((a, b) => compareReviews(a.suggestion, b.suggestion) || b.at - a.at || a.key.localeCompare(b.key))
  const items = rows.slice(offset, offset + pageSize).map(({ suggestion, ...item }) => ({
    ...item, title: item.title.slice(0, 200), topic: item.topic?.slice(0, 120), subject: item.subject?.slice(0, 120),
    detail: item.detail?.slice(0, 400),
  }))
  return { kind, subject, keyword, offset, total: rows.length, items }
}

// Planning and practice creation also recheck ownership, confirmation, revision and excluded skills.
export function studyPracticeSource(lookup, key, spaceId) {
  if (typeof key !== 'string') return
  return lookup?.items.find(item => item.key === key && item.spaceId === spaceId)?.practiceSource
}

export const studyTask =
  '当前为普通问答。如果学生要求查自己实际做错的题、未完成练习、已确认的考卷或待复习项，先返回 studyQuery:{kind,subject?,keyword?,offset?}。' +
  'kind 分别为 mistakes、unfinished、exams、review。subject 是单一学科全名，keyword 是一个短的原文词，没有条件时省略。' +
  '每页 12 项，首轮 offset 为 0；要求继续列举时参照 history 的 studyPage。不要用学习摘要代替具体记录的查询。' +
  '只根据本轮学生请求发起查询。通用知识问题无需查询。scope 为 none 时如需记录仍返回 studyQuery，平台会请学生选择范围。' +
  '更新个人进度可直接返回 progressChange，由平台按目录匹配。'

// The model sees a bounded page of evidence. Navigation and practice references stay on the server.
export function studyContext(study, spaceId) {
  return { ...study, items: study.items.map(({ spaceId: id, target, practiceSource, ...evidence }) => ({
    ...evidence, canPracticeFromPaper: id === spaceId && !!practiceSource,
  })) }
}
