import { topicEvidence } from './combined.js'
import { isDeepStrictEqual } from 'node:util'
import { chapterPath } from '../shared/chapters.js'
import { independentSuccess, mainGoal } from '../shared/adaptive.js'
import { aliasResolver, catalogLimit, skillOf, topicKey as key, topicsOf, usesTopicCatalog } from '../shared/topics.js'
import { confirmedExams } from './exams.js'
import { questionKey } from './tutor.js'
import { applyParents, topicId as hash } from './hierarchy.js'
import { studyRecords } from './studyPace.js'
import { initCoach } from './studyCoach.js'
import { calendar, initStudyPlan } from './studyPlan.js'

const text = (value) => typeof value === 'string' ? value.trim() : ''

function materialData(row, position) {
  const meta = JSON.parse(row.meta) || {}
  const map = meta.roadmap || {}
  const path = chapterPath(map)
  return {
    ...skillOf({ subject: row.subject, meta, tags: JSON.parse(row.tags) }),
    hasQuestion: row.hasQuestion,
    parent: text(map.parent),
    stage: text(map.stage) || text(meta.学段) || text(meta.教材?.学段),
    material: {
      id: row.id,
      title: row.title,
      type: row.type,
      book: text(map.book) || text(meta.教材?.册) || text(meta.教材),
      chapter: path.join(' · ') || text(meta.章节) || text(meta.教材?.章节),
      ...(path.length && map.chapterPath && { chapterPath: path }),
      chapterOrder: Number.isFinite(map.chapterOrder) ? map.chapterOrder : undefined,
      position,
      goal: text(map.goal) || text(meta.课标要求) || text(meta.课标),
    },
  }
}

// A prerequisite error is a hypothesis until it recurs or is directly tested.
// Old papers are placed at exam time. Wrong answers on the same paper take
// precedence over correct ones, regardless of the order of its rows.
function assess(node, onChange) {
  const evidence = node.evidence
  evidence.sort((a, b) => a.at - b.at || Number(a.outcome === 'wrong') - Number(b.outcome === 'wrong'))
  let status = 'unseen'
  let reason = evidence.some((e) => e.outcome === 'unstudied')
    ? '考卷中标注未学，没有其他可评估的记录。'
    : '没有可判断的作答记录。'
  const passes = new Set()
  const suspected = new Set()
  const attempted = new Set()
  const mistakes = new Map()
  function apply(item) {
    const { outcome, sourceKey, clue, itemId } = item
    delete item.sourceKey
    delete item.itemId
    if (outcome === 'unstudied' || outcome === 'unknown') return
    // A joint answer establishes participation, but cannot settle an earlier
    // mistake or break an existing streak on a secondary skill.
    if (item.combined) {
      if (status === 'unseen') {
        status = 'verify'
        reason = '综合题中用过这个考点，可再逐点验证。'
      } else item.coverageOnly = true
      return
    }
    const repeated = attempted.has(sourceKey)
    attempted.add(sourceKey)
    if (outcome === 'correct') {
      if (repeated) {
        // Repeating a question can clear that particular mistake without
        // demonstrating transfer or clearing other errors on the topic.
        mistakes.delete(sourceKey)
        item.repeat = true
        return
      }
      mistakes.clear()
      passes.add(sourceKey)
      suspected.clear()
      status = passes.size >= mainGoal ? 'steady' : 'verify'
      reason = status === 'steady'
        ? `近期连续通过 ${passes.size} 道不同题目，可间隔复测。`
        : `近期通过 ${passes.size} 道不同题目，再做变式验证。`
      return
    }

    passes.clear()
    if (outcome === 'wrong') {
      if (itemId) {
        mistakes.delete(sourceKey)
        mistakes.set(sourceKey, itemId)
      }
      status = 'review'
      reason = '作答或推导有误，还需用新题验证。'
    } else if (clue) {
      suspected.add(sourceKey)
      if (suspected.size >= 2) {
        status = 'review'
        reason = '不同题目多次出现相同疑点，建议单独练习核实。'
      } else if (status !== 'review') {
        status = 'verify'
        reason = '作答提示这个知识点可能有误，需要单独验证。'
      }
    } else if (status !== 'review') {
      status = 'verify'
      reason = '这次作答不足以证明独立掌握。'
    }
  }
  for (const item of evidence) {
    const before = status
    apply(item)
    if (!node.excluded && before !== status) onChange?.(node, item, before, status)
  }
  node.status = node.excluded ? 'unseen' : status
  if (node.status === 'review' && mistakes.size) node.retryId = [...mistakes.values()].at(-1)
  node.reason = node.excluded ? '已标为未学，暂不计入补强建议。' : reason
  evidence.reverse()
}

function practiceOutcome(row, result, state) {
  if (result.skipped) return 'unknown'
  if (result.correct === false || result.reasoningValid === false) return 'wrong'
  if (!row.assisted && independentSuccess(result, state, { target: row.target })) return 'correct'
  return 'verify'
}

function exclusions(db, userId, spaceId) {
  const excluded = db.prepare('SELECT topicId FROM roadmap_exclusions WHERE userId=? AND spaceId=?')
    .all(userId, spaceId)
  const ignored = new Set(excluded.map(row => row.topicId))
  return (subject, id, aliases) => ignored.has(hash(id)) ||
    aliases.some(alias => ignored.has(hash(key(subject, alias))))
}

function materialSkills(db, spaceId) {
  return db.prepare(`
    SELECT id, data ->> 'title' title, data ->> 'subject' subject, data ->> 'type' type,
      data -> 'meta' meta, data -> 'tags' tags, json_type(data, '$.question') IS 'object' hasQuestion
    FROM materials WHERE spaceId=? ORDER BY coalesce(json_extract(data, '$.meta.order'), rowid), rowid
  `).all(spaceId).map(materialData)
}

// Only names from actual materials qualify, never prerequisites or past diagnoses alone.
function availableTopics(db, userId, spaceId, skills) {
  const { resolve, names } = aliasResolver(skills)
  const excluded = exclusions(db, userId, spaceId)
  const topics = new Map()
  for (const skill of skills) {
    if (!skill.subject || !skill.topic) continue
    const { subject } = skill
    const topic = resolve(subject, skill.topic)
    const id = key(subject, topic)
    if (!topics.has(id) && !excluded(subject, id, names.get(id) || [])) topics.set(id, { subject, topic })
  }
  return { topics, identify: (subject, topic) => key(subject, resolve(subject, topic)) }
}

export function generationCatalog(db, userId, spaceId, config, materials) {
  if (!usesTopicCatalog(config, materials)) return
  const subject = config.subject.normalize('NFKC')
  const skills = materials.filter(m => m.subject && (!subject || m.subject.normalize('NFKC') === subject)).map(skillOf)
  const initial = availableTopics(db, userId, spaceId, skills)
  const selection = config.catalogTopics && new Set(config.catalogTopics.map(t => key(config.subject, t)))
  const allowed = new Map()
  const groups = new Map()
  let remaining = catalogLimit.characters
  for (const [id, { subject, topic }] of initial.topics) {
    if (selection && !selection.has(id)) continue
    const size = topic.length + (groups.has(subject) ? 0 : subject.length)
    if (size > remaining) continue
    remaining -= size
    allowed.set(id, { subject, topic })
    if (!groups.has(subject)) groups.set(subject, [])
    groups.get(subject).push(topic)
    if (allowed.size >= catalogLimit.count) break
  }
  if (!allowed.size)
    throw Object.assign(new Error('当前范围没有可练习的知识库考点。请检查学科和未学标记，或改用自由出题。'), { status: 400 })

  // During streaming or a long model call, another tab may change the catalog.
  // Re-read metadata only on a change and keep questions unaffected by it.
  const versions = db.prepare(`
    SELECT id, revision FROM materials WHERE spaceId=?
    UNION ALL SELECT topicId, 0 FROM roadmap_exclusions WHERE userId=? AND spaceId=? ORDER BY 1
  `)
  let version = versions.all(spaceId, userId, spaceId)
  let current = initial
  return {
    choices: Object.fromEntries(groups),
    lookup: (subject, topic) => allowed.get(initial.identify(subject, topic)),
    accept(subject, topic) {
      const id = initial.identify(subject, topic)
      if (!allowed.has(id)) return
      const latest = versions.all(spaceId, userId, spaceId)
      if (!isDeepStrictEqual(version, latest)) {
        current = availableTopics(db, userId, spaceId, materialSkills(db, spaceId))
        version = latest
      }
      if (!current.topics.has(id) || current.identify(subject, topic) !== id)
        throw Object.assign(new Error('本题考点已不在可练习范围内，请重新出题。'), { status: 409 })
      return allowed.get(id)
    },
  }
}

// Study reports observe this same replay, including alias resolution, old
// papers and prerequisite clues, without adding private fields to map responses.
export function roadmap(db, core, userId, spaceId, parentChange, history) {
  core.space(userId, spaceId)
  const materials = materialSkills(db, spaceId)
  const { resolve, names } = aliasResolver(materials)
  const excluded = exclusions(db, userId, spaceId)
  const nodes = new Map()
  const edges = new Map()
  const parents = []
  const rank = { '': 0, practice: 1, exam: 2, material: 3 }
  function point(subject, label, stage = '', source = '') {
    const topic = resolve(subject, label)
    const id = key(subject, topic)
    let node = nodes.get(id)
    if (!node) {
      const aliases = names.get(id) || []
      node = {
        id: hash(id), subject, topic, aliases, stage: '', stageSource: '', books: [], chapters: [],
        materials: [], evidence: [], bankCount: 0,
        excluded: excluded(subject, id, aliases),
      }
      nodes.set(id, node)
    }
    if (stage && rank[source] > rank[node.stageSource]) {
      node.stage = stage
      node.stageSource = source
    }
    return node
  }
  function connect(prerequisite, dependent, source) {
    if (prerequisite === dependent) return
    const id = prerequisite.id + dependent.id
    if (!edges.has(id)) edges.set(id, { from: prerequisite.id, to: dependent.id, source })
  }
  function gapPoint(subject, gap, kind) {
    const node = point(subject, gap.focus, gap.stage, kind)
    const name = text(gap.parent)
    parents.push({ node, source: name ? 'ai' : 'name', name })
    return node
  }
  function addClue(main, gap, evidence) {
    if (main.excluded) return
    const focus = gapPoint(main.subject, gap, evidence.kind)
    if (focus === main) return
    connect(focus, main, evidence.kind)
    focus.evidence.push({
      ...evidence, mainId: main.id, outcome: 'verify', clue: true, detail: gap.evidence || evidence.detail,
    })
    evidence.focusId = focus.id
  }

  let unmapped = 0
  for (const m of materials) {
    if (!m.topic) {
      unmapped++
      continue
    }
    const node = point(m.subject, m.topic, m.stage, 'material')
    if (m.parent) parents.push({ node, source: 'material', name: m.parent })
    node.materials.push(m.material)
    if (m.hasQuestion && node.subject === m.subject && node.topic === resolve(m.subject, m.topic)) node.bankCount++
    const { book, chapter } = m.material
    if (book && !node.books.includes(book)) node.books.push(book)
    if (chapter && !node.chapters.includes(chapter)) node.chapters.push(chapter)
  }
  for (const m of materials) {
    if (!m.topic) continue
    for (const p of m.prerequisites) {
      connect(point(m.subject, p.topic, p.stage, 'material'), point(m.subject, m.topic), 'material')
    }
  }

  const attempts = db.prepare(`
    SELECT a.id itemId, a.practiceId, a.position, a.submittedAt, a.snapshot, a.result, a.state, a.excluded,
      ${history?.includeCauses ? 'a.attribution, a.revision,' : ''}
      p.config ->> 'target' target, p.config ->> 'topic' topic,
      coalesce(a.result ->> 'assisted', EXISTS (SELECT 1 FROM journal j WHERE j.itemId=a.id AND j.kind='chat'
        AND NOT coalesce(j.entry ->> 'after',0))) assisted
    FROM practice p JOIN attempts a ON p.id=a.practiceId
    WHERE p.userId=? AND p.spaceId=? AND a.result IS NOT NULL ORDER BY a.submittedAt, a.rowid
  `).iterate(userId, spaceId)
  const branchOrigins = new Map()
  const seen = history && new Set()
  for (const row of attempts) {
    if (row.excluded && !history) continue
    const snapshot = JSON.parse(row.snapshot)
    const { title, path, question, subject = '' } = snapshot
    const sourceKey = snapshot.questionKey || questionKey(question)
    // Seeing a solution makes an identical retry a repeat even if its grade
    // is discarded. Retain only the problem identity, never the assessment.
    const identity = history && JSON.stringify([subject, sourceKey])
    const repeat = seen?.has(identity)
    seen?.add(identity)
    if (row.excluded) continue
    const topic = topicsOf(snapshot)[0] || row.topic
    const result = JSON.parse(row.result)
    const state = JSON.parse(row.state)
    const outcome = practiceOutcome(row, result, state)
    const evidence = {
      kind: 'practice', title, detail: result.feedback, at: row.submittedAt, outcome,
      sessionId: row.practiceId, position: row.position, itemId: row.itemId,
      sourceKey,
    }
    const main = topic && point(subject, topic)
    const assessed = snapshot.rubric && !result.skipped &&
      topicEvidence(snapshot, result, state, row, name => point(subject, name))
    if (!result.skipped) history?.practice({
      subject, topic: main?.topic || '', kind: question.kind, level: question.level, elapsed: state.elapsed,
      assisted: row.assisted, result, evidence, repeat,
      ...(assessed && { outcomes: [...assessed].map(([node, verdict]) => ({ topic: node.topic, ...verdict })) }),
      ...(history.includeCauses && { attribution: JSON.parse(row.attribution), revision: row.revision }),
    })
    if (!main) {
      if (result.gap) {
        gapPoint(subject, result.gap, 'practice').evidence.push({
          ...evidence, outcome: 'verify', clue: true, detail: result.gap.evidence,
        })
      }
      continue
    }
    if (assessed) {
      for (const [node, verdict] of assessed) node.evidence.push({ ...evidence, ...verdict })
      continue
    }
    main.evidence.push(evidence)
    if (result.gap) {
      addClue(main, result.gap, evidence)
      if (path) branchOrigins.set(row.practiceId + '/' + row.position, result.gap.focus)
    }
    if (!main.excluded && path?.phase === 'return' && outcome === 'correct' &&
        branchOrigins.get(row.practiceId + '/' + path.origin) === path.focus) {
      const verified = point(subject, path.focus)
      if (verified !== main) verified.evidence.push({ ...evidence, indirect: true, title: '主线回测 · ' + title })
    }
  }
  for (const exam of confirmedExams(db, userId, spaceId)) {
    for (const item of exam.items) {
      const { subject, topic, parent, number, stage, outcome, evidence: detail, gap } = item
      const node = point(subject, topic, stage, 'exam')
      if (text(parent)) parents.push({ node, source: 'ai', name: text(parent) })
      const evidence = {
        kind: 'exam', title: exam.title, at: exam.at, number, detail, outcome,
        threadId: exam.threadId, requestId: exam.requestId, sourceKey: key(exam.title, number),
      }
      node.evidence.push(evidence)
      history?.exam?.({ item, evidence, topic: node.topic, revision: exam.revision })
      if (gap && outcome === 'wrong') addClue(node, gap, evidence)
    }
  }

  for (const node of nodes.values()) assess(node, history?.change)
  const manual = db.prepare('SELECT topicId,parentId FROM roadmap_parents WHERE userId=? AND spaceId=?')
    .all(userId, spaceId).map(({ topicId, parentId }) => [topicId, parentId])
  const keepEdge = applyParents(nodes, resolve, parents, new Map(manual), parentChange)
  return { nodes: [...nodes.values()], edges: [...edges.values()].filter(keepEdge), unmapped }
}

export function setStudyStatus(db, userId, spaceId, node, excluded) {
  if (excluded) {
    db.prepare('INSERT OR IGNORE INTO roadmap_exclusions(userId,spaceId,topicId) VALUES(?,?,?)')
      .run(userId, spaceId, node.id)
  } else {
    // A later textbook import may have attached the previously excluded
    // name to a new canonical topic.
    const ids = [node.id, ...node.aliases.map((alias) => hash(key(node.subject, alias)))]
    db.prepare('DELETE FROM roadmap_exclusions WHERE userId=? AND spaceId=? AND topicId IN (SELECT value FROM json_each(?))')
      .run(userId, spaceId, JSON.stringify(ids))
  }
}

export function initRoadmap(app, db, core, ai) {
  db.exec(`CREATE TABLE IF NOT EXISTS roadmap_exclusions (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, topicId TEXT NOT NULL,
    PRIMARY KEY (userId, spaceId, topicId),
    FOREIGN KEY (userId, spaceId) REFERENCES members(userId, spaceId) ON DELETE CASCADE
  )`)
  db.exec(`CREATE TABLE IF NOT EXISTS roadmap_parents (
    userId TEXT NOT NULL, spaceId TEXT NOT NULL, topicId TEXT NOT NULL, parentId TEXT NOT NULL,
    PRIMARY KEY (userId, spaceId, topicId),
    FOREIGN KEY (userId, spaceId) REFERENCES members(userId, spaceId) ON DELETE CASCADE
  )`)
  const path = '/api/roadmap/:spaceId'
  const coach = initCoach(db, ai)
  const studyDay = initStudyPlan(db, ai, core.holidays, coach)
  app.post(path + '/day/coach', core.auth, async (req, res) => {
    const format = calendar(req.body?.timeZone)
    const read = (pool, history = studyRecords()) => {
      const map = roadmap(db, core, req.user.id, req.params.spaceId, undefined, history)
      return studyDay(req, map, format, pool, history)
    }
    res.json(await coach.handle(req, read, format))
  })
  function day(req, res) {
    const history = studyRecords()
    const map = roadmap(db, core, req.user.id, req.params.spaceId, undefined, history)
    res.json(studyDay(req, map, undefined, undefined, history))
  }
  app.post(path + '/day', core.auth, day)
  app.put(path + '/day', core.auth, day)
  app.get(path, core.auth, (req, res) => res.json(roadmap(db, core, req.user.id, req.params.spaceId)))
  app.post(path + '/parent', core.auth, (req, res) => {
    const format = req.body?.timeZone && calendar(req.body.timeZone)
    const userId = req.user.id
    const { spaceId } = req.params
    const { topicId, parentId } = req.body || {}
    if (!text(topicId) || (parentId !== null && typeof parentId !== 'string'))
      throw Object.assign(new Error('请检查知识点和归类设置。'), { status: 400 })
    // Validate the resulting hierarchy before saving the personal override.
    const map = roadmap(db, core, userId, spaceId, { topicId, parentId })
    if (parentId === null)
      db.prepare('DELETE FROM roadmap_parents WHERE userId=? AND spaceId=? AND topicId=?')
        .run(userId, spaceId, topicId)
    else
      db.prepare('INSERT OR REPLACE INTO roadmap_parents(userId,spaceId,topicId,parentId) VALUES(?,?,?,?)')
        .run(userId, spaceId, topicId, parentId)
    res.json(format ? studyDay(req, map, format) : map)
  })
  app.post(path + '/study', core.auth, (req, res) => {
    const format = req.body?.timeZone && calendar(req.body.timeZone)
    const userId = req.user.id
    const { spaceId } = req.params
    const { subject, topic, excluded } = req.body || {}
    if (typeof subject !== 'string' || !text(topic) || typeof excluded !== 'boolean')
      throw Object.assign(new Error('请检查知识点和学习状态。'), { status: 400 })
    const map = roadmap(db, core, userId, spaceId)
    const node = map.nodes.find((item) => item.subject === subject && item.topic === topic)
    if (!node) throw Object.assign(new Error('当前地图中没有这个知识点。'), { status: 404 })
    setStudyStatus(db, userId, spaceId, node, excluded)
    const next = roadmap(db, core, userId, spaceId)
    res.json(format ? studyDay(req, next, format) : next)
  })
}
