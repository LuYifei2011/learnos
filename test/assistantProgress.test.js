import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

test('chapter progress is a private, confirmed change and an obsolete preview cannot overwrite the map', async t => {
  let change
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({
    reply: '已替你改好', progressChange: change, changes: [{ id: 'spurious' }],
  }) }))
  const owner = client(), reader = client()
  await owner('/register', { username: 'teacher', password: 'test-pass' })
  await reader('/register', { username: 'student', password: 'test-pass' })
  const { id: space } = await owner('/spaces', { name: '班级' })
  const library = '/spaces/' + space
  await reader('/join', await owner(library + '/invite', { role: 'viewer' }))
  const material = (book, chapter, topic) => owner(library + '/materials', { title: topic, subject: '数学',
    meta: { roadmap: { book, chapter, topic } } })
  await material('数学上册', '第一章 分数', '通分')
  await material('下册', '第一章 方程', '移项')
  await material('下册', '第二章 综合', '通分')
  const path = '/assistant/' + space
  const ask = async (requestId, message) => reader(path, { requestId, message })
  change = { chapter: '第一章', excluded: true }
  assert.equal((await ask('ambiguous', '把第一章标为未学')).pairs[0].progress, undefined)
  change = { chapter: '第一章', subject: '数学', book: '上册', excluded: true }
  assert.equal((await ask('unmentioned', '帮我整理知识点')).pairs[0].progress, undefined)
  const message = '把数学上册第一章标为未学'
  const first = await ask('old', message)
  const excluded = async user => (await user('/roadmap/' + space)).nodes.filter(n => n.excluded).map(n => n.topic).sort()
  assert.deepEqual(first.pairs[0].progress.items.map(i => i.topic), ['通分'])
  assert.deepEqual(await excluded(reader), [])
  await material('数学上册', '第一章 分数', '约分')
  const apply = (who, chat, requestId) => who(path + '/' + chat.id + '/progress', { requestId }, 'PUT')
  await assert.rejects(apply(reader, first, 'old'), { status: 409 })
  assert.deepEqual(await excluded(reader), [])
  const second = await ask('fresh', message)
  await assert.rejects(apply(owner, second, 'fresh'), { status: 404 })
  assert.equal((await apply(reader, second, 'fresh')).state, 'applied')
  assert.deepEqual(await excluded(reader), ['约分', '通分'])
  assert.deepEqual(await excluded(owner), [])
  change = { topic: '约分', excluded: false }
  const restore = await ask('restore', '把约分恢复纳入复习')
  await apply(reader, restore, 'restore')
  await apply(reader, second, 'fresh') // A retry must not reapply the older exclusion.
  assert.deepEqual(await excluded(reader), ['通分'])
})
