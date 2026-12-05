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
        const done = 'data: {"type":"response.completed"}\n\n'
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
