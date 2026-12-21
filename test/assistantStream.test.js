import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { replyStream } from '../server/assistantStream.js'
import { api } from '../src/api.js'

test('preview decodes fragmented escapes and filters local paths before exposing any part of an ID', () => {
  const allowed = '/api/assets/' + 'a'.repeat(36)
  const hidden = '/api/attachments/' + 'b'.repeat(36)
  const reply = '中文\n"引号" 😄 $\\frac{1}{2}$ ' + allowed + ' ' + hidden + '。'
  const json = JSON.stringify({ reply, citations: ['hidden'], practice: { reply: 'nested' } })
    .replace('中文', '\\u4e2d文').replace('😄', '\\ud83d\\ude04')
  for (const size of [1, 2, 7, json.length]) {
    const pieces = []
    const push = replyStream([allowed], text => pieces.push(text))
    for (let i = 0; i < json.length; i += size) push(json.slice(i, i + size))
    assert.ok(pieces.every(part => part.isWellFormed()))
    assert.equal(pieces.join(''), reply.replace(hidden, ''))
  }
  const ignore = replyStream([], () => assert.fail('unexpected tool output'))
  ignore('{"studyQuery":{"reply":"nested"},"reply":"fallback"}')
})

async function assistant(t, ask, upstream) {
  const { base, db } = await setup(t, ask && (() => ({ ask })))
  const me = await fetch(base + '/api/me')
  const cookie = me.headers.getSetCookie()[0].split(';')[0]
  const space = (await me.json()).spaces[0].id
  const request = fetch
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (url.startsWith('/api/')) return request(base + url, { ...options, headers: { ...options.headers, cookie } })
    assert.equal(url, 'https://api.openai.com/v1/responses')
    return upstream(JSON.parse(options.body))
  })
  const path = '/assistant/' + space
  const send = (update, body = {}) => api(path, { requestId: 'one', message: '解释一下', ...body }, 'POST', update)
  return { db, send, path, space }
}

test('a preview reaches the client before completion and retry returns the single committed turn', { timeout: 5000 }, async t => {
  const first = Promise.withResolvers(), finish = Promise.withResolvers()
  let calls = 0
  const { db, send, path } = await assistant(t, undefined, body => {
    assert.equal(body.stream, true)
    calls++
    return new Response(new ReadableStream({
      async start(controller) {
        const event = data => controller.enqueue(Buffer.from('data: ' + JSON.stringify(data) + '\n\n'))
        event({ type: 'response.output_text.delta', delta: '{"reply":"第一段' })
        await finish.promise
        event({ type: 'response.output_text.delta',
          delta: '\\n第二段","citations":["invalid"],"practice":{"request":"加法","count":2}}' })
        event({ type: 'response.completed', response: {} })
        controller.close()
      },
    }))
  })
  await api('/ai', { provider: 'key', key: 'test-key' })
  const previews = []
  const result = send(({ reply }) => {
    previews.push(reply)
    first.resolve(reply)
  })
  try {
    assert.equal(await first.promise, '第一段')
    assert.equal(db.prepare('SELECT count(*) AS n FROM turns').get().n, 0)
    await assert.rejects(send(() => {}), { status: 409 })
  } finally {
    finish.resolve()
  }
  const detail = await result
  assert.deepEqual(previews, ['第一段', '第一段\n第二段'])
  assert.equal(detail.pairs[0].practice.count, 2)
  assert.deepEqual(detail.pairs[0].citations, [])
  assert.deepEqual(await api(path + '/' + detail.id), detail)
  assert.deepEqual(await send(() => assert.fail()), detail)
  assert.equal(calls, 1)
})

test('lookup phases separate provisional text from the final answer and keep tool fields private', async t => {
  const rounds = [
    { studyQuery: { kind: 'mistakes' }, reply: '备用' },
    { reply: '还需查资料', searchQueries: ['瑞利散射'] },
    { reply: '短波长的光散射更强。' },
  ]
  const { send, space } = await assistant(t, (_, { onDelta }) => {
    const json = JSON.stringify(rounds.shift())
    onDelta(json)
    return json
  })
  await api('/spaces/' + space + '/materials', { title: '瑞利散射', body: '散射现象' })
  const events = []
  const detail = await send(({ lookup, reply }) => events.push(lookup || reply), { scope: 'space', search: true })
  assert.deepEqual(events, ['study', '还需查资料', 'search', '短波长的光散射更强。'])
  assert.deepEqual(detail.pairs.map(p => p.reply), ['短波长的光散射更强。'])
})

test('invalid math or truncated JSON after a preview cannot commit a turn or block retry', async t => {
  const responses = [JSON.stringify({ reply: '$\\notAFormula{x}$' }), '{"reply":"未完成', '{"reply":"完成"}']
  const { send, path } = await assistant(t, (_, { onDelta }) => {
    const json = responses.shift()
    onDelta(json)
    return json
  })
  const previews = []
  for (let i = 0; i < 2; i++) {
    await assert.rejects(send(({ reply }) => previews.push(reply)), { status: 502 })
    assert.deepEqual(await api(path), [])
  }
  assert.equal(previews.length, 2)
  assert.equal((await send(() => {})).pairs[0].reply, '完成')
})

test('client handles split UTF-8 and requires a completion event even after valid deltas', async t => {
  const bytes = new TextEncoder().encode('{"delta":"你好"}\n{"delta":"！"}\n')
  t.mock.method(globalThis, 'fetch', () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  }), { headers: { 'content-type': 'application/x-ndjson' } }))
  const previews = []
  await assert.rejects(api('/assistant/test', {}, 'POST', ({ reply }) => previews.push(reply)), /传输中断/)
  assert.deepEqual(previews, ['你好', '你好！'])
})
