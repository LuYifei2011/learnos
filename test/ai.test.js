import test from 'node:test'
import assert from 'node:assert/strict'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { initAI } from '../server/ai.js'
import { setup } from '../fixtures/server.js'

test('ChatGPT credentials are bound to the initiating session and rotating refresh tokens are used once', async t => {
  let ai
  const { base } = await setup(t, (...args) => {
    ai = initAI(...args)
    return ai
  })
  const previousOrigin = process.env.PUBLIC_URL
  delete process.env.PUBLIC_URL
  t.after(() => { if (previousOrigin !== undefined) process.env.PUBLIC_URL = previousOrigin })
  const web = fetch
  const issuer = 'https://auth.openai.com'
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  let nonce
  let renewals = 0
  let catalogRequests = 0
  let levels = ['low', 'high']
  t.mock.method(globalThis, 'fetch', async (url, args) => {
    switch (String(url)) {
      case issuer + '/.well-known/openid-configuration':
        return Response.json({
          issuer, jwks_uri: issuer + '/jwks',
          authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
        })
      case issuer + '/jwks':
        return Response.json({ keys: [await exportJWK(publicKey)] })
      case issuer + '/token': {
        if (args.body.get('grant_type') === 'refresh_token') {
          assert.equal(args.body.get('refresh_token'), 'first')
          renewals++
          return Response.json({ token_type: 'Bearer', access_token: 'renewed', refresh_token: 'second', expires_in: 3600 })
        }
        const idToken = await new SignJWT({ nonce }).setProtectedHeader({ alg: 'RS256' })
          .setSubject('student').setIssuedAt().setIssuer(issuer).setAudience('test-client')
          .setExpirationTime('5m').sign(privateKey)
        return Response.json({
          id_token: idToken, token_type: 'Bearer', scope: 'openid chatgpt.tokens.use.direct',
          ...(renewals
            ? { access_token: 'renewed', refresh_token: 'third', expires_in: 3600 }
            : { access_token: 'old', refresh_token: 'first', expires_in: 1 }),
        })
      }
      case 'https://api.openai.com/v1/models':
        catalogRequests++
        return Response.json({ models: [{
          visibility: 'list', slug: 'test-model', supported_reasoning_levels: levels.map(effort => ({ effort })),
        }] })
      case 'https://api.openai.com/v1/responses': {
        assert.equal(args.headers.Authorization, 'Bearer renewed')
        assert.equal(JSON.parse(args.body).reasoning.effort, 'high')
        const delta = 'data: {"type":"response.output_text.delta","delta":"50"}\n\n'
        const done = 'data: {"type":"response.completed","response":{"usage":{"total_tokens":40}}}\n\n'
        return new Response(JSON.parse(args.body).instructions === 'truncate' ? delta : delta + done)
      }
      default: throw new Error('Unexpected upstream request')
    }
  })

  async function guest() {
    const res = await web(base + '/api/me')
    return { cookie: res.headers.getSetCookie()[0].split(';')[0], id: (await res.json()).user.id }
  }
  const owner = await guest()
  const intruder = await guest()
  async function login({ cookie }) {
    const start = await web(base + '/api/ai/oauth', {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}',
    })
    const params = new URL((await start.json()).url).searchParams
    assert.equal(new URL(params.get('redirect_uri')).origin, base)
    nonce = params.get('nonce')
    const callback = params.get('redirect_uri') + '?code=test&client_id=test-client&state=' + params.get('state')
    return ({ cookie }) => web(callback, { redirect: 'manual', headers: { cookie } })
  }
  const complete = await login(owner)
  assert.match((await complete(intruder)).headers.get('location'), /oauth_error/)
  const authorized = await complete(owner)
  assert.equal(authorized.headers.get('location'), '/?oauth_plan=1')
  assert.match((await complete(owner)).headers.get('location'), /oauth_error/)
  assert.equal(ai.ready(intruder.id), false)
  const cookie = authorized.headers.getSetCookie().find(value => value.startsWith('learnos_session=')).split(';')[0]
  const update = await web(base + '/api/ai', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'chatgpt', planEffort: 'high' }),
  })
  assert.equal(update.status, 200)
  const ask = system => ai.ask(owner.id, { system, prompt: 'grade' })
  assert.deepEqual(await Promise.all([ask('score'), ask('score')]), ['50', '50'])
  assert.equal(renewals, 1)
  await assert.rejects(ask('truncate'), { status: 502 })
  const usage = await web(base + '/api/ai/usage', { headers: { cookie } })
  const [plan] = (await usage.json()).today
  assert.equal(plan.total, 80)
  assert.equal(plan.missing, 2)
  assert.equal(plan.priced, 0)
  assert.equal(catalogRequests, 1)
  // A settings refresh replaces the cached capabilities without silently lowering the effort.
  levels = ['low']
  const models = await web(base + '/api/ai/models', { headers: { cookie } })
  assert.deepEqual((await models.json())[0].efforts, ['low'])
  await assert.rejects(ask('score'), { status: 400 })
  assert.equal(catalogRequests, 2)
  // Authorization changed but the mock provider issues the same token again.
  levels.push('high')
  const authorizeAgain = await login({ cookie })
  assert.equal((await authorizeAgain({ cookie })).headers.get('location'), '/')
  assert.equal(await ask('score'), '50')
  assert.equal(catalogRequests, 3)
})

test('reasoning settings follow the learning model and omit overrides on a model change', async t => {
  let ai
  const { client } = await setup(t, (...args) => {
    ai = initAI(...args)
    return ai
  })
  const learner = client()
  const { user } = await learner('/me')
  const requests = []
  t.mock.method(globalThis, 'fetch', (url, options) => {
    requests.push(JSON.parse(options.body))
    return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n')
  })
  const save = settings => learner('/ai', { provider: 'key', ...settings })
  const ask = () => ai.ask(user.id, { prompt: 'test' })
  await save({ key: 'test-key', model: 'gpt-6.2-sol', effort: 'high' })
  await assert.rejects(save({ effort: 'none' }), { status: 400 })
  await ask()
  assert.deepEqual(requests[0].reasoning, { effort: 'high' })
  await save({ model: 'gpt-4.1' })
  await ask()
  assert.equal(requests[1].model, 'gpt-4.1')
  assert.equal('reasoning' in requests[1], false)
  await save({ model: 'gpt-6.2-sol', effort: 'low' })
  await ai.ask(user.id, { prompt: 'plan', deep: true })
  await ask()
  assert.deepEqual(requests.slice(2).map(r => r.reasoning.effort), ['high', 'low'])
  const removed = await learner('/ai', { removeKey: true, model: 'gpt-4.1' })
  assert.equal(removed.hasKey, false)
  assert.equal(removed.model, 'gpt-6.2-sol')
  assert.equal(removed.effort, 'low')
})

test('Mac loopback consent enables only the same NAS account on another device', async t => {
  const { createRelay } = await import('../scripts/authorize-nas.mjs')
  const { once } = await import('node:events')
  const { base, client } = await setup(t, initAI)
  const old = process.env.LEARNOS_SELF_HOSTED_ORIGIN
  process.env.LEARNOS_SELF_HOSTED_ORIGIN = base
  t.after(() => {
    if (old === undefined) delete process.env.LEARNOS_SELF_HOSTED_ORIGIN
    else process.env.LEARNOS_SELF_HOSTED_ORIGIN = old
  })
  const web = fetch
  const relay = await createRelay(base)
  relay.listen(0, '127.0.0.1')
  await once(relay, 'listening')
  t.after(() => relay.close())
  const macRelay = url => {
    const target = new URL(url)
    target.port = String(relay.address().port)
    return web(target, { redirect: 'manual' })
  }
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const issuer = 'https://auth.openai.com'
  let params
  let trades = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === issuer + '/.well-known/openid-configuration') return Response.json({
      issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks',
    })
    if (String(url) === issuer + '/jwks') return Response.json({ keys: [await exportJWK(publicKey)] })
    assert.equal(url, issuer + '/token')
    assert.equal(options.body.get('redirect_uri'), params.get('redirect_uri'))
    assert.equal(options.body.get('code'), 'test-consent')
    const { createHash } = await import('node:crypto')
    assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), params.get('code_challenge'))
    trades++
    const id_token = await new SignJWT({ nonce: params.get('nonce') }).setProtectedHeader({ alg: 'RS256' })
      .setSubject('student').setIssuedAt().setIssuer(issuer).setAudience('nas-client').setExpirationTime('5m').sign(privateKey)
    return Response.json({ id_token, token_type: 'Bearer', scope: 'chatgpt.tokens.use.direct',
      access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 })
  })
  const guest = client()
  await guest('/me')
  await assert.rejects(guest('/ai/oauth', {}), { status: 403 })
  const login = { username: 'learner', password: 'test-test-password' }
  const registration = await web(base + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(login) })
  const cookie = registration.headers.getSetCookie().find(c => c.startsWith('learnos_session=')).split(';')[0]
  const ipad = client()
  await ipad('/login', login)
  const start = await web(base + '/api/ai/oauth', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' })
  const viaMac = (await start.json()).url
  assert.equal(new URL(viaMac).origin, 'http://127.0.0.1:14635')
  const next = (await macRelay(viaMac)).headers.get('location')
  assert.equal(new URL(next).origin, base)
  const navigate = (url, cookie = '') => web(url, { headers: { cookie }, redirect: 'manual' })
  const upstream = await navigate(next, cookie)
  params = new URL(upstream.headers.get('location')).searchParams
  assert.equal(params.get('redirect_uri'), 'http://127.0.0.1:14635/api/ai/oauth/callback')
  const callback = new URL(params.get('redirect_uri'))
  callback.search = new URLSearchParams({ state: params.get('state'), code: 'test-consent', client_id: 'nas-client' })
  const back = (await macRelay(callback)).headers.get('location')
  assert.equal(new URL(back).origin, base)
  assert(!back.includes('test-consent'))
  assert.match((await navigate(back)).headers.get('location'), /oauth_error/)
  assert.equal((await navigate(back, cookie)).headers.get('location'), '/?oauth_plan=1')
  assert.match((await navigate(back, cookie)).headers.get('location'), /oauth_error/)
  assert.equal(trades, 1)
  assert.equal((await ipad('/ai')).provider, 'chatgpt')
  assert.equal((await ipad('/ai')).plan, true)
  assert.equal((await guest('/ai')).plan, false)
  await ipad('/ai/disconnect', {})
  assert.equal((await ipad('/ai')).plan, false)
})

test('usage separates accounts and estimates cached text and image calls without pricing missing usage', async t => {
  let ai
  const { client } = await setup(t, (...args) => (ai = initAI(...args)))
  const learner = client()
  const { user, spaces } = await learner('/me')
  await learner('/ai', { provider: 'key', key: 'test-key', model: 'gpt-6.2-sol', imageModel: 'gpt-image-2.5-flare' })
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url.endsWith('/images/generations')) return Response.json({
      data: [{ b64_json: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }],
      usage: { input_tokens: 10, output_tokens: 1000 },
    })
    const usage = JSON.parse(options.body).instructions === 'missing' ? undefined : {
      input_tokens: 1000, output_tokens: 100, total_tokens: 1100,
      input_tokens_details: { cached_tokens: 500, cache_write_tokens: 200 },
    }
    return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\n' +
      'data: ' + JSON.stringify({ type: 'response.completed', response: { usage } }) + '\n\n')
  })
  await Promise.all(['one', 'two', 'missing'].map(system => ai.ask(user.id, { system, prompt: 'test' })))
  await learner('/ai/image', { spaceId: spaces[0].id, prompt: 'test' })
  const [text, image] = (await learner('/ai/usage')).all
  assert.deepEqual(text, { provider: 'key', model: 'gpt-6.2-sol', calls: 3, missing: 1,
    input: 2000, output: 200, total: 2200, priced: 2, usd: 0.0043 })
  assert.equal(image.total, 1010)
  assert.equal(image.usd, 0.03005)
  const other = client()
  await other('/me')
  assert.deepEqual((await other('/ai/usage')).all, [])
})

test('per-task routes are account scoped, survive legacy saves and use the selected model capabilities', async t => {
  let ai
  const { client } = await setup(t, (...args) => (ai = initAI(...args)))
  const learner = client(), other = client()
  const { user } = await learner('/me')
  await other('/me')
  const saved = { advanced: 'gpt-6.3-astra', grading: 'gpt-4.1' }
  await learner('/ai', { provider: 'key', model: 'gpt-6.2-sol', key: 'testing-key', effort: 'medium', taskModels: saved })
  assert.deepEqual((await other('/ai')).taskModels, {})
  await assert.rejects(learner('/ai', { provider: 'key', taskModels: { unsupported: 'x' } }), { status: 400 })
  await assert.rejects(learner('/ai', { provider: 'key', taskModels: { lesson: 'not a model' } }), { status: 400 })
  assert.deepEqual((await learner('/ai', { provider: 'key' })).taskModels, saved)
  const requests = []
  t.mock.method(globalThis, 'fetch', (_, options) => {
    const { model, reasoning } = JSON.parse(options.body)
    requests.push([model, reasoning?.effort])
    return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed"}\n\n')
  })
  for (const task of ['practice', 'advanced', 'basicGrading']) await ai.ask(user.id, { task, prompt: 'test' })
  await learner('/ai', { provider: 'key', taskModels: {} })
  await ai.ask(user.id, { task: 'advanced', prompt: 'test' })
  assert.deepEqual(requests, [
    ['gpt-6.2-sol', 'medium'], ['gpt-6.3-astra', 'medium'], ['gpt-4.1', undefined], ['gpt-6.2-sol', 'medium'],
  ])
})
