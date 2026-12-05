import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

async function exercise(t, { prefetch = true, candidate, opening } = {}) {
  const requests = []
  const { client } = await setup(t, (app) => {
    if (opening)
      app.post('/api/practice/:id/open', (req, res, next) => {
        next()
        opening.resolve()
      })
    return {
      ready: () => true,
      async ask(userId, { prompt }) {
        const data = JSON.parse(prompt)
        if (!data.questionNumber)
          return JSON.stringify({ correct: true, mastery: 'review', reasoningValid: false, feedback: '推理有误' })
        const n = requests.push(data)
        if (n === 2 && candidate) await candidate()
        return JSON.stringify({
          title: '数列 ' + n,
          subject: '数学',
          tags: ['数列'],
          question: {
            mode: 'single',
            kind: '单选题',
            prompt: '求第 ' + n + ' 项',
            answer: 'A',
            options: ['2', '4'],
          },
        })
      },
    }
  })
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const { item, session } = await learner('/study/' + space, {
    config: { prefetch, source: 'generate', subject: '数学', topic: '数列', count: 2, target: 30 },
  })
  const path = '/practice/' + session.id
  const attempt = '/items/' + item.id
  return {
    learner,
    client,
    requests,
    item,
    space,
    path,
    attempt,
    prepare: (itemId = item.id) => learner(path + '/prepare', { itemId }),
    next: () => learner(path + '/open', { position: 1 }),
    async submit(patch = {}) {
      const state = { ...item.state, answer: 'A', ...patch }
      const { revision } = await learner(attempt, { revision: item.revision, state, saveId: 'save' }, 'PUT')
      return (await learner(attempt + '/grade', { revision, local: true })).item
    },
  }
}

test('preparation is opt-in, private and invisible until the next item opens', async (t) => {
  const disabled = await exercise(t, { prefetch: false })
  assert.deepEqual(await disabled.prepare(), { prepared: false })
  assert.equal(disabled.requests.length, 1)

  const ex = await exercise(t)
  const other = ex.client()
  await other('/me')
  await assert.rejects(other(ex.path + '/prepare', { itemId: ex.item.id }), { status: 404 })
  const before = await ex.learner(ex.path)
  for (const response of await Promise.all([ex.prepare(), ex.prepare()]))
    assert.deepEqual(response, { prepared: true })
  assert.deepEqual(await ex.learner(ex.path), before)
  assert.equal(ex.requests[1].records[0].mastery, 'mastered')
  await ex.submit()
  const { item } = await ex.next()
  assert.equal(item.title, '数列 2')
  assert.deepEqual(await ex.prepare(item.id), { prepared: false })
  assert.equal(ex.requests.length, 2)
})

test('skipping, wrong answers and self-assessed mastery generate from actual results', async (t) => {
  for (const patch of [null, { answer: 'B' }, { uncertain: true }, { elapsed: 31000 }]) {
    const ex = await exercise(t)
    await ex.prepare()
    if (patch) {
      const graded = await ex.submit(patch)
      if (graded.canSelfAssess)
        await ex.learner(ex.attempt + '/self', { revision: graded.revision, mastery: 'mastered' })
    }
    assert.equal((await ex.next()).item.title, '数列 3')
    const prior = ex.requests[2].records[0]
    if (!patch) assert.equal(prior.mastery, undefined)
    else if (patch.answer) assert.equal(prior.correct, false)
    else if (patch.uncertain) assert.equal(prior.uncertain, true)
    else assert.equal(prior.elapsedSeconds, 31)
  }
})

test('a failed preparation or a changed library does not block fresh generation', async (t) => {
  const failed = await exercise(t, {
    candidate() {
      throw Error('暂时无法连接')
    },
  })
  assert.deepEqual(await failed.prepare(), { prepared: false })
  await failed.submit()
  assert.equal((await failed.next()).item.title, '数列 3')

  const ex = await exercise(t)
  await ex.prepare()
  await ex.submit()
  const source = await ex.learner('/spaces/' + ex.space + '/materials', {
    title: '等差数列',
    subject: '数学',
    tags: ['数列'],
    type: '笔记',
    body: '观察相邻项之差',
  })
  const { item } = await ex.next()
  assert.ok(item.references.some((r) => r.id === source.id))
})

test('a regrade from another window supersedes an in-flight prepared answer', async (t) => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const opening = Promise.withResolvers()
  const ex = await exercise(t, {
    candidate() {
      started.resolve()
      return release.promise
    },
    opening,
  })
  const preparing = ex.prepare()
  await started.promise
  const { revision } = await ex.submit()
  const next = ex.next()
  await opening.promise
  try {
    await ex.learner(ex.attempt + '/grade', { revision, regrade: true })
  } finally {
    release.resolve()
  }
  await preparing
  assert.equal((await next).item.title, '数列 3')
  assert.equal(ex.requests[2].records[0].mastery, 'review')
})
