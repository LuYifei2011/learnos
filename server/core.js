import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { isDeepStrictEqual, promisify } from 'node:util'
import { storeMarkdownImages } from './markdownAssets.js'

const derive = promisify(scrypt)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const secret = () => randomBytes(32).toString('base64url')
const day = 24 * 60 * 60 * 1000
const record = (value) => value != null && typeof value === 'object' && !Array.isArray(value)
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string')

function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status })
}

function label(value, field, max = 80) {
  check(typeof value === 'string' && value.trim() && value.trim().length <= max, `${field}需要 1–${max} 个字符`)
  return value.trim()
}

function checkBlocks(blocks) {
  if (blocks === undefined) return
  check(
    Array.isArray(blocks) &&
      blocks.length <= 200 &&
      blocks.every((block) => record(block) && typeof block.type === 'string'),
    '内容块需要是带 type 字段的对象数组'
  )
}

function validateQuestion(q) {
  check(record(q), '题目需要是对象')
  q = { ...q, kind: label(q.kind, '题型'), mode: label(q.mode, '作答方式') }
  // Only readRubric can assign numbered answer sheets.
  delete q.partCount
  delete q.answerSlots
  checkBlocks(q.blocks)
  check(typeof q.prompt === 'string' && (q.prompt.trim() || q.blocks?.length), '请填写题干或添加题目内容块')
  if (q.level) q.level = label(q.level, '难度')
  check(q.level === undefined || typeof q.level === 'string', '难度需要是文字')
  check(q.solution === undefined || typeof q.solution === 'string', '解析需要是文字')
  check(q.answer === undefined || typeof q.answer === 'string' || strings(q.answer), '答案需要是文字或文字数组')
  check(q.options === undefined || strings(q.options), '选项需要是文字数组')
  if (q.mode === 'single' || q.mode === 'multiple') {
    check(
      q.options?.length >= 2 && q.options.length <= 26 && q.options.every((o) => o.trim()),
      '选择题需要 2–26 个选项'
    )
    const choices = q.mode === 'single' ? [q.answer] : q.answer
    check(
      strings(choices) &&
        choices.length &&
        new Set(choices).size === choices.length &&
        choices.every((a) => /^[A-Z]$/.test(a) && a.charCodeAt(0) - 65 < q.options.length),
      '请选择有效的选项字母作为答案'
    )
  }
  if (q.mode === 'blanks') {
    check(
      strings(q.answer) &&
        q.answer.length > 0 &&
        q.answer.length <= 100 &&
        q.answer.every((a) => a.trim()) &&
        (q.blankCount === undefined || q.blankCount === q.answer.length),
      '填空题需要为每一空填写一个答案'
    )
  }
  return q
}

function normalize(item) {
  check(record(item), '资料需要是对象')
  const { id, spaceId, createdAt, updatedAt, revision, ...data } = item
  data.title = label(data.title, '标题', 200)
  data.type = label(data.type || (data.question ? '练习题' : '笔记'), '资料类型')
  data.subject = data.subject ? label(data.subject, '学科') : ''
  data.body ??= ''
  data.meta ??= {}
  data.tags ??= []
  if (data.externalId != null) data.externalId = label(data.externalId, '外部 ID', 200)
  check(typeof data.body === 'string', '正文需要是 Markdown 文本')
  check(record(data.meta), '扩展属性需要是对象')
  check(data.meta.order == null || Number.isFinite(data.meta.order), '排序属性 meta.order 需要是数字')
  check(strings(data.tags) && data.tags.length <= 100, '标签需要是文字数组，最多 100 个')
  data.tags = [...new Set(data.tags.map((tag) => label(tag, '标签', 200)))]
  checkBlocks(data.blocks)
  if (data.question != null) data.question = validateQuestion(data.question)
  return data
}

export function imageData(dataUrl) {
  check(typeof dataUrl === 'string', '请输入图片数据')
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl)
  check(match, '图片格式支持 PNG、JPEG、GIF 和 WebP')
  const bytes = Buffer.from(match[2], 'base64')
  check(bytes.length <= 12 * 1024 * 1024, '图片最大为 12 MiB', 413)
  const formats = {
    'image/png': bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
    'image/jpeg': bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
    'image/gif': ['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6)),
    'image/webp': bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP',
  }
  check(formats[match[1]], '图片内容与上传格式不符')
  return { bytes, mime: match[1] }
}

function userRecord(row) {
  return { id: row.id, name: row.name, username: row.username, guest: !row.username }
}

function spaceRecord(row) {
  return { ...row, personal: Boolean(row.personal) }
}

function materialRecord({ data, externalId, ...row }) {
  return { ...JSON.parse(data), ...row }
}

export function initCore(app, db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT UNIQUE, name TEXT NOT NULL, password TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id), expiresAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, personal INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members (
      userId TEXT REFERENCES users(id), spaceId TEXT REFERENCES spaces(id), role TEXT NOT NULL,
      PRIMARY KEY (userId, spaceId)
    );
    CREATE TABLE IF NOT EXISTS invites (
      hash TEXT PRIMARY KEY, spaceId TEXT REFERENCES spaces(id), role TEXT NOT NULL, expiresAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, userId TEXT NOT NULL, spaceId TEXT NOT NULL,
      name TEXT NOT NULL, createdAt INTEGER NOT NULL,
      FOREIGN KEY (userId,spaceId) REFERENCES members(userId,spaceId) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS materials (
      id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), data TEXT NOT NULL,
      externalId TEXT, revision INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
      UNIQUE (spaceId, externalId)
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY, spaceId TEXT NOT NULL REFERENCES spaces(id), mime TEXT NOT NULL,
      hash TEXT NOT NULL, bytes BLOB NOT NULL, UNIQUE(spaceId,hash)
    );
  `)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const memberSpaces = 'SELECT spaces.*, role FROM members JOIN spaces ON spaces.id=spaceId WHERE userId=?'
  function space(userId, spaceId, write = false) {
    check(typeof spaceId === 'string', '请指定知识空间')
    const row = get(memberSpaces + ' AND spaceId=?', userId, spaceId)
    check(row, '空间不存在或你没有访问权限', 404)
    check(!write || row.role !== 'viewer', '你在此空间只有阅读权限', 403)
    return spaceRecord(row)
  }

  function newSpace(userId, name, personal) {
    const id = randomUUID()
    run('INSERT INTO spaces VALUES(?,?,?)', id, name, Number(personal))
    run('INSERT INTO members VALUES(?,?,?)', userId, id, 'owner')
    return { id, name, personal, role: 'owner' }
  }

  function createGuest() {
    const id = randomUUID()
    run('INSERT INTO users(id,name) VALUES(?,?)', id, '访客')
    newSpace(id, '个人空间', true)
    return id
  }

  function sessionHash(req, key) {
    const entry = (req.headers.cookie || '').split(';').find((part) => part.trim().startsWith(key + '='))
    return entry && hash(entry.trim().slice(key.length + 1))
  }

  function fromSession(req, key) {
    const digest = sessionHash(req, key)
    if (!digest) return null
    const row = get(
      'SELECT users.* FROM sessions JOIN users ON users.id=userId WHERE hash=? AND expiresAt>?',
      digest,
      Date.now()
    )
    if (!row || !row.username !== (key === 'learnos_guest')) return null
    return userRecord(row)
  }

  function endSession(req, res, key) {
    const digest = sessionHash(req, key)
    if (digest) {
      run('DELETE FROM sessions WHERE hash=?', digest)
      res.clearCookie(key, { path: '/api' })
    }
  }

  function startSession(req, res, id) {
    const user = userRecord(get('SELECT * FROM users WHERE id=?', id))
    const key = user.guest ? 'learnos_guest' : 'learnos_session'
    endSession(req, res, key)
    const token = secret()
    const maxAge = day * (user.guest ? 365 : 30)
    run('DELETE FROM sessions WHERE expiresAt<=?', Date.now())
    run('INSERT INTO sessions VALUES(?,?,?)', hash(token), id, Date.now() + maxAge)
    res.cookie(key, token, {
      path: '/api',
      httpOnly: true,
      sameSite: 'lax',
      maxAge,
      secure: req.secure || process.env.PUBLIC_URL?.startsWith('https://'),
    })
    return user
  }

  function upgrade(req, res, id, username, name, password) {
    const result = run(
      'UPDATE users SET username=?,name=?,password=? WHERE id=? AND username IS NULL',
      username,
      name,
      password,
      id
    )
    check(result.changes, '账号状态已变更，请刷新页面', 409)
    run('DELETE FROM sessions WHERE userId=?', id)
    endSession(req, res, 'learnos_guest')
    return startSession(req, res, id)
  }

  function oauthSession(req, res, id, name) {
    if (id) return startSession(req, res, id)
    return upgrade(
      req,
      res,
      req.user.id,
      '@' + randomBytes(5).toString('hex'),
      String(name || '学习者').slice(0, 40),
      null
    )
  }

  function spaces(userId) {
    return all(memberSpaces + ' ORDER BY personal DESC, spaces.rowid', userId).map(spaceRecord)
  }

  function me(user) {
    return { user, spaces: spaces(user.id) }
  }

  function sessionUser(req) {
    check(!req.headers.authorization, '此操作需要账号会话', 403)
    const user = fromSession(req, 'learnos_session') || fromSession(req, 'learnos_guest')
    const expected = req.get('X-LearnOS-User')
    check(!expected || expected === user?.id, '账号已切换，请刷新页面', 409)
    return user
  }

  function auth(req, res, next) {
    req.user = sessionUser(req)
    check(req.user, '登录已过期，请刷新页面', 401)
    next()
  }

  function account(req, res, next) {
    check(!req.user.guest, '请先注册或登录账号', 403)
    next()
  }

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.get('origin')
      const publicOrigin = process.env.PUBLIC_URL && new URL(process.env.PUBLIC_URL).origin
      check(
        req.get('sec-fetch-site') !== 'cross-site' &&
          (!origin || origin === (publicOrigin || req.protocol + '://' + req.get('host'))),
        '请从平台所在的地址发起操作',
        403
      )
    }
    next()
  })

  function guest(req, res) {
    return fromSession(req, 'learnos_guest') || startSession(req, res, transaction(createGuest))
  }

  app.get('/api/me', (req, res) => {
    check(!req.headers.authorization, '此操作需要账号会话', 403)
    res.json(me(fromSession(req, 'learnos_session') || guest(req, res)))
  })

  function credentials(req) {
    const username = label(req.body?.username, '用户名', 40).normalize('NFKC').toLowerCase()
    const password = req.body.password
    check(/^[\p{L}\p{N}_.-]{2,40}$/u.test(username), '用户名需要 2–40 个字符，可用文字、数字、点、连字符和下划线')
    check(typeof password === 'string' && password.length >= 8 && password.length <= 128, '密码需要 8–128 个字符')
    return { username, password }
  }

  app.post('/api/register', async (req, res) => {
    const { username, password } = credentials(req)
    const name = label(req.body.name || req.body.username, '昵称', 40)
    const initial = sessionUser(req)
    check(!initial || initial.guest, '请先退出当前账号', 409)
    const salt = secret()
    const digest = await derive(password, salt, 64)
    const user = transaction(() => {
      check(sessionUser(req)?.id === initial?.id, '账号状态已变更，请刷新页面', 409)
      check(!get('SELECT id FROM users WHERE username=?', username), '用户名已被使用', 409)
      return upgrade(req, res, initial?.id || createGuest(), username, name, salt + ':' + digest.toString('hex'))
    })
    res.status(201).json(me(user))
  })

  const attempts = new Map()
  app.post('/api/login', async (req, res) => {
    const { username, password } = credentials(req)
    const initial = sessionUser(req)
    const now = Date.now()
    for (const [key, value] of attempts) {
      if (value.expires > now) break
      attempts.delete(key)
    }
    const window = attempts.get(username) || { count: 0, expires: now + 60_000 }
    check(window.count < 10 && attempts.size < 10_000, '登录尝试过多，请稍后重试', 429)
    window.count++
    attempts.set(username, window)
    const row = get('SELECT * FROM users WHERE username=?', username)
    const [salt, digest] = row?.password?.split(':') || [secret()]
    const candidate = await derive(password, salt, 64)
    check(digest && timingSafeEqual(candidate, Buffer.from(digest, 'hex')), '用户名或密码有误', 401)
    check(sessionUser(req)?.id === initial?.id, '账号状态已变更，请刷新页面', 409)
    attempts.delete(username)
    res.json(me(startSession(req, res, row.id)))
  })

  app.post('/api/logout', auth, (req, res) => {
    endSession(req, res, 'learnos_session')
    res.json(me(guest(req, res)))
  })

  app.post('/api/password', auth, account, async (req, res) => {
    const { username, password } = credentials(req)
    const salt = secret()
    const digest = await derive(password, salt, 64)
    const user = transaction(() => {
      check(fromSession(req, 'learnos_session')?.id === req.user.id, '登录已过期', 401)
      check(!get('SELECT id FROM users WHERE username=?', username), '用户名已被使用', 409)
      const updated = run(
        'UPDATE users SET username=?, password=? WHERE id=? AND password IS NULL',
        username,
        salt + ':' + digest.toString('hex'),
        req.user.id
      )
      check(updated.changes, '此账号已设置密码', 409)
      return startSession(req, res, req.user.id)
    })
    res.json(me(user))
  })

  app.post('/api/spaces', auth, account, (req, res) => {
    const name = label(req.body?.name, '空间名称')
    res.status(201).json(transaction(() => newSpace(req.user.id, name, false)))
  })

  const base = '/api/spaces/:spaceId'
  function ownsShared(req, res, next) {
    const s = space(req.user.id, req.params.spaceId)
    check(!s.personal && s.role === 'owner', '需要共享空间所有者权限', 403)
    next()
  }

  app.get(base + '/members', auth, (req, res) => {
    const s = space(req.user.id, req.params.spaceId)
    res.json(
      all(
        'SELECT id,name,username,role FROM members JOIN users ON id=userId WHERE spaceId=? ORDER BY members.rowid',
        s.id
      )
    )
  })

  app.delete(base + '/members/:userId', auth, (req, res) => {
    const s = space(req.user.id, req.params.spaceId)
    const self = req.user.id === req.params.userId
    check(self ? s.role !== 'owner' : s.role === 'owner', '只有空间所有者可以移除其他成员', 403)
    run('DELETE FROM members WHERE userId=? AND spaceId=?', req.params.userId, s.id)
    res.json({})
  })

  app.post(base + '/invite', auth, ownsShared, (req, res) => {
    const role = req.body?.role
    check(['editor', 'viewer'].includes(role), '请选择编辑或阅读权限')
    const code = randomBytes(12).toString('base64url')
    const expiresAt = Date.now() + 7 * day
    run('DELETE FROM invites WHERE expiresAt<=?', Date.now())
    run('INSERT INTO invites VALUES(?,?,?,?)', hash(code), req.params.spaceId, role, expiresAt)
    res.json({ code, expiresAt })
  })

  app.post('/api/join', auth, account, (req, res) => {
    const digest = hash(label(req.body?.code, '邀请码'))
    res.json(
      transaction(() => {
        const invite = get('SELECT * FROM invites WHERE hash=? AND expiresAt>?', digest, Date.now())
        check(invite, '邀请码已失效或不存在', 404)
        const added = run('INSERT OR IGNORE INTO members VALUES(?,?,?)', req.user.id, invite.spaceId, invite.role)
        check(added.changes, '你已经是这个空间的成员', 409)
        run('DELETE FROM invites WHERE hash=?', digest)
        return space(req.user.id, invite.spaceId)
      })
    )
  })

  function editor(req, res, next) {
    space(req.user.id, req.params.spaceId, true)
    next()
  }

  app.get(base + '/tokens', auth, account, editor, (req, res) => {
    res.json(
      all(
        'SELECT id,name,createdAt FROM tokens WHERE userId=? AND spaceId=? ORDER BY createdAt DESC',
        req.user.id,
        req.params.spaceId
      )
    )
  })

  app.post(base + '/tokens', auth, account, editor, (req, res) => {
    const name = label(req.body?.name, '令牌名称')
    const id = randomUUID()
    const token = 'lo_' + secret()
    const createdAt = Date.now()
    run(
      'INSERT INTO tokens VALUES(?,?,?,?,?,?)',
      id,
      hash(token),
      req.user.id,
      req.params.spaceId,
      name,
      createdAt
    )
    res.status(201).json({ id, name, token, createdAt })
  })

  app.delete(base + '/tokens/:id', auth, account, (req, res) => {
    run('DELETE FROM tokens WHERE id=? AND userId=? AND spaceId=?', req.params.id, req.user.id, req.params.spaceId)
    res.json({})
  })

  function libraryAuth(req, res, next) {
    if (!req.headers.authorization) return auth(req, res, next)
    const token = req.headers.authorization.match(/^Bearer (\S+)$/i)?.[1]
    const grant = token && get('SELECT userId,spaceId FROM tokens WHERE hash=?', hash(token))
    check(grant, '知识库令牌无效', 401)
    if (req.params.spaceId) check(grant.spaceId === req.params.spaceId, '令牌无法访问此空间', 403)
    req.tokenSpaceId = grant.spaceId
    req.user = { id: grant.userId }
    next()
  }

  function checkAssets(spaceId, data) {
    const urls = JSON.stringify(data).match(/\/api\/assets\/[0-9a-f-]{36}/gi) || []
    for (const url of new Set(urls)) {
      check(
        get('SELECT id FROM assets WHERE id=? AND spaceId=?', url.slice('/api/assets/'.length), spaceId),
        '请先将引用的图片上传到当前空间'
      )
    }
  }

  function saveMaterial(spaceId, item, id) {
    const data = normalize(item)
    // Keep bundled pictures available to both the renderer and model vision.
    // Deduplicate them in the same transaction as the material.
    const store = url => storeImage(spaceId, url)
    data.body = storeMarkdownImages(data.body, store)
    for (const block of data.blocks ?? []) {
      if (block.type === 'markdown' && typeof block.text === 'string')
        block.text = storeMarkdownImages(block.text, store)
    }
    for (const block of [...(data.blocks ?? []), ...(data.question?.blocks ?? [])]) {
      if (block.type === 'image' && typeof block.url === 'string' && block.url.startsWith('data:image/'))
        block.url = store(block.url)
    }
    check(
      !/\/api\/attachments\/[\da-f-]{36}/i.test(JSON.stringify(data)),
      '私有附件仅用于个人学习。知识库图片请上传到当前空间'
    )
    const externalId = data.externalId ?? null
    const byExternalId =
      externalId && get('SELECT * FROM materials WHERE spaceId=? AND externalId=?', spaceId, externalId)
    const existing = id ? get('SELECT * FROM materials WHERE spaceId=? AND id=?', spaceId, id) : byExternalId
    check(!id || existing, '资料不存在', 404)
    check(!id || !byExternalId || byExternalId.id === id, '外部 ID 已被其他资料使用', 409)
    checkAssets(spaceId, data)
    const now = Date.now()
    if (existing) {
      if (isDeepStrictEqual(data, JSON.parse(existing.data))) return materialRecord(existing)
      check(existing.revision === item.revision, '资料版本冲突，请重新读取后合并修改', 409)
      id = existing.id
      run(
        'UPDATE materials SET data=?,externalId=?,revision=revision+1,updatedAt=? WHERE id=?',
        JSON.stringify(data),
        externalId,
        now,
        id
      )
    } else {
      check(!item.revision, '资料已删除或外部 ID 有误', 409)
      id = randomUUID()
      run('INSERT INTO materials VALUES(?,?,?,?,1,?,?)', id, spaceId, JSON.stringify(data), externalId, now, now)
    }
    return materialRecord(get('SELECT * FROM materials WHERE id=?', id))
  }

  function materials(userId, spaceId) {
    space(userId, spaceId)
    return all('SELECT * FROM materials WHERE spaceId=? ORDER BY rowid DESC', spaceId).map(materialRecord)
  }

  function updateMaterial(userId, spaceId, item) {
    space(userId, spaceId, true)
    check(item.id, '请指定要更新的资料')
    return saveMaterial(spaceId, item, item.id)
  }

  app.get(base + '/materials', libraryAuth, (req, res) => {
    res.json(materials(req.user.id, req.params.spaceId))
  })
  function material(userId, spaceId, id) {
    space(userId, spaceId)
    const row = get('SELECT * FROM materials WHERE spaceId=? AND id=?', spaceId, id)
    return row && materialRecord(row)
  }
  app.get(base + '/materials/:id', libraryAuth, (req, res) => {
    const row = material(req.user.id, req.params.spaceId, req.params.id)
    check(row, '这份资料已移除', 404)
    res.json(row)
  })
  app.post(base + '/materials', libraryAuth, editor, (req, res) => {
    res.status(201).json(transaction(() => saveMaterial(req.params.spaceId, req.body)))
  })
  app.put(base + '/materials/:id', libraryAuth, editor, (req, res) => {
    res.json(transaction(() => saveMaterial(req.params.spaceId, req.body, req.params.id)))
  })
  app.delete(base + '/materials/:id', auth, editor, (req, res) => {
    const result = run(
      'DELETE FROM materials WHERE id=? AND spaceId=? AND revision=?',
      req.params.id,
      req.params.spaceId,
      Number(req.query.revision)
    )
    check(result.changes, '资料已更新或已删除，请刷新页面', 409)
    res.json({})
  })
  app.post(base + '/import', libraryAuth, editor, (req, res) => {
    const items = req.body?.items
    check(Array.isArray(items) && items.length && items.length <= 200, '每批需要 1–200 条资料')
    const saved = transaction(() =>
      items.map((item, index) => {
        try {
          return saveMaterial(req.params.spaceId, item)
        } catch (error) {
          error.message = `第 ${index + 1} 条资料 · ${error.message}`
          throw error
        }
      })
    )
    res.json({ items: saved })
  })

  function saveAsset(userId, spaceId, dataUrl) {
    space(userId, spaceId, true)
    return storeImage(spaceId, dataUrl)
  }

  function storeImage(spaceId, dataUrl) {
    const { bytes, mime } = imageData(dataUrl)
    const digest = hash(bytes)
    run('INSERT OR IGNORE INTO assets VALUES(?,?,?,?,?)', randomUUID(), spaceId, mime, digest, bytes)
    return '/api/assets/' + get('SELECT id FROM assets WHERE spaceId=? AND hash=?', spaceId, digest).id
  }

  function asset(userId, id, spaceId) {
    const row = get(
      'SELECT mime,bytes FROM assets JOIN members USING(spaceId) WHERE id=? AND userId=? AND (? IS NULL OR spaceId=?)',
      id,
      userId,
      spaceId ?? null,
      spaceId ?? null
    )
    check(row, '图片不存在或你没有访问权限', 404)
    return row
  }

  function assetData(userId, url, spaceId) {
    check(/^\/api\/assets\/[0-9a-f-]{36}$/.test(url), '图片路径有误')
    const { bytes, mime } = asset(userId, url.slice('/api/assets/'.length), spaceId)
    return 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64')
  }

  app.post(base + '/assets', libraryAuth, (req, res) => {
    res.status(201).json({ url: saveAsset(req.user.id, req.params.spaceId, req.body?.dataUrl) })
  })
  app.get('/api/assets/:id', libraryAuth, (req, res) => {
    const { mime, bytes } = asset(req.user.id, req.params.id, req.tokenSpaceId)
    res.type(mime).set('X-Content-Type-Options', 'nosniff').send(Buffer.from(bytes))
  })

  return {
    auth, space, spaces, material, materials, updateMaterial, transaction,
    validateQuestion, checkAssets, saveAsset, assetData, oauthSession,
  }
}
