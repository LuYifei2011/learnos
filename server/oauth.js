import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { compactDecrypt, createRemoteJWKSet, exportJWK, generateKeyPair, jwtVerify } from 'jose'

import { callbackPath as callback, continuePath, relayKeyPath, relayOrigin } from '../shared/selfHostedOAuth.js'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const direct = 'chatgpt.tokens.use.direct'
const initialClient = 'dynamic_agent_client'
const random = () => randomBytes(32).toString('base64url')
const sha256 = (value) => createHash('sha256').update(value).digest('base64url')
const owner = (row) => `oauth:${row.user_id}:${row.client}:${row.subject}`
const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const session = (req) =>
  sha256(
    (req.headers.cookie || '')
      .split(';')
      .map((x) => x.trim())
      .filter((x) => /^learnos_(session|guest)=/.test(x))
      .sort()
      .join(';')
  )

function origin(req) {
  if (process.env.PUBLIC_URL) return new URL(process.env.PUBLIC_URL).origin
  if (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.get('host'))) {
    return new URL(`${req.protocol}://${req.get('host')}`).origin
  }
}

function mode(req) {
  const nas = process.env.LEARNOS_SELF_HOSTED_ORIGIN
  if (nas && req.get('host') === new URL(nas).host) return 'self-hosted'
  if (process.env.OPENAI_CLIENT_ID && process.env.PUBLIC_URL) return 'website'
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin(req))) return 'local'
  return 'unavailable'
}

async function discover() {
  const response = await fetch(issuer + '/.well-known/openid-configuration', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()
  if (!response.ok || data.issuer !== issuer) throw new Error()
  for (const field of ['authorization_endpoint', 'token_endpoint', 'jwks_uri', 'revocation_endpoint']) {
    if (field === 'revocation_endpoint' && !data[field]) continue
    if (new URL(data[field]).origin !== issuer) throw new Error()
  }
  return { ...data, jwks: createRemoteJWKSet(new URL(data.jwks_uri)) }
}

async function grant(endpoint, fields, secret) {
  const headers = {}
  if (secret) {
    const encode = (text) => new URLSearchParams({ v: text }).toString().slice(2)
    headers.Authorization =
      'Basic ' + Buffer.from(encode(fields.client_id) + ':' + encode(secret)).toString('base64')
  }
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw fail('无法连接 OpenAI 授权服务，请稍后重试。', 502)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const code = data?.error?.code ?? data?.error
    if (
      /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/.test(code)
    ) {
      throw Object.assign(fail('授权已过期，请重新登录 ChatGPT。', 422), { revoked: true })
    }
    throw fail(`OpenAI 未能完成授权（${response.status}），请检查授权设置。`, 502)
  }
  return data
}

function credentials(data, previous) {
  const scope = data.scope ?? previous?.scope ?? ''
  if (!scope.split(' ').includes(direct)) return null
  if (!data.access_token || !(data.expires_in > 0) || data.token_type?.toLowerCase() !== 'bearer') {
    throw fail('未收到有效的 ChatGPT 套餐授权。', 502)
  }
  return {
    access: data.access_token,
    refresh: data.refresh_token ?? previous?.refresh,
    expires: Date.now() + data.expires_in * 1000,
    scope,
    identity: previous?.identity ?? data.id_token,
  }
}

async function revoke(url, row, tokens) {
  if (!url || !tokens.refresh) return false
  const body = new URLSearchParams({
    client_id: row.client,
    token: tokens.refresh,
    token_type_hint: 'refresh_token',
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 500))
    const result = await fetch(url, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
    }).catch(() => null)
    if (result && result.status < 500) return result.status === 200
  }
  return false
}

export function initOAuth(app, db, core, secrets) {
  db.exec(`CREATE TABLE IF NOT EXISTS openai_accounts (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    client TEXT NOT NULL, subject TEXT NOT NULL, email TEXT, tokens TEXT, welcomed INTEGER,
    UNIQUE(client, subject)
  );
  CREATE TABLE IF NOT EXISTS openai_host (id TEXT NOT NULL)`)
  db.prepare('INSERT INTO openai_host SELECT ? WHERE NOT EXISTS (SELECT 1 FROM openai_host)').run(
    'urn:uuid:' + randomUUID()
  )
  const hostId = db.prepare('SELECT id FROM openai_host').get().id
  const account = (id) => db.prepare('SELECT * FROM openai_accounts WHERE user_id=?').get(id)
  const enabled = (id) => Boolean(account(id)?.tokens)
  const pending = new Map()
  const renewing = new Map()
  let discovery
  function metadata() {
    discovery ??= discover().catch(() => {
      discovery = null
      throw fail('无法读取 OpenAI 登录配置，请检查网络。', 502)
    })
    return discovery
  }

  let relayKeys
  app.get(relayKeyPath, async (req, res) => {
    if (mode(req) !== 'self-hosted') throw fail('此地址未启用自托管授权。', 404)
    relayKeys ??= generateKeyPair('RSA-OAEP-256', { modulusLength: 2048, extractable: true })
    res.json(await exportJWK((await relayKeys).publicKey))
  })

  app.get(continuePath, core.auth, (req, res) => {
    const tx = pending.get(req.query.state)
    if (!tx?.hosted || mode(req) !== 'self-hosted' || tx.userId !== req.user.id ||
        tx.session !== session(req) || tx.expires < Date.now()) throw fail('请从当前 NAS 账号重新授权。')
    res.set('Referrer-Policy', 'no-referrer').redirect(tx.authorizeUrl)
  })

  function status(req) {
    const row = account(req.user.id)
    const recent = /(?:^|;\s*)learnos_recent=([a-f0-9-]{36})/.exec(req.headers.cookie || '')?.[1]
    const saved = req.user.guest && recent && db.prepare('SELECT username FROM users WHERE id=?').get(recent)
    return {
      oauth: mode(req),
      linked: Boolean(row),
      email: row?.email,
      plan: Boolean(row?.tokens),
      recent: saved?.username ?? '',
    }
  }

  app.post('/api/ai/oauth', core.auth, async (req, res) => {
    const hosted = mode(req) === 'self-hosted'
    if (hosted && (req.user.guest || !db.prepare('SELECT password IS NOT NULL AS ready FROM users WHERE id=?').get(req.user.id)?.ready))
      throw fail('请先为 LearnOS 账号设置用户名和密码，以便在 iPad 登录。', 403)
    const local = hosted || mode(req) === 'local'
    if (mode(req) === 'unavailable') throw fail('本机请使用 127.0.0.1。网站登录需要管理员配置 OpenAI 客户端。')
    const { username } = req.body
    let row = account(req.user.id)
    if (local && req.user.guest && username) {
      row = db
        .prepare(
          `SELECT a.* FROM openai_accounts a JOIN users u ON u.id=a.user_id
        WHERE u.username=?`
        )
        .get(String(username).normalize('NFKC').toLowerCase())
      if (!row) throw fail('请检查已关联 ChatGPT 的 LearnOS 用户名。')
    }
    const info = await metadata()
    const state = random()
    const nonce = random()
    const verifier = random()
    const client = local ? (row?.client ?? initialClient) : process.env.OPENAI_CLIENT_ID
    const returnOrigin = hosted ? relayOrigin : origin(req)
    const redirect = (local ? returnOrigin.replace('localhost', '127.0.0.1') : returnOrigin) + callback
    const params = new URLSearchParams({
      client_id: client,
      response_type: 'code',
      redirect_uri: redirect,
      state,
      nonce,
      code_challenge: sha256(verifier),
      code_challenge_method: 'S256',
      scope: 'openid profile email' + (local ? ' offline_access resource.invoke ' + direct : ''),
    })
    if (local) {
      params.set('resource', resource)
      params.set('ext_agent_host_id', hostId)
      if (!row) params.set('agent_name_hint', 'LearnOS')
      if (row && !req.user.guest) {
        if (row.email) params.set('login_hint', row.email)
        if (row.tokens && !hosted) params.set('id_token_hint', secrets.open(owner(row), row.tokens).identity)
        else if (!row.tokens) params.set('prompt', 'consent')
      }
    }
    for (const [key, item] of pending) if (item.expires < Date.now()) pending.delete(key)
    if (pending.size >= 1000) throw fail('等待登录的请求过多，请稍后再试。', 429)
    const authorizeUrl = info.authorization_endpoint + '?' + params
    pending.set(state, {
      hosted,
      authorizeUrl: hosted ? authorizeUrl : undefined,
      client,
      local,
      verifier,
      nonce,
      redirect,
      returnOrigin,
      subject: row?.subject,
      userId: req.user.id,
      linkedId: row?.user_id,
      session: session(req),
      expires: Date.now() + 600000,
    })
    res.json({ url: hosted ? relayOrigin + '/start?state=' + state : authorizeUrl })
  })

  // The OSS registration is bound to both a user and a workspace. Never match by email.
  function signIn(req, res, client, claims, tokens) {
    const previous = db
      .prepare('SELECT * FROM openai_accounts WHERE client=? AND subject=?')
      .get(client, claims.sub)
    if (!req.user.guest && previous && previous.user_id !== req.user.id)
      throw fail('该 ChatGPT 账号已关联其他用户。')
    const id = previous?.user_id ?? req.user.id
    if (!previous && account(id)) throw fail('请先解除原 ChatGPT 账号关联。')
    const welcome = Boolean(tokens && !previous?.welcomed)
    const encrypted = tokens && secrets.seal(owner({ user_id: id, client, subject: claims.sub }), tokens)
    db.prepare(
      `INSERT INTO openai_accounts VALUES(?,?,?,?,?,?) ON CONFLICT(user_id)
      DO UPDATE SET email=excluded.email,tokens=excluded.tokens,welcomed=excluded.welcomed`
    ).run(id, client, claims.sub, claims.email ?? '', encrypted, Number(welcome || !!previous?.welcomed))
    if (tokens && (welcome || !req.user.guest)) {
      db.prepare(
        `INSERT INTO ai_settings(user_id,provider) VALUES(?,'chatgpt')
        ON CONFLICT(user_id) DO UPDATE SET provider='chatgpt'`
      ).run(id)
    }
    core.oauthSession(req, res, previous || !req.user.guest ? id : undefined, claims.name)
    res.cookie('learnos_recent', id, {
      path: '/api',
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure || origin(req)?.startsWith('https:'),
      maxAge: 365 * 86400000,
    })
    return welcome
  }

  app.get(callback, async (req, res) => {
    res.set('Referrer-Policy', 'no-referrer')
    let state
    let claimed = false
    try {
      let fields = req.query
      const sealed = typeof fields.response === 'string'
      if (sealed) {
        if (!relayKeys || mode(req) !== 'self-hosted') throw fail('请重启 Mac 授权助手并重试。')
        const { plaintext } = await compactDecrypt(fields.response, (await relayKeys).privateKey, {
          keyManagementAlgorithms: ['RSA-OAEP-256'], contentEncryptionAlgorithms: ['A256GCM'],
        })
        fields = JSON.parse(new TextDecoder().decode(plaintext))
      }
      state = fields.state
      const tx = pending.get(state)
      if (!tx || tx.hosted !== sealed || tx.claimed || tx.expires < Date.now()) throw fail('登录请求已失效，请重试。')
      if (tx.local && tx.returnOrigin.includes('localhost') && req.hostname === '127.0.0.1') {
        // Restore the original localhost cookie scope without forwarding the code in the URL.
        tx.result ??= req.query
        return res.redirect(tx.returnOrigin + callback + '?state=' + state)
      }
      if (tx.session !== session(req)) throw fail('浏览器登录会话已改变，请重试。')
      tx.claimed = true
      claimed = true
      const query = tx.result ?? fields
      if (query.error || typeof query.code !== 'string') throw fail('ChatGPT 登录已取消或授权被拒绝。')
      const client = query.client_id ?? tx.client
      if (
        typeof client !== 'string' ||
        !client ||
        client === initialClient ||
        (tx.client !== initialClient && tx.client !== client)
      )
        throw fail('授权客户端不匹配。')
      const info = await metadata()
      const data = await grant(
        info.token_endpoint,
        {
          grant_type: 'authorization_code',
          client_id: client,
          code: query.code,
          code_verifier: tx.verifier,
          redirect_uri: tx.redirect,
          ...(tx.local && { resource }),
        },
        !tx.local && process.env.OPENAI_CLIENT_SECRET
      )
      const { payload } = await jwtVerify(data.id_token, info.jwks, {
        issuer,
        audience: client,
        algorithms: ['RS256'],
        requiredClaims: ['iat', 'sub', 'exp'],
        clockTolerance: 5,
      })
      if (
        payload.nonce !== tx.nonce ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        (tx.subject && tx.subject !== payload.sub) ||
        (payload.azp && payload.azp !== client)
      ) {
        throw fail('ChatGPT 账号或授权信息与此次请求不匹配。')
      }
      core.auth(req, res, () => {})
      if (tx.userId !== req.user.id || !pending.has(state)) throw fail('账号关联已变更，请重试。')
      db.exec('BEGIN IMMEDIATE')
      let welcome
      try {
        const tokens = tx.local ? credentials(data) : null
        if (tx.hosted && (!tokens?.refresh || !tokens.access)) throw fail('未取得可续期的套餐授权，请在 OpenAI 授权页允许使用套餐额度。')
        welcome = signIn(req, res, client, payload, tokens)
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
      res.redirect(welcome ? '/?oauth_plan=1' : '/')
    } catch (err) {
      const message = err.status ? err.message : '无法验证 ChatGPT 登录，请检查网络和账号后重试。'
      res.redirect('/?oauth_error=' + encodeURIComponent(message))
    } finally {
      if (claimed) pending.delete(state)
    }
  })

  function replace(row, tokens) {
    const result = db
      .prepare('UPDATE openai_accounts SET tokens=? WHERE user_id=? AND tokens=?')
      .run(tokens && secrets.seal(owner(row), tokens), row.user_id, row.tokens)
    if (!result.changes) throw fail('授权状态已更改，请重试。', 409)
  }

  async function refresh(row, old) {
    if (!old.refresh) {
      replace(row, null)
      throw fail('请重新授权 ChatGPT。', 422)
    }
    const info = await metadata()
    try {
      const data = await grant(info.token_endpoint, {
        grant_type: 'refresh_token',
        client_id: row.client,
        refresh_token: old.refresh,
        resource,
      })
      const next = credentials(data, old)
      replace(row, next)
      if (!next) throw fail('请重新授权 ChatGPT 套餐用量。', 422)
      return next.access
    } catch (err) {
      if (err.revoked) replace(row, null)
      throw err
    }
  }

  function token(id) {
    const row = account(id)
    if (!row?.tokens) throw fail('请在 AI 设置中授权使用 ChatGPT 套餐额度。', 422)
    const saved = secrets.open(owner(row), row.tokens)
    if (saved.expires > Date.now() + 30000) return saved.access
    if (!renewing.has(id))
      renewing.set(
        id,
        refresh(row, saved).finally(() => renewing.delete(id))
      )
    return renewing.get(id)
  }

  app.post('/api/ai/disconnect', core.auth, async (req, res) => {
    const id = req.user.id
    if (req.body.unlink && !db.prepare('SELECT password FROM users WHERE id=?').get(id)?.password) {
      throw fail('请先设置密码，再解除登录关联。')
    }
    if (renewing.has(id)) await renewing.get(id).catch(() => {})
    for (const [state, tx] of pending) {
      if (tx.userId === id || tx.linkedId === id) pending.delete(state)
    }
    const row = account(id)
    if (req.body.unlink) {
      db.prepare('DELETE FROM openai_accounts WHERE user_id=?').run(id)
      db.prepare('UPDATE ai_settings SET plan_model=NULL, plan_effort=NULL, plan_task_models=NULL, plan_task_options=NULL WHERE user_id=?').run(id)
      res.clearCookie('learnos_recent', { path: '/api' })
    } else if (row?.tokens) replace(row, null)
    let revoked = true
    if (row?.tokens) {
      try {
        revoked = await revoke((await metadata()).revocation_endpoint, row, secrets.open(owner(row), row.tokens))
      } catch {
        revoked = false
      }
    }
    res.json({ revoked })
  })
  return { status, enabled, token }
}
