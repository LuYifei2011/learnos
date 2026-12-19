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

test('relative chapter ranges follow the chosen book, preserve both endpoints and recheck the displayed boundary', async t => {
  const first = '专题 3 海水 · 第一单元 氯'
  const second = '专题 3 海水 · 第二单元 钠'
  const later = '专题 4 环境 · 第一单元 硫'
  let change = { subject: '化学', chapter: '专题三 · 第二单元', range: 'from', excluded: true }
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ reply: '核对范围', progressChange: change }) }))
  const student = client(), space = (await student('/me')).spaces[0].id
  const add = (chapter, chapterOrder, topic, book = '实验册') => student('/spaces/' + space + '/materials',
    { title: topic, subject: '化学', meta: { roadmap: { book, chapter, chapterOrder, topic } } })
  await add(later, 13, '酸雨')
  await add(second, 10, '钠的性质')
  await add(first, 9, '氯气')
  await add('专题 2 实验 · 第二单元 仪器', 6, '量筒')
  await add(first, 9, '实验安全')
  await add(second, 10, '实验安全')
  await add(later, 13, '实验安全')
  await add('第一章', 14, '其他册知识', '下册')
  const room = '/assistant/' + space
  const send = (requestId, message) => student(room, { requestId, message })
  const msg = '把化学专题3 第二单元及之后的章节标记为还没学过'
  const { id, pairs } = await send('start', msg)
  const preview = pairs[0].progress
  assert.deepEqual(preview.coverage, { subject: '化学', book: '实验册', chapters: [second, later] })
  assert.deepEqual(preview.items.map(i => i.topic).sort(), ['实验安全','酸雨','钠的性质'])
  assert.deepEqual(preview.items.filter(i => i.shared).map(i => i.topic), ['实验安全'])
  // A new chapter with an already selected skill changes what the student was shown.
  await add('专题 5 总结', 17, '实验安全')
  const apply = (id, requestId) => student(room+'/'+id+'/progress', {requestId}, 'PUT')
  await assert.rejects(apply(id, 'start'), {status: 409})
  assert.deepEqual((await student('/roadmap/'+space)).nodes.filter(n=>n.excluded), [])
  change = { ...change, range: 'after' }
  const after = await send('after', '把化学专题3 第二单元之后的章节标为未学，不含第二单元')
  assert.deepEqual(after.pairs[0].progress.coverage.chapters, [later, '专题 5 总结'])
  change = { ...change, range: 'between', endChapter: '专题4 第一单元' }
  const between = await send('between', '把化学专题3 第二单元到专题4 第一单元标为未学')
  assert.deepEqual(between.pairs[0].progress.coverage.chapters, [second, later])
  await apply(between.id, 'between')
  assert.deepEqual((await student('/roadmap/'+space)).nodes.filter(n=>n.excluded).map(n=>n.topic).sort(),
    ['实验安全','酸雨','钠的性质'])
})

test('a unit selector includes its lessons and nested features, while repeated lesson numbers need context', async t => {
  let chapter = '第1课时'
  const { client } = await setup(t, () => ({ ask: () => JSON.stringify({ reply: '核对范围',
    progressChange: { subject: '化学', chapter, excluded: true } }) }))
  const student = client(), space = (await student('/me')).spaces[0].id
  const items = [
    ['第一单元', '第1课时', '过滤'],
    ['第二单元', '第1课时', '浓度'],
    ['第二单元', '第1课时', '命题热点', '配制'],
    ['第二单元', '第2课时', '稀释'],
  ].map(parts => {
    const topic = parts.pop()
    return { title: topic, subject: '化学', meta: { roadmap: { book: '上册', topic, chapterPath: ['专题 2', ...parts] } } }
  })
  await student('/spaces/' + space + '/import', { items })
  const ask = async requestId => (await student('/assistant/' + space, { requestId, message: '化学' + chapter + '标为未学' })).pairs[0].progress
  assert.equal(await ask('ambiguous'), undefined)
  chapter = '专题2 第二单元'
  assert.deepEqual((await ask('unit')).items.map(x => x.topic).sort(), ['浓度', '稀释', '配制'])
})
