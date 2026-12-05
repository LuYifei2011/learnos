import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { organizationImpact } from '../shared/organization.js'

async function assistant(t) {
  let changes, prompt
  const { client } = await setup(t, () => ({
    ask(userId, input) {
      prompt = JSON.parse(input.prompt)
      return JSON.stringify({ reply: '请核对提案。', changes })
    },
  }))
  let sequence = 0
  async function draft(user, spaceId, patches, options = {}) {
    const path = '/assistant/' + spaceId
    const requestId = 'proposal-' + ++sequence
    changes = patches.map(([material, patch]) => ({ id: material.id, patch, reason: '整理单元' }))
    const { id, pairs } = await user(path, { requestId, message: '整理资料', scope: 'none', ...options })
    const { organization } = pairs[0]
    const thread = path + '/' + id
    const apply = (materials, selected = organization.items) => ({
      action: 'apply',
      ids: selected.map((m) => m.id),
      impactKey: organizationImpact(materials, selected).key,
    })
    const commit = (operation, caller = user) =>
      caller(thread + '/organization', { requestId, ...operation }, 'PUT')
    return { organization, prompt, thread, apply, commit }
  }
  return { client, draft }
}

test('only reviewed metadata of selected materials is applied; undo restores the original content', async (t) => {
  const { client, draft } = await assistant(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const library = '/spaces/' + space + '/materials'
  const prior = { topic: '化合价', aliases: ['价态'], stage: '初中', extra: { page: 24 } }
  const a = await learner(library, {
    title: '氧化反应',
    subject: '化学',
    body: '练习',
    tags: ['旧标签'],
    externalId: 'rx',
    question: { kind: '简答题', mode: 'text', prompt: '说明依据', answer: '化合价升高' },
    meta: {
      page: 81,
      roadmap: { topic: '氧化反应', chapter: '旧目录', prerequisites: [prior], goal: '判断氧化反应' },
    },
  })
  const b = await learner(library, { title: '笔记', subject: '化学' })
  const other = await learner(library, { title: '本轮未提供' })
  const bank = await learner(library)
  const d = await draft(
    learner,
    space,
    [
      [
        a,
        {
          tags: ['氧化'],
          chapter: '',
          prerequisites: ['电荷', '化合价'],
          answer: '错误',
          meta: {},
          book: '长'.repeat(500),
        },
      ],
      [b, { book: '化学必修一', aliases: ['<script>alert(1)</script>'] }],
      [other, { topic: '越权修改' }],
    ],
    { materialIds: [a.id, b.id] }
  )
  assert.deepEqual(d.prompt.editable.find((m) => m.id === a.id).prerequisites, ['化合价'])
  const [first, second] = d.organization.items
  assert.equal(d.organization.items.length, 2)
  assert.deepEqual(Object.keys(second.fields), ['book'])
  assert.deepEqual(await learner(library), bank)
  const selection = d.apply(bank, [first])
  await assert.rejects(d.commit({ ...selection, ids: [other.id] }), { status: 400 })
  const saved = await d.commit({ ...selection, patch: { title: '篡改' } })
  assert.deepEqual(saved.organization.appliedIds, [a.id])
  const modified = saved.materials.find((m) => m.id === a.id)
  assert.deepEqual(modified.meta, {
    page: 81,
    roadmap: { topic: '氧化反应', prerequisites: ['电荷', prior], goal: '判断氧化反应' },
  })
  assert.deepEqual(modified.question, a.question)
  assert.equal(modified.title, a.title)
  assert.deepEqual(modified.tags, ['氧化'])
  assert.deepEqual(
    saved.materials.find((m) => m.id === b.id),
    b
  )
  assert.deepEqual(await d.commit(selection), saved)
  assert.equal((await learner(d.thread)).pairs[0].organization.state, 'applied')
  const undone = await d.commit({ action: 'undo' })
  const restored = undone.materials.find((m) => m.id === a.id)
  assert.deepEqual(restored, { ...a, revision: a.revision + 2, updatedAt: restored.updatedAt })
  assert.deepEqual(await d.commit({ action: 'undo' }), undone)
  assert.equal((await learner(d.thread)).pairs[0].organization.state, 'undone')
  await assert.rejects(d.commit(selection), { status: 409 })
})

test('an obsolete impact or edit blocks the batch, including after an item changes before undo', async (t) => {
  const { client, draft } = await assistant(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const library = '/spaces/' + space + '/materials'
  const a = await learner(library, { title: '讲义', subject: '语文', tags: ['移步换景'] })
  const b = await learner(library, { title: '练习', subject: '语文', tags: ['动静结合'] })
  const propose = () =>
    draft(
      learner,
      space,
      [
        [a, { parent: '写景' }],
        [b, { parent: '写景' }],
      ],
      { organize: true }
    )
  const old = await propose()
  const preview = old.apply(await learner(library))
  await learner(library, { title: '单元目标', subject: '语文', tags: ['写景'] })
  await assert.rejects(old.commit(preview), { status: 409 })
  const edit = (item) => learner(library + '/' + item.id, { ...item, body: item.body + '已修改' }, 'PUT')
  await edit(b)
  // Even with a fresh impact preview the original proposed revision is obsolete.
  await assert.rejects(old.commit(old.apply(await learner(library))), { status: 409 })
  assert.deepEqual(await learner(library + '/' + a.id), a)
  const fresh = await propose()
  const saved = await fresh.commit(fresh.apply(await learner(library)))
  await edit(saved.materials.find((m) => m.id === b.id))
  const current = await learner(library)
  await assert.rejects(fresh.commit({ action: 'undo' }), { status: 409 })
  assert.deepEqual(await learner(library), current)
  assert.equal((await learner(fresh.thread)).pairs[0].organization.state, 'applied')
})

test('a shared-space proposal requires the original user and current write access', async (t) => {
  const { client, draft } = await assistant(t)
  const owner = client(),
    editor = client()
  await owner('/register', { username: 'owner', password: 'local-pass' })
  const { user, spaces } = await editor('/register', { username: 'editor', password: 'local-pass' })
  const own = await editor('/spaces/' + spaces[0].id + '/materials', { title: '私人笔记', tags: ['私有考点'] })
  const { id } = await owner('/spaces', { name: '共享' })
  const base = '/spaces/' + id
  const join = async (role) => editor('/join', await owner(base + '/invite', { role }))
  await join('editor')
  const note = await owner(base + '/materials', { title: '标题' })
  const proposal = await draft(
    editor,
    id,
    [
      [note, { tags: ['分类'] }],
      [own, { topic: '分类' }],
    ],
    {
      organize: true,
      scope: 'all',
    }
  )
  assert.equal(proposal.prompt.learning, null)
  assert.ok(!JSON.stringify(proposal.prompt).includes('私有考点'))
  assert.deepEqual(
    proposal.organization.items.map((m) => m.id),
    [note.id]
  )
  const apply = proposal.apply([note])
  await assert.rejects(proposal.commit(apply, owner), { status: 404 })
  await owner(base + '/members/' + user.id, undefined, 'DELETE')
  await join('viewer')
  await assert.rejects(proposal.commit(apply), { status: 403 })
  assert.deepEqual(await owner(base + '/materials'), [note])
})

test('undo cannot introduce a new cycle through another material but can restore the original graph', async (t) => {
  const { client, draft } = await assistant(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const library = '/spaces/' + space + '/materials'
  const parent = await learner(library, { title: '力', subject: '物理', meta: { roadmap: { topic: '力' } } })
  const child = await learner(library, {
    title: '弹力',
    subject: '物理',
    meta: { roadmap: { topic: '弹力', parent: '力' } },
  })
  const cycle = await draft(learner, space, [[parent, { parent: '弹力' }]], { materialIds: [parent.id] })
  await assert.rejects(cycle.commit(cycle.apply(await learner(library))), { status: 400 })
  async function detach() {
    const d = await draft(learner, space, [[child, { parent: '' }]], { materialIds: [child.id] })
    await d.commit(d.apply(await learner(library)))
    return () => d.commit({ action: 'undo' })
  }
  const edit = async (meta) => {
    const path = library + '/' + parent.id
    const latest = await learner(path)
    return learner(path, { ...latest, meta }, 'PUT')
  }
  const undo = await detach()
  const inverse = { roadmap: { topic: '力', parent: '弹力' } }
  await edit(inverse)
  await assert.rejects(undo(), { status: 409 })
  await edit({ ...parent.meta, page: 10 })
  await undo()
  // This time the cycle already exists when the proposal is reviewed.
  await edit(inverse)
  const restore = await detach()
  const { materials } = await restore()
  assert.equal(materials.find((m) => m.id === child.id).meta.roadmap.parent, '力')
})
