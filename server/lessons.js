import { randomUUID } from 'node:crypto'
import { skillOf } from '../shared/topics.js'
import { calendar } from './studyPlan.js'
import { lessonTiming } from './lessonSchedule.js'
import { generateLesson } from './lessonGeneration.js'
import { requiredSources } from './tutor.js'

const advance = { diagnostic: 'guide1', guide1: 'guide2', guide2: 'independent', independent: 'summary', retest: 'result' }
const conflict = '本课进度已变化，请重新打开课程'
const stale = '教材资料已更新或移除，请重新选择本课资料'

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status })
}

function text(value, name, limit, optional = false) {
  check(typeof value === 'string' && (optional || value.trim()) && value.length <= limit,
    name + '需要 ' + (optional ? 0 : 1) + '–' + limit + ' 个字符')
  return value.trim()
}

function reading(sources) {
  const prerequisites = new Set()
  for (const source of sources) {
    for (const { topic } of skillOf(source).prerequisites) {
      if (topic.length <= 200 && prerequisites.size < 12) prerequisites.add(topic)
    }
  }
  const materials = sources.map(({ id, revision, title }) => ({ id, revision, title }))
  return { materials, prerequisites: [...prerequisites] }
}

export function initLessons(app, db, core, ai) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lessons (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), spaceId TEXT NOT NULL REFERENCES spaces(id),
      subject TEXT NOT NULL, topic TEXT NOT NULL, stage TEXT NOT NULL, data TEXT NOT NULL,
      revision INTEGER NOT NULL, updatedAt INTEGER NOT NULL, completedAt INTEGER
    );
    CREATE INDEX IF NOT EXISTS lessons_owner ON lessons(userId,spaceId,updatedAt DESC);
  `)
  const path = '/api/lessons/:spaceId'
  const columns = 'id,subject,topic,stage,revision,updatedAt,completedAt'
  const owner = ' WHERE userId=? AND spaceId=?'
  const list = db.prepare('SELECT ' + columns + ' FROM lessons' + owner + ' ORDER BY updatedAt DESC')
  const read = db.prepare('SELECT ' + columns + ',data FROM lessons' + owner + ' AND id=?')
  const remove = db.prepare('DELETE FROM lessons' + owner + ' AND id=? AND revision=?')
  const insert = db.prepare(`INSERT INTO lessons (userId,spaceId,id,subject,topic,stage,data,revision,updatedAt)
    VALUES(?,?,?,?,?,'diagnostic',?,1,?)`)
  const save = db.prepare(`UPDATE lessons SET stage=?,data=?,revision=revision+1,updatedAt=?,completedAt=?` +
    owner + ' AND id=? AND revision=?')
  const pending = new Set()

  app.use(path, core.auth, (req, res, next) => {
    core.space(req.user.id, req.params.spaceId)
    next()
  })
  function scope(req) {
    return [req.user.id, req.params.spaceId]
  }
  function sourcesFor(req, refs = []) {
    check(Array.isArray(refs) && refs.length <= 8 &&
      refs.every(r => typeof r?.id === 'string' && Number.isInteger(r.revision)), '请选择最多 8 份有效的教材资料')
    const selected = refs.map(({ id, revision }) => {
      const source = core.material(...scope(req), id)
      check(source && source.revision === revision, stale, 409)
      return source
    })
    return requiredSources(selected, refs.map(r => r.id))
  }
  function find(req, format, id = req.params.id) {
    const row = read.get(...scope(req), id)
    check(row, '课程已删除或无法访问', 404)
    const { data, ...fields } = row
    return { ...fields, ...JSON.parse(data), ...lessonTiming(row, format, format.format(Date.now())) }
  }
  function current(req, format) {
    const lesson = find(req, format)
    check(lesson.revision === req.body.revision, conflict, 409)
    return lesson
  }
  function store(req, lesson) {
    const { id, revision, stage, completedAt, turns, materials, prerequisites, stageLabel } = lesson
    const data = JSON.stringify({ turns, materials, prerequisites, stageLabel })
    check(save.run(stage, data, Date.now(), completedAt, ...scope(req), id, revision).changes, conflict, 409)
  }
  // Neither lesson progress nor the referenced material versions may change
  // while the model is working. Do not keep a transaction open during I/O.
  async function generate(req, sources, lesson, stage, input) {
    const output = await generateLesson(core, ai, ...scope(req), sources, lesson, stage, input)
    core.space(...scope(req))
    sourcesFor(req, lesson.materials)
    return { stage, input, ...output }
  }
  app.post(path + '/list', (req, res) => {
    const format = calendar(req.body?.timeZone)
    const today = format.format(Date.now())
    const lessons = list.all(...scope(req)).map(row => ({ ...row, ...lessonTiming(row, format, today) }))
    res.json({ today, lessons })
  })
  app.post(path, async (req, res) => {
    const format = calendar(req.body?.timeZone)
    const subject = text(req.body.subject, '学科', 80)
    const topic = text(req.body.topic, '知识点', 200)
    const stageLabel = text(req.body.stageLabel ?? '', '学段', 40, true)
    const sources = sourcesFor(req, req.body.materials)
    const data = { stageLabel, ...reading(sources), turns: [] }
    const turn = await generate(req, sources, { subject, topic, ...data }, 'diagnostic', null)
    data.turns.push(turn)
    const id = randomUUID()
    insert.run(...scope(req), id, subject, topic, JSON.stringify(data), Date.now())
    res.status(201).json(find(req, format, id))
  })
  app.post(path + '/:id/open', (req, res) => res.json(find(req, calendar(req.body?.timeZone))))
  app.put(path + '/:id/materials', (req, res) => {
    const format = calendar(req.body?.timeZone)
    const lesson = current(req, format)
    check(Array.isArray(req.body.materials), '请确认本课资料')
    store(req, { ...lesson, ...reading(sourcesFor(req, req.body.materials)) })
    res.json(find(req, format))
  })
  app.post(path + '/:id/turn', async (req, res) => {
    const format = calendar(req.body?.timeZone)
    const lesson = current(req, format)
    const { action } = req.body
    check(['answer', 'ask', 'retest'].includes(action), '请选择回答、追问或复测')
    let stage = lesson.stage
    let input = { action, text: '', attachments: [] }
    if (action === 'retest') {
      check(stage === 'summary' && lesson.due, '还未到复测时间或已开始复测', 409)
      stage = 'retest'
    } else {
      if (action === 'answer') {
        stage = advance[stage]
        check(stage, '本阶段没有待回答的问题', 409)
      }
      const message = text(req.body.text ?? '', '回答或追问', 4000, true)
      const attachments = core.attachments(req.user.id, req.body.attachments)
      check(attachments.length <= 1 && attachments.every(f => f.mime.startsWith('image/')), '每次可附一张手写图片')
      check(message || attachments.length, '请先输入内容或添加手写图片')
      input = { action, text: message, attachments }
      if (action === 'ask') {
        const focus = req.body.focus ?? stage
        check(lesson.turns.some(turn => turn.stage === focus), '请选择已经讲过的步骤')
        input.focus = focus
      }
    }
    check(!pending.has(lesson.id), '老师正在回复，请稍后重新打开课程', 409)
    const sources = sourcesFor(req, lesson.materials)
    pending.add(lesson.id)
    try {
      const turn = await generate(req, sources, lesson, stage, input)
      if (lesson.stage === 'independent' && stage === 'summary') lesson.completedAt = Date.now()
      lesson.turns.push(turn)
      store(req, { ...lesson, stage })
      res.json(find(req, format))
    } finally {
      pending.delete(lesson.id)
    }
  })
  app.delete(path + '/:id', (req, res) => {
    check(Number.isInteger(req.body?.revision), '请指定课程版本')
    check(remove.run(...scope(req), req.params.id, req.body.revision).changes, conflict, 409)
    res.json({})
  })
}
