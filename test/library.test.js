import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

test('registration preserves private guest work and invalidates the guest credential', async t => {
  const { base, client } = await setup(t)
  const guest = await fetch(base + '/api/me')
  const { user, spaces } = await guest.json()
  const headers = { cookie: guest.headers.getSetCookie()[0].split(';')[0], 'content-type': 'application/json' }
  const path = '/spaces/' + spaces[0].id + '/materials'
  const post = (url, body) => fetch(base + '/api' + url, { method: 'POST', headers, body: JSON.stringify(body) })
  const work = await (await post(path, { title: '个人笔记', body: '今天的复习' })).json()
  const credentials = { username: '学习者', password: 'local-pass' }
  const registration = await post('/register', credentials)
  assert.equal((await registration.json()).user.id, user.id)
  assert.equal((await fetch(base + '/api' + path, { headers })).status, 401)
  const device = client()
  await assert.rejects(device('/login', { ...credentials, password: 'wrong-pass' }), { status: 401 })
  await device('/login', credentials)
  assert.deepEqual(await device(path), [work])
})

test('space roles and token scope govern assets and imports, including after member removal', async t => {
  const { client } = await setup(t)
  const owner = client(), viewer = client(), editor = client()
  const register = (call, username) => call('/register', { username, password: 'local-pass' })
  await register(owner, 'teacher')
  await register(viewer, 'student')
  const { user, spaces } = await register(editor, 'assistant')
  assert.deepEqual(await editor('/spaces/' + spaces[0].id + '/materials'), [])
  const shared = await owner('/spaces', { name: '班级资料' })
  const base = '/spaces/' + shared.id
  await assert.rejects(editor(base + '/materials'), { status: 404 })
  const invitation = await owner(base + '/invite', { role: 'viewer' })
  await viewer('/join', invitation)
  await assert.rejects(editor('/join', invitation), { status: 404 })
  await editor('/join', await owner(base + '/invite', { role: 'editor' }))
  await assert.rejects(viewer(base + '/materials', { title: '试题' }), { status: 403 })
  const { token } = await editor(base + '/tokens', { name: '整理资料' })
  const bot = client(token)
  await assert.rejects(bot('/spaces/' + spaces[0].id + '/materials'), { status: 403 })
  await assert.rejects(bot(base + '/members'), { status: 403 })
  const dataUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  const { url } = await bot(base + '/assets', { dataUrl })
  const question = { mode: 'text', kind: '读图题', prompt: '说明图意', blocks: [{ type: 'image', url: dataUrl }] }
  const imported = await bot(base + '/import', { items: [{ title: '图与题', question }] })
  assert.equal(imported.items[0].question.blocks[0].url, url)
  const path = url.slice('/api'.length)
  assert.ok((await viewer(path)).byteLength > 0)
  await owner(base + '/members/' + user.id, undefined, 'DELETE')
  await assert.rejects(editor(path), { status: 404 })
  await assert.rejects(bot(base + '/import', { items: [{ title: '试题' }] }), { status: 401 })
})

test('external identifiers make batch imports retryable, with rollback on a stale revision', async t => {
  const { client } = await setup(t)
  const account = client()
  await account('/register', { username: 'teacher', password: 'local-pass' })
  const base = '/spaces/' + (await account('/spaces', { name: '资料' })).id
  const grant = await account(base + '/tokens', { name: '同步' })
  const bot = client(grant.token)
  const upload = (...items) => bot(base + '/import', { items })
  const item = { title: '校外记录', type: '观察日志', externalId: 'trip.2', meta: { 工具: ['纸笔'] } }
  const { items: [saved] } = await upload(item)
  await upload(item)
  await upload({ ...saved, title: '课后修订' })
  await assert.rejects(upload({ title: '草稿' }, { ...saved, title: '旧修订' }), { status: 409 })
  const materials = await account(base + '/materials')
  assert.equal(materials.length, 1)
  assert.equal(materials[0].title, '课后修订')
  assert.deepEqual(materials[0].meta, { 工具: ['纸笔'] })
  await account(base + '/tokens/' + grant.id, undefined, 'DELETE')
  await assert.rejects(upload(item), { status: 401 })
})

test('bundled Markdown images share an asset across text and table cells while examples stay literal', async t => {
  const { client } = await setup(t)
  const call = client()
  const base = '/spaces/' + (await call('/me')).spaces[0].id
  const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  const { url } = await call(base + '/assets', { dataUrl: gif })
  const example = `\`![示例](${gif})\`\n\n~~~md\n![图](${gif})\n~~~`
  const table = src => '~~~table\n' + JSON.stringify({
    rows: [[{ text: `$x$\n![图](${src})`, colSpan: 2 }], ['现象', '可见光路']],
  }) + '\n~~~'
  const item = {
    title: '丁达尔效应',
    externalId: 'chemistry.27',
    body: `![示意图](${gif})\n\n${example}`,
    blocks: [{ type: 'markdown', text: table(gif) }],
  }
  const { items: [saved] } = await call(base + '/import', { items: [item] })
  assert.equal(saved.body, `![示意图](${url})\n\n${example}`)
  assert.equal(saved.blocks[0].text, table(url))
  assert.deepEqual(await call(base + '/materials', item), saved)
})
