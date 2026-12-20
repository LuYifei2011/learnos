import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

test('a learner can preview private, subject-scoped suggestions and start only the chosen practice', async t => {
  const calls = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, { prompt }) {
      const data = JSON.parse(prompt)
      calls.push(data)
      if (data.candidates) {
        const id = topic => data.candidates.find(c => c.topic === topic).id
        return JSON.stringify({ suggestions: [
          { id: 99, count: 3, request: '不存在的考点' },
          { id: id('平方根'), count: 2, request: '辨别平方根与算术平方根。' },
          { id: id('乘方'), count: 3, request: '用不同底数检验符号判断。', subject: '英语', topic: '条件句',
            category: 'unseen', reason: '伪造依据', attachments: [{ id: 'fake' }] },
          { id: id('乘方'), count: 2, request: '重复的考点' },
        ] })
      }
      if (data.questionNumber) return JSON.stringify({
        subject: '数学', tags: ['乘方'], title: '求幂',
        question: { kind: '填空', mode: 'blanks', prompt: '(-3) 的三次方是 ___', answer: ['-27'] },
      })
      return JSON.stringify({ correct: false, reasoningValid: null, mastery: 'review', feedback: '批改记录：漏写负号' })
    },
  }))
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const space = '/spaces/' + id, study = '/study/' + id, path = study + '/suggestions'
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  await teacher(space + '/materials', { subject: '英语', tags: ['条件句'], title: '例句' })
  const exercise = await teacher(space + '/materials', {
    title: '算一算', subject: '数学', tags: ['乘方'],
    question: { kind: '填空', mode: 'blanks', prompt: '(-2) 的三次方是 ___', answer: ['-8'] },
  })
  const { item } = await learner(study, { materialId: exercise.id, config: { count: 1 } })
  const url = '/items/' + item.id
  const { revision } = await learner(url, {
    saveId: item.id, revision: item.revision, state: { ...item.state, answer: ['8'] },
  }, 'PUT')
  await learner(url + '/grade', { revision })
  const math = path + '?subject=数学'
  const other = await teacher(math)
  assert.deepEqual(other.suggestions.map(s => s.category), ['unseen'])
  assert.equal(other.suggestions[0].retryId, undefined)
  const local = await learner(math)
  assert.deepEqual(local.suggestions.map(s => s.category), ['mistake'])
  assert.equal(local.suggestions[0].retryId, item.id)
  const outsider = client()
  await outsider('/me')
  await assert.rejects(outsider(path, { subject: '数学' }), { status: 404 })
  assert.equal(calls.length, 1)
  await teacher(space + '/materials', { subject: '数学', tags: ['平方根'], title: '开方' })
  const { suggestions } = await learner(path, { subject: '数学' })
  assert.doesNotMatch(JSON.stringify(calls[1]), /算一算|三次方|漏写负号|条件句/)
  assert.ok(!JSON.stringify(calls[1]).includes(item.id))
  assert.deepEqual(suggestions.map(s => s.topic), ['平方根', '乘方'])
  const choice = suggestions[1]
  assert.equal(choice.reason, local.suggestions[0].reason)
  assert.equal(choice.category, 'mistake')
  assert.equal(choice.attachments, undefined)
  assert.equal((await learner(study)).length, 1)
  const { subject, topic, count, request } = choice
  const { session } = await learner(study, { config: { subject, topic, count, request, source: 'generate' } })
  assert.equal(session.config.subject, '数学')
  assert.equal(session.config.topic, '乘方')
  assert.equal(session.config.count, 3)
  assert.match(session.config.request, /不同底数/)
})

test('AI may select one short exercise and oversized recommendations stay within the local limits', async t => {
  let sizes = [1]
  const { client } = await setup(t, () => ({
    ask(_, { prompt }) {
      const { candidates } = JSON.parse(prompt)
      return JSON.stringify({ suggestions: sizes.map((count, i) =>
        ({ id: candidates[i].id, request: '检验独立运用', count })) })
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  for (const topic of ['乘方', '平方根', '绝对值', '分式', '因式分解', '集合'])
    await user('/spaces/' + id + '/materials', { subject: '数学', tags: [topic], title: topic })
  const recommend = async () => (await user('/study/' + id + '/suggestions', {})).suggestions.map(s => s.count)
  assert.deepEqual(await recommend(), [1])
  sizes = [0, 2, 8, 1, 3, 4]
  assert.deepEqual(await recommend(), [2, 6, 1, 3])
})

test('AI suggestions reject unknown choices and topics marked unstudied while waiting', async t => {
  const { client } = await setup(t, () => ({
    ready: () => true,
    async ask() {
      if (exclude) await learner('/roadmap/' + id + '/study', { subject, topic, excluded: true })
      return JSON.stringify({ suggestions: [{ id: exclude ? 1 : 99, count: 2, request: '根据图像求斜率。' }] })
    },
  }))
  const learner = client()
  const { id } = (await learner('/me')).spaces[0]
  const subject = '数学', topic = '一次函数'
  await learner('/spaces/' + id + '/materials', { subject, tags: [topic], title: '图像与性质' })
  const path = '/study/' + id + '/suggestions'
  let exclude = false
  await assert.rejects(learner(path, { subject }), { status: 502 })
  exclude = true
  await assert.rejects(learner(path, { subject }), { status: 409 })
})

test('bank suggestions follow the primary skill and retry only the outstanding original question', async t => {
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const study = '/study/' + id
  const topic = '平方根', subject = '数学'
  const add = data => user('/spaces/' + id + '/materials', { subject, ...data })
  await add({ title: '定义', meta: { roadmap: { topic, aliases: ['二次方根'] } } })
  const exercise = (tags, prompt, order) => add({
    title: prompt, tags, meta: { order },
    question: { mode: 'single', kind: '判断', prompt, options: ['对', '错'], answer: 'A' },
  })
  await exercise(['立方根', topic], '8 的立方根是 2。', 0)
  await user('/roadmap/' + id + '/study', { subject, topic: '立方根', excluded: true })
  const a = await exercise(['二次方根'], '2 是 4 的平方根。', 1)
  const b = await exercise([topic], '3 是 9 的平方根。', 2)
  async function grade(item, answer) {
    const url = '/items/' + item.id
    const { revision } = await user(url, {
      saveId: item.id, revision: item.revision, state: { ...item.state, answer },
    }, 'PUT')
    await user(url + '/grade', { revision, local: true })
  }
  const { session, item: first } = await user(study, { config: { source: 'bank', subject, topic, count: 2, primaryOnly: true } })
  assert.equal(first.materialId, a.id)
  await grade(first, 'B')
  const { item: second } = await user('/practice/' + session.id + '/open', { position: 1 })
  assert.equal(second.materialId, b.id)
  await grade(second, 'B')
  const retry = async item => grade((await user(study + '/retry', { itemIds: [item.id] })).item, 'A')
  await retry(first)
  const suggestions = async () => (await user(study + '/suggestions')).suggestions
  assert.deepEqual((await suggestions()).map(s => s.retryId), [second.id])
  await retry(second)
  const [variation] = await suggestions()
  assert.equal(variation.category, 'mistake')
  assert.equal(variation.retryId, undefined)
})
