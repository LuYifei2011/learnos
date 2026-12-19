import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { adaptiveProgress } from '../shared/adaptive.js'

const topic = '一元一次方程'
const gap = { focus: '移项变号', evidence: '把左边的 +1 移到右边仍写成 +1。' }
const error = { gap, correct: false, reasoningValid: false, mastery: 'review', feedback: '移项需要变号。' }

test('excluding a gap preserves earlier main passes and the positions and cost of later questions', () => {
  const passed = { result: { correct: true }, independent: true, path: { phase: 'main', focus: topic } }
  const mistake = { result: error, path: passed.path }
  const first = { ...mistake, excluded: true }
  const repair = { ...passed, path: { phase: 'repair', focus: gap.focus, origin: 1 } }
  const config = { topic, count: 5 }
  const items = [passed, first, repair]
  const progress = adaptiveProgress(config, items)
  assert.equal(progress.streak, 1)
  assert.deepEqual(progress.next, { phase: 'main', focus: topic })
  items.push(mistake)
  assert.deepEqual(adaptiveProgress(config, items).next, { phase: 'return', focus: gap.focus, origin: 3 })
  items.push({ ...passed, path: { phase: 'return', focus: gap.focus, origin: 3 }, excluded: true })
  const end = adaptiveProgress(config, items)
  assert.equal(end.reason, 'limit')
  assert.deepEqual(end.unresolved, [{ focus: gap.focus, origin: 3 }])
})

async function exercise(t, count = 12) {
  const model = {
    ready: () => true,
    feedback: error,
    generated: 0,
    async ask(_, { prompt }) {
      const { questionNumber, config, path, message } = JSON.parse(prompt)
      if (message) return JSON.stringify({ reply: '先将常数移到右侧。' })
      if (!questionNumber) return JSON.stringify(model.feedback)
      model.path = path
      model.generated++
      const n = model.duplicate ? 1 : questionNumber
      await model.wait?.()
      return JSON.stringify({
        title: '练习',
        subject: '数学',
        tags: [config.topic],
        question: {
          kind: config.kind || '简答题',
          mode: 'text',
          prompt: model.prompt ?? `求 x + ${n} = ${2 * n} 中的 x。`,
          answer: String(n),
        },
      })
    },
  }
  const { client } = await setup(t, (app) => {
    app.post('/api/practice/:id/open', (req, res, next) => {
      next()
      model.opening?.resolve()
    })
    return model
  })
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  let view = await learner('/study/' + space, {
    config: { topic, kind: '解方程', count, source: 'generate', adaptive: true, prefetch: true },
  })
  const url = '/practice/' + view.session.id
  const itemUrl = () => '/items/' + view.item.id
  return {
    model,
    get item() { return view.item },
    get progress() { return view.session.progress },
    reload: () => learner(url),
    prepare: () => learner(url + '/prepare', { itemId: view.item.id }),
    async next() {
      view = await learner(url + '/open', { position: view.session.items.length })
      return view.item
    },
    hint: () => learner(itemUrl() + '/chat', { message: '怎么办？', requestId: 'help' }),
    async submit(answer = view.item.question.answer) {
      const { revision } = await learner(itemUrl(), {
        revision: view.item.revision,
        saveId: 'save',
        state: { ...view.item.state, answer },
      }, 'PUT')
      view = await learner(itemUrl() + '/grade', { revision })
    },
    async skip() {
      view = await learner(itemUrl() + '/grade', { revision: view.item.revision, skip: true })
    },
    async regrade(item) {
      return learner('/items/' + item.id + '/grade', { revision: item.revision, regrade: true })
    },
  }
}

test('adaptive practice resumes a repair and verifies it in new main questions before ending early', async (t) => {
  const ex = await exercise(t)
  await assert.rejects(ex.next(), { status: 409 })
  await ex.submit('x = 2 + 1 = 3')
  assert.equal((await ex.next()).tags[0], gap.focus)
  assert.equal(ex.model.path.evidence, gap.evidence)
  await ex.submit()
  const restored = await ex.reload()
  assert.equal(restored.session.config.topic, topic)
  assert.equal(restored.session.progress.next.phase, 'repair')
  assert.equal(restored.session.progress.repairStreak, 1)
  await ex.next()
  assert.deepEqual(await ex.prepare(), { prepared: true })
  assert.equal(ex.model.path.phase, 'return')
  await ex.submit()
  const returned = await ex.next()
  assert.equal(ex.model.generated, 4)
  assert.deepEqual(returned.path, { phase: 'return', focus: gap.focus, origin: 0 })
  assert.equal(returned.question.kind, '解方程')
  await ex.submit()
  assert.equal(ex.progress.streak, 1)
  ex.model.duplicate = true
  await assert.rejects(ex.next(), /重复/)
  ex.model.duplicate = false
  ex.model.prompt = '解方程 $\u0000$。'
  await assert.rejects(ex.next(), { status: 502 })
  assert.equal((await ex.reload()).session.items.length, 4)
  delete ex.model.prompt
  await ex.next()
  await ex.submit()
  await ex.next()
  const before = ex.model.generated
  assert.deepEqual(await ex.prepare(), { prepared: false })
  assert.equal(ex.model.generated, before)
  await ex.submit()
  assert.equal(ex.progress.reason, 'mastered')
  assert.equal((await ex.reload()).session.items.length, 6)
  await assert.rejects(ex.next(), { status: 409 })
})

test('skips and assisted answers use the budget without claiming a verified transfer', async (t) => {
  const ex = await exercise(t, 3)
  await ex.submit('x = 2 + 1 = 3')
  await ex.next()
  assert.deepEqual(await ex.prepare(), { prepared: true })
  await ex.skip()
  assert.equal((await ex.next()).path.phase, 'return')
  assert.equal(ex.model.generated, 4)
  await ex.hint()
  ex.model.feedback = { correct: true, mastery: 'mastered', reasoningValid: true, feedback: '答案正确。' }
  await ex.submit()
  assert.equal(ex.progress.reason, 'limit')
  assert.equal(ex.progress.streak, 0)
  assert.deepEqual(ex.progress.unresolved, [{ focus: gap.focus, origin: 0 }])
})

test('a second gap at return does not erase the first one or let repairs run indefinitely', async (t) => {
  const ex = await exercise(t)
  await ex.submit('x = 2 + 1 = 3')
  for (let i = 0; i < 3; i++) {
    await ex.next()
    await ex.skip()
  }
  assert.equal((await ex.next()).path.phase, 'return')
  const other = { focus: '减法运算', evidence: '把 10 减 5 算成了 15。' }
  ex.model.feedback = { ...error, gap: other }
  await ex.submit('x = 10 - 5 = 15')
  assert.equal((await ex.next()).path.focus, other.focus)
  await ex.submit()
  await ex.next()
  await ex.submit()
  assert.deepEqual((await ex.next()).path, { phase: 'return', focus: other.focus, origin: 4 })
  await ex.submit()
  assert.deepEqual((await ex.next()).path, { phase: 'return', focus: gap.focus, origin: 0 })
})

test('a regrade during generation discards a question based on outdated evidence', async (t) => {
  const ex = await exercise(t)
  await ex.submit('x = 2 + 1 = 3')
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  ex.model.wait = () => {
    ready.resolve()
    return release.promise
  }
  const opening = ex.next()
  await ready.promise
  try {
    ex.model.feedback = { ...error, gap: undefined }
    await ex.regrade(ex.item)
  } finally {
    release.resolve()
  }
  await assert.rejects(opening, { status: 409 })
  assert.equal((await ex.next()).path.phase, 'main')
})

test('regrading an earlier repair while waiting for a prepared return redirects back to practice', async (t) => {
  const ex = await exercise(t)
  await ex.submit('x = 2 + 1 = 3')
  await ex.next()
  await ex.submit()
  const repair = ex.item
  await ex.next()
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  ex.model.wait = () => {
    started.resolve()
    return release.promise
  }
  const preparing = ex.prepare()
  await started.promise
  assert.equal(ex.model.path.phase, 'return')
  await ex.submit()
  ex.model.opening = Promise.withResolvers()
  const next = ex.next()
  await ex.model.opening.promise
  try {
    await ex.regrade(repair)
  } finally {
    release.resolve()
  }
  await preparing
  assert.equal((await next).path.phase, 'repair')
  assert.equal(ex.progress.repairStreak, 1)
})
