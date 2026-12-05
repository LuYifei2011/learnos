import { createHash, randomUUID } from 'node:crypto'
import { imageData } from './core.js'

const fileLimit = 6
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

function readFile({ name, dataUrl } = {}) {
  if (typeof name !== 'string' || !name.trim() || name.length > 255 || /[\x00-\x1f]/.test(name)) {
    throw fail('附件名称无效')
  }
  if (typeof dataUrl !== 'string') throw fail('缺少附件内容')
  if (dataUrl.startsWith('data:image/')) {
    const file = imageData(dataUrl)
    if (file.bytes.length > 6 * 1024 * 1024) throw fail('每张图片最大 6 MiB')
    return file
  }
  const match = /^data:(text\/(?:plain|markdown)|application\/octet-stream);base64,([A-Za-z0-9+/]+={0,2})$/.exec(
    dataUrl
  )
  if (!match || !/\.(txt|md)$/i.test(name)) throw fail('附件支持 PNG、JPEG、WebP、GIF、TXT 和 Markdown')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > 64 * 1024) throw fail('每份文本最大 64 KiB')
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw fail('请使用 UTF-8 编码的文本')
  }
  if (!text.trim() || /[\x00-\x08\x0e-\x1f]/.test(text)) throw fail('附件需要包含可读文本')
  return { bytes, mime: /\.md$/i.test(name) ? 'text/markdown' : 'text/plain' }
}

export function initAttachments(app, db, core) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
      mime TEXT NOT NULL, hash TEXT NOT NULL, bytes BLOB NOT NULL, UNIQUE(userId,name,mime,hash)
    )
  `)
  const info = db.prepare('SELECT id,name,mime FROM attachments WHERE userId=? AND id=?')
  const content = db.prepare('SELECT id,name,mime,bytes FROM attachments WHERE userId=? AND id=?')
  function owned(query, userId, id) {
    if (typeof id !== 'string') throw fail('附件 ID 无效')
    const row = query.get(userId, id)
    if (!row) throw fail('附件不存在或你没有访问权限', 404)
    return row
  }

  app.post('/api/attachments', core.auth, (req, res) => {
    const { bytes, mime } = readFile(req.body)
    const digest = createHash('sha256').update(bytes).digest('hex')
    const key = [req.user.id, req.body.name, mime, digest]
    db.prepare('INSERT OR IGNORE INTO attachments VALUES(?,?,?,?,?,?)').run(randomUUID(), ...key, bytes)
    const saved = db
      .prepare('SELECT id,name,mime FROM attachments WHERE userId=? AND name=? AND mime=? AND hash=?')
      .get(...key)
    res.status(201).json(saved)
  })
  app.get('/api/attachments/:id', core.auth, (req, res) => {
    const { bytes, mime } = owned(content, req.user.id, req.params.id)
    if (mime.startsWith('image/')) return res.type(mime).send(Buffer.from(bytes))
    res.json({ text: Buffer.from(bytes).toString('utf8') })
  })

  function attachments(userId, refs = []) {
    if (!Array.isArray(refs) || refs.length > fileLimit) throw fail(`每次最多使用 ${fileLimit} 个附件`)
    return [...new Set(refs.map((r) => r?.id))].map((id) => owned(info, userId, id))
  }

  function fileContext(userId, refs = [], history = []) {
    const ids = new Set(attachments(userId, refs).map((r) => r.id))
    for (let i = history.length - 1; i >= 0 && ids.size < fileLimit; i--) {
      for (const ref of history[i].attachments || []) {
        if (ids.size === fileLimit) break
        ids.add(ref.id)
      }
    }
    const files = [],
      urls = [],
      images = []
    for (const id of ids) {
      const { bytes, ...file } = owned(content, userId, id)
      if (file.mime.startsWith('image/')) {
        file.url = '/api/attachments/' + id
        urls.push(file.url)
        images.push('data:' + file.mime + ';base64,' + Buffer.from(bytes).toString('base64'))
      } else file.text = Buffer.from(bytes).toString('utf8')
      files.push(file)
    }
    return { files, urls, images }
  }

  return { attachments, fileContext }
}
