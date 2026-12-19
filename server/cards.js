import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { calendar } from './studyPlan.js'
import { scheduleFor } from './cardSchedule.js'
import { recallHistory } from './recallHistory.js'
import { shiftDate } from '../shared/studyDays.js'
import { cardKey, cardKinds, marker, maxCardBatch, ratings } from '../shared/cards.js'
import { generateCards } from './cardGeneration.js'

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function text(value, label, limit, optional = false) {
  check(typeof value === 'string' && (optional || value.trim()) && value.trim().length <= limit,
    label + '需要 ' + (optional ? 0 : 1) + '–' + limit + ' 个字符')
  return value.trim()
}

function content(core, userId, input) {
  const { kind, subject, topic = '', front, back, imageId, masks } = input || {}
  check(typeof kind === 'string' && Object.hasOwn(cardKinds, kind), '请选择卡片类型')
  const card = {
    kind, subject: text(subject, '学科', 80), topic: text(topic, '知识点', 200, true),
    front: text(front, '问题', 2000), back: text(back, '答案', 4000), imageId: null, masks: [],
  }
  if (kind === 'formula') check(card.front.split(marker).length === 2, '请用一个 ' + marker + ' 标出需要补全的位置')
  if (kind === 'image') {
    const [file] = core.attachments(userId, [{ id: imageId }])
    check(file.mime.startsWith('image/'), '请选择图片附件')
    check(Array.isArray(masks) && masks.length && masks.length <= 12, '请在图片上框选 1–12 处')
    card.imageId = file.id
    card.masks = masks.map(mask => {
      const { x, y, w, h } = mask || {}
      check([x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w >= 0.01 && h >= 0.01 &&
        x + w <= 1 && y + h <= 1, '请在图片范围内框选遮挡区域')
      return { x, y, w, h }
    })
  }
  return card
}

export function initCards(app, db, core, ai) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_cards (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL, spaceId TEXT NOT NULL, data TEXT NOT NULL,
      createdAt INTEGER NOT NULL, revision INTEGER NOT NULL, lastAt INTEGER, rating TEXT, days INTEGER,
      FOREIGN KEY (userId) REFERENCES users(id), FOREIGN KEY (spaceId) REFERENCES spaces(id)
    );
    CREATE INDEX IF NOT EXISTS card_owner ON memory_cards(userId,spaceId);
    CREATE TABLE IF NOT EXISTS memory_reviews (
      cardId TEXT NOT NULL REFERENCES memory_cards(id) ON DELETE CASCADE,
      at INTEGER NOT NULL, subject TEXT NOT NULL, topic TEXT NOT NULL, rating TEXT NOT NULL, days INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS card_history ON memory_reviews(cardId,at);
  `)
  const path = '/api/cards/:spaceId'
  const columns = 'id,data,createdAt,revision,lastAt,rating,days'
  const read = db.prepare('SELECT ' + columns + ' FROM memory_cards WHERE userId=? AND spaceId=? AND id=?')
  const list = db.prepare('SELECT ' + columns + ' FROM memory_cards WHERE userId=? AND spaceId=? ORDER BY createdAt DESC')
  const insert = db.prepare('INSERT INTO memory_cards (id,userId,spaceId,data,createdAt,revision) VALUES (?,?,?,?,?,1)')
  function create(req, data) {
    const id = randomUUID()
    insert.run(id, req.user.id, req.params.spaceId, JSON.stringify(data), Date.now())
    return id
  }
  function find(req) {
    const row = read.get(req.user.id, req.params.spaceId, req.params.id)
    check(row, '卡片已删除或无法访问，请刷新卡片列表', 404)
    return row
  }
  function card({ data, ...row }) {
    return { ...row, ...JSON.parse(data) }
  }
  app.use(path, core.auth, (req, res, next) => {
    core.space(req.user.id, req.params.spaceId)
    next()
  })
  app.post(path + '/list', (req, res) => {
    const format = calendar(req.body?.timeZone)
    const now = Date.now()
    const today = format.format(now)
    const { spaceId } = req.params
    const cards = list.all(req.user.id, spaceId).map(row => ({ ...card(row), ...scheduleFor(row, format, now) }))
    const start = shiftDate(today, -6)
    const recent = recallHistory(db, req.user.id, spaceId, format, now - 8 * 86_400_000)
      .filter(r => r.date >= start && r.date <= today)
      .map(({ subject, rating }) => ({ subject, rating }))
    res.json({ cards, today, now, recent })
  })
  app.post(path, (req, res) => {
    const id = create(req, content(core, req.user.id, req.body?.card))
    res.status(201).json(card(read.get(req.user.id, req.params.spaceId, id)))
  })
  app.post(path + '/generate', async (req, res) => {
    const cards = await generateCards(core, ai, req.user.id, req.params.spaceId, req.body,
      input => content(core, req.user.id, input))
    res.json({ cards })
  })
  app.post(path + '/batch', (req, res) => {
    const { cards } = req.body || {}
    check(Array.isArray(cards) && cards.length && cards.length <= maxCardBatch, '请选择 1–' + maxCardBatch + ' 张卡片')
    // A second device or a lost response can make the preview stale. Check
    // again in the same transaction, preserving the original review schedule.
    const saved = core.transaction(() => {
      const seen = new Set()
      const rows = db.prepare('SELECT data FROM memory_cards WHERE userId=? AND spaceId=?')
      for (const row of rows.iterate(req.user.id, req.params.spaceId)) seen.add(cardKey(JSON.parse(row.data)))
      let count = 0
      for (const input of cards) {
        const data = content(core, req.user.id, input)
        const key = cardKey(data)
        if (seen.has(key)) continue
        seen.add(key)
        create(req, data)
        count++
      }
      return count
    })
    res.json({ saved, skipped: cards.length - saved })
  })
  app.get(path + '/:id/reviews', (req, res) => {
    const row = find(req)
    res.json(db.prepare('SELECT at,rating,days FROM memory_reviews WHERE cardId=? ORDER BY at DESC,rowid DESC LIMIT 20')
      .all(row.id))
  })

  function mutate(fn) {
    return (req, res) => res.json(core.transaction(() => {
      const row = find(req)
      check(row.revision === req.body?.revision, '卡片已在其他页面更新，请刷新后再操作', 409)
      return fn(req, row)
    }))
  }
  app.put(path + '/:id', mutate((req, row) => {
    const data = content(core, req.user.id, req.body.card)
    // Correcting a label preserves spacing. A different prompt or answer
    // needs a fresh baseline, with the original reviews kept in history.
    const old = JSON.parse(row.data)
    const reset = ['kind', 'front', 'back', 'imageId', 'masks'].some(key => !isDeepStrictEqual(data[key], old[key]))
    db.prepare('UPDATE memory_cards SET data=?,revision=revision+1,lastAt=?,rating=?,days=? WHERE id=?')
      .run(JSON.stringify(data), reset ? null : row.lastAt, reset ? null : row.rating, reset ? null : row.days, row.id)
    return card(find(req))
  }))
  app.delete(path + '/:id', mutate((req, row) => {
    db.prepare('DELETE FROM memory_cards WHERE id=?').run(row.id)
    return { id: row.id }
  }))
  app.post(path + '/:id/review', mutate((req, row) => {
    const { rating, timeZone } = req.body
    check(typeof rating === 'string' && Object.hasOwn(ratings, rating), '请选择回忆结果')
    const format = calendar(timeZone)
    const now = Date.now()
    const timing = scheduleFor(row, format, now)
    check(timing.due, '还没到复习时间，请刷新卡片列表', 409)
    const days = rating === 'again' ? 0 : rating === 'hard' ? 1 : timing.nextDays
    const { subject, topic } = JSON.parse(row.data)
    db.prepare('INSERT INTO memory_reviews (cardId,at,subject,topic,rating,days) VALUES (?,?,?,?,?,?)')
      .run(row.id, now, subject, topic, rating, days)
    db.prepare('UPDATE memory_cards SET revision=revision+1,lastAt=?,rating=?,days=? WHERE id=?')
      .run(now, rating, days, row.id)
    const saved = find(req)
    return { ...card(saved), ...scheduleFor(saved, format, now) }
  }))
}
