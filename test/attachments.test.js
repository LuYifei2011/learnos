import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, withBank } from '../fixtures/server.js'

const image =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const diagram = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
const markdown = (text) => ({
  name: '笔记.md',
  dataUrl: 'data:text/plain;base64,' + Buffer.from(text).toString('base64'),
})

test('private uploads survive account upgrade and stay private in shared-space exercises and imports', async (t) => {
  const calls = []
  const { client } = await setup(t, () => ({
    ask: (userId, input) => {
      const data = JSON.parse(input.prompt)
      calls.push({ data, images: input.images })
      if (data.choices) return JSON.stringify({ id: data.choices[0].id })
      return JSON.stringify({
        title: '观察',
        tags: [],
        subject: '科学',
        question: {
          kind: '解答题',
          mode: 'text',
          prompt: '画出观察结果',
          answer: '略',
          blocks: data.urls.map((url) => ({ type: 'image', url })),
        },
      })
    },
  }))
  const owner = client(),
    viewer = client()
  await owner('/register', { username: 'owner', password: 'local-pass' })
  const shared = await owner('/spaces', { name: '班级空间' })
  const base = '/spaces/' + shared.id
  const { url } = await owner(base + '/assets', { dataUrl: diagram })
  const source = await owner(base + '/materials', {
    title: '观察记录',
    body: '观察'.repeat(1800) + '末尾要点',
    blocks: [{ type: 'image', url }],
    question: { kind: '解答题', mode: 'text', prompt: '描述观察结果。' },
  })
  const { spaces } = await viewer('/me')
  const other = await viewer('/spaces/' + spaces[0].id + '/materials', { title: '个人记录' })
  const pic = await viewer('/attachments', { dataUrl: image, name: '私有.png' })
  await viewer('/register', { username: 'viewer', password: 'local-pass' })
  await viewer('/join', await owner(base + '/invite', { role: 'viewer' }))
  const note = await viewer('/attachments', markdown('个人观察'))
  await assert.rejects(viewer('/attachments', { name: '伪装.png', dataUrl: diagram.replace('gif', 'png') }), {
    status: 400,
  })
  await assert.rejects(owner('/attachments/' + pic.id), { status: 404 })
  await assert.rejects(
    owner(base + '/import', {
      items: [{ title: '引用私有图片', body: '![](/api/attachments/' + pic.id + ')' }],
    }),
    { status: 400 }
  )
  const study = '/study/' + shared.id
  const config = { source: 'generate', materialIds: [source.id], attachments: [{ ...pic, name: '伪造' }, note] }
  await assert.rejects(owner(study, { config }), { status: 404 })
  await assert.rejects(viewer(study, { config: { ...config, materialIds: [other.id] } }), { status: 400 })
  const created = await viewer(study, { config })
  assert.deepEqual(created.session.config.attachments, [pic, note])
  assert.deepEqual(created.item.references, [{ id: source.id, title: source.title, manual: true }])
  assert.equal(created.item.question.blocks[1].url, '/api/attachments/' + pic.id)
  await viewer(study, { config: { ...config, source: 'select' } })
  assert.equal(calls.length, 2)
  for (const { data, images } of calls) {
    assert.equal(data.required[0].body, source.body)
    assert.equal(data.files.find((f) => f.id === note.id).text, '个人观察')
    assert.deepEqual(images, [diagram, image])
  }
})

test('tutor follow-ups and grading receive attachment content, excluding post-grade help from regrading', async (t) => {
  const calls = []
  const { client } = await setup(t, () => ({
    ask: (userId, input) => {
      calls.push({ data: JSON.parse(input.prompt), images: input.images })
      return !JSON.parse(input.prompt).message
        ? JSON.stringify({ correct: true, reasoningValid: true, mastery: 'review', feedback: '需复习求解方法' })
        : '先算判别式。'
    },
  }))
  const learner = client()
  const { spaces } = await withBank(learner)
  const { item } = await learner('/study/' + spaces[0].id, { config: { kind: '单选题' } })
  const path = '/items/' + item.id
  const note = await learner('/attachments', markdown('第一步怎么算？'))
  const pic = await learner('/attachments', { name: '步骤.png', dataUrl: image })
  const attachments = [note, pic]
  await learner(path + '/chat', { requestId: 'first', attachments })
  await learner(path + '/chat', { requestId: 'second', message: '下一步呢？' })
  const { revision } = await learner(
    path,
    { saveId: 'one', revision: item.revision, state: { ...item.state, answer: item.question.answer } },
    'PUT'
  )
  const graded = await learner(path + '/grade', { revision })
  assert.deepEqual(graded.item.chat[0].attachments, attachments)
  const later = await learner('/attachments', markdown('看完讲解后的题目'))
  await learner(path + '/chat', { requestId: 'third', attachments: [later] })
  await learner(path + '/grade', { revision: graded.item.revision, regrade: true })
  assert.equal(calls.length, 5)
  assert.ok(calls[3].data.files.some((f) => f.id === later.id))
  for (const i of [0, 1, 2, 4]) {
    const { data, images } = calls[i]
    assert.equal(data.files.length, 2)
    assert.equal(data.files.find((f) => f.id === note.id).text, '第一步怎么算？')
    assert.ok(images.includes(image))
  }
})
