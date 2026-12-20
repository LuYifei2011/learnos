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
  let tiers = [{ id: 'priority' }]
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
          visibility: 'list', slug: 'test-model', service_tiers: tiers, supported_reasoning_levels: levels.map(effort => ({ effort })),
        }] })
      case 'https://api.openai.com/v1/responses': {
        assert.equal(args.headers.Authorization, 'Bearer renewed')
        const { instructions, reasoning, service_tier } = JSON.parse(args.body)
        assert.equal(reasoning.effort, instructions === 'rapid' ? 'low' : 'high')
        assert.equal(service_tier, instructions === 'rapid' ? 'priority' : undefined)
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
  let cookie = authorized.headers.getSetCookie().find(value => value.startsWith('learnos_session=')).split(';')[0]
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
  const renewed = await authorizeAgain({ cookie })
  assert.equal(renewed.headers.get('location'), '/')
  cookie = renewed.headers.getSetCookie().findLast(value => value.startsWith('learnos_session=')).split(';')[0]
  assert.equal(await ask('score'), '50')
  assert.equal(catalogRequests, 3)
  const saveOptions = option => web(base + '/api/ai', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'chatgpt', planTaskOptions: { grading: option } }),
  })
  assert.equal((await saveOptions({ effort: 'max' })).status, 400)
  const option = { effort: 'low', speed: 'fast' }
  const status = await (await saveOptions(option)).json()
  assert.deepEqual(status.planTaskOptions, { grading: option })
  assert.deepEqual(status.taskOptions, {})
  const rapid = () => ai.ask(owner.id, { system: 'rapid', task: 'grading', prompt: 'grade' })
  assert.equal(await rapid(), '50')
  assert.equal(await ask('score'), '50')
  tiers = []
  await web(base + '/api/ai/models', { headers: { cookie } })
  await assert.rejects(rapid(), /快速模式/)
  assert.equal((await saveOptions(option)).status, 400)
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
    input: 2000, output: 200, total: 2200, priced: 2, usd: 0.0043, fastRequested: 0, fastConfirmed: 0, fastStandard: 0 })
  assert.equal(image.total, 1010)
  assert.equal(image.usd, 0.03005)
  const stats = await learner('/ai/performance')
  assert.equal(stats.length, 2)
  assert.equal(stats.find(r => r.task === 'image').firstCount, 0)
  assert.equal(stats.find(r => r.task === 'image').total, 1010)
  assert.equal(stats.find(r => r.task === 'other').cached, 1000)
  assert.equal(stats.find(r => r.task === 'other').missing, 1)
  const other = client()
  await other('/me')
  assert.deepEqual((await other('/ai/usage')).all, [])
  assert.deepEqual(await other('/ai/performance?period=all'), [])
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

test('task effort and speed are independent, validated, and survive partial saves', async t => {
  let ai
  const { client } = await setup(t, (...args) => (ai = initAI(...args)))
  const learner = client(), other = client()
  const { user } = await learner('/me')
  await other('/me')
  const save = patch => learner('/ai', { provider: 'key', ...patch })
  const taskOptions = {
    worksheet: { effort: 'low', speed: 'standard' }, grading: { effort: 'high', speed: 'fast' },
    cards: { effort: 'default', speed: '' },
  }
  await save({ key: 'test-key', model: 'gpt-6.2-sol', effort: 'medium', taskOptions })
  for (const bad of [null, [], { foo: {} }, { tutor: null }, { cards: { effort: 'none' } },
    { cards: { speed: 'max' } }, { lesson: { speed: true } }, { practice: { effort: [] } },
    { grading: { tier: 'fast' } }]) {
    await assert.rejects(save({ taskOptions: bad }), { status: 400 })
  }
  assert.deepEqual((await other('/ai')).taskOptions, {})
  assert.deepEqual((await save({})).taskOptions, taskOptions)
  assert.deepEqual((await learner('/ai')).planTaskOptions, {})
  await assert.rejects(save({ taskModels: { grading: 'gpt-4.1' } }), /综合批改/)
  const requests = []
  const returned = ['default', 'fast', 'priority', 'default', undefined, 'default', 'default', 'default']
  t.mock.method(globalThis, 'fetch', (_, opts) => {
    const { reasoning, service_tier } = JSON.parse(opts.body)
    requests.push([reasoning?.effort, service_tier])
    const response = { usage: { input_tokens: 100, output_tokens: 50 }, service_tier: returned.shift() }
    return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\n' +
      'data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n')
  })
  const ask = task => ai.ask(user.id, { task, deep: task === 'worksheet', prompt: 'test' })
  for (const task of ['worksheet', 'grading', 'grading', 'grading', 'grading', 'basicGrading', 'cards']) await ask(task)
  await save({ taskOptions: {} })
  await ask('worksheet')
  assert.deepEqual(requests, [
    ['low', 'default'], ['high', 'fast'], ['high', 'fast'], ['high', 'fast'], ['high', 'fast'],
    ['medium', undefined], [undefined, undefined], ['high', undefined],
  ])
  const [usage] = (await learner('/ai/usage')).today
  assert.equal(usage.fastRequested, 4)
  assert.equal(usage.fastConfirmed, 2)
  assert.equal(usage.fastStandard, 1)
  assert.equal(usage.priced, 5)
  const stats = await learner('/ai/performance?period=today')
  const grades = stats.filter(row => row.task === 'grading')
  assert.deepEqual(grades.map(r => r.actualTier).sort(), ['', 'default', 'fast', 'priority'])
  assert.ok(grades.every(r => r.effort === 'high' && r.tier === 'fast' && r.completed === 1))
  assert.deepEqual(stats.filter(r => r.task === 'worksheet').map(r => r.effort).sort(), ['high', 'low'])
  assert.equal(stats.find(r => r.task === 'cards').effort, '')
})

test('pre-upgrade settings and usage retain values with no task overrides or fast counts', async t => {
  const { client, db } = await setup(t, (app, db, dir, core) => {
    db.exec(`CREATE TABLE ai_settings (user_id TEXT PRIMARY KEY, provider TEXT, api_key TEXT, model TEXT,
      image_model TEXT, plan_model TEXT, effort TEXT, plan_effort TEXT, task_models TEXT, plan_task_models TEXT);
      CREATE TABLE ai_usage(user_id TEXT, day TEXT, provider TEXT, model TEXT, calls INTEGER, missing INTEGER,
        input INTEGER, output INTEGER, total INTEGER, priced INTEGER, nanodollars INTEGER,
        PRIMARY KEY(user_id, day, provider, model));
      INSERT INTO ai_usage VALUES('old','2026-12-01','key','old-model',3,0,100,50,150,0,0);
      INSERT INTO ai_settings(user_id,provider,model,task_models) VALUES('old','key','gpt-6.2-sol','{"lesson":"gpt-6.3-astra"}')`)
    return initAI(app, db, dir, core)
  })
  const row = db.prepare("SELECT * FROM ai_settings WHERE user_id='old'").get()
  assert.equal(row.task_options, null)
  assert.equal(row.plan_task_options, null)
  assert.equal(JSON.parse(row.task_models).lesson, 'gpt-6.3-astra')
  const usage = db.prepare("SELECT * FROM ai_usage WHERE user_id='old'").get()
  assert.equal(usage.total, 150)
  assert.equal(usage.fast_requested, 0)
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_task_usage').get().n, 0)
  const learner = client()
  await learner('/me')
  assert.deepEqual((await learner('/ai')).taskOptions, {})
})

test('the recommendation uses standard speed and sends independent settings for every learning task', async t => {
  const { aiTasks, recommendedModel, recommendedTasks, recommendedOptions } = await import('../shared/aiTasks.js')
  let ai
  const { client } = await setup(t, (...args) => (ai = initAI(...args)))
  const call = client()
  const { user } = await call('/me')
  await call('/ai', {
    provider: 'key', model: recommendedModel, effort: 'medium', key: 'testing-key',
    taskModels: recommendedTasks, taskOptions: recommendedOptions,
  })
  const requests = {}
  t.mock.method(globalThis, 'fetch', (_, opts) => {
    const { model, reasoning, service_tier, instructions } = JSON.parse(opts.body)
    requests[instructions] = [model, reasoning.effort, service_tier]
    return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: {"type":"response.completed"}\n\n')
  })
  for (const task of Object.keys(aiTasks)) await ai.ask(user.id, { task, system: task, prompt: 'test' })
  assert.equal(Object.keys(requests).length, 11)
  assert.ok(Object.values(requests).every(([, , tier]) => tier === 'default'))
  assert.deepEqual(requests.practice, ['gpt-6.2-sol', 'low', 'default'])
  assert.deepEqual(requests.cards, requests.practice)
  assert.deepEqual(requests.grading, ['gpt-6.2-sol', 'medium', 'default'])
  assert.deepEqual(requests.basicGrading, ['gpt-6.1-terra', 'low', 'default'])
  assert.deepEqual(requests.advanced, ['gpt-6.3-astra', 'medium', 'default'])
  assert.deepEqual(requests.worksheet, ['gpt-6.3-astra', 'high', 'default'])
  assert.deepEqual(requests.review, requests.worksheet)
})

test('performance aggregates completed text, separates interrupted requests and excludes payloads and old days', async t => {
  let ai
  const { client, db } = await setup(t, (...args) => (ai = initAI(...args)))
  const learner = client()
  const { user } = await learner('/me')
  await learner('/ai', { provider: 'key', key: 'test-key', model: 'gpt-6.2-sol' })
  const delta = text => ({ type: 'response.output_text.delta', delta: text })
  const completed = { type: 'response.completed', response: {
    model: 'gpt-6.2-sol-2026-12-01', reasoning: { effort: 'medium' }, service_tier: 'default',
    usage: { input_tokens: 40, output_tokens: 20, output_tokens_details: { reasoning_tokens: 7 } },
  } }
  const events = {
    ok: [delta(' '), delta('private result'), delta('!'), completed],
    truncated: [delta('partial')],
    failed: [{ type: 'response.failed', response: { service_tier: 'priority', usage: { total_tokens: 12 } } }],
    empty: [completed],
  }
  t.mock.method(globalThis, 'fetch', (_, options) => {
    const stream = events[JSON.parse(options.body).instructions]
    if (!stream) return new Response('', { status: 429 })
    return new Response(stream.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''))
  })
  const ask = system => ai.ask(user.id, { system, task: 'cards', prompt: 'private prompt' })
  for (let i = 0; i < 2; i++) assert.equal(await ask('ok'), 'private result!')
  for (const kind of ['truncated', 'empty', 'refused', 'failed']) await assert.rejects(ask(kind), { status: 502 })
  const query = period => learner('/ai/performance?period=' + period)
  const rows = await query('today')
  assert.equal(rows.length, 3)
  const reported = rows.find(row => row.actualTier === 'priority')
  assert.equal(reported.failed, 1)
  assert.equal(reported.total, 12)
  assert.equal(reported.missing, 1)
  const r = rows.find(row => row.completed)
  assert.equal(r.completed, 2)
  assert.equal(r.failed, 1)
  assert.equal(r.firstCount, 2)
  assert.ok(r.elapsedMs >= r.firstMs && r.firstMs >= 0)
  assert.equal(r.actualEffort, 'medium')
  assert.equal(r.effort, '')
  assert.equal(r.actualModel, completed.response.model)
  assert.equal(r.reasoning, 21)
  assert.equal(r.total, 180)
  const failures = rows.find(row => !row.actualTier)
  assert.equal(failures.failed, 2)
  assert.equal(failures.missing, 2)
  assert.equal(failures.firstCount, 0)
  assert.equal(failures.elapsedMs, 0)
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM ai_task_usage').all()), /private|partial|test-key/)
  await assert.rejects(query('year'), { status: 400 })
  db.prepare('UPDATE ai_task_usage SET day=?').run('2001-01-01')
  assert.deepEqual(await query('month'), [])
  await ask('ok')
  assert.equal((await query('today'))[0].completed, 1)
  assert.equal((await query('all')).find(r => r.completed).completed, 3)
  // Accounting errors cannot turn completed output into an additional paid call.
  db.exec('DROP TABLE ai_task_usage')
  const warn = t.mock.method(console, 'warn', () => {})
  assert.equal(await ask('ok'), 'private result!')
  assert.equal(warn.mock.callCount(), 1)
  assert.equal((await learner('/ai/usage')).today[0].calls, 5)
})
