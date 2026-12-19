import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { reviewQueue } from '../shared/review.js'
import { learningDirectory, locate, routeSteps } from '../shared/directory.js'
import { chapterRoutes } from '../shared/chapters.js'

async function submit(client, item, answer) {
  const url = '/items/' + item.id
  const { revision } = await client(url, {
    revision: item.revision, saveId: item.id, state: { ...item.state, answer },
  }, 'PUT')
  return client(url + '/grade', { revision })
}

test('review suggestions switch from a suspected error to transfer, then space out independent retests', () => {
  const day = 86_400_000
  const wrong = { outcome: 'wrong', at: day, focusId: 'sign' }
  const pass = days => ({ outcome: 'correct', at: days * day })
  const main = { id: 'equation', topic: '方程', status: 'review', evidence: [wrong] }
  const focus = { id: 'sign', topic: '去括号', status: 'verify',
    evidence: [{ outcome: 'verify', at: day, clue: true, mainId: main.id }] }
  const nodes = [main, focus, { id: 'excluded', excluded: true, status: 'review', evidence: [wrong] }]
  const due = days => reviewQueue(nodes, days * day).map(item => item.node.topic)
  assert.deepEqual(due(1), ['去括号'])
  focus.status = 'steady'
  focus.evidence.unshift(pass(2), pass(2), pass(2))
  assert.deepEqual(due(3), ['方程'])
  main.status = 'verify'
  main.evidence.unshift(pass(2))
  assert.deepEqual(due(2), [])
  assert.ok(due(3).includes('去括号'))
  focus.evidence.unshift(pass(3))
  assert.deepEqual(due(9), ['方程'])
  focus.evidence.unshift({ ...pass(10), repeat: true })
  assert.ok(due(10).includes('去括号'))
})

test('a cross-stage skill is verified with repairs and transfer, without spreading errors to other prerequisites', async (t) => {
  const subject = '英语'
  const topic = '条件句写作'
  const focus = '主谓一致'
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: async (_, input) => {
      const { config, questionNumber: n } = JSON.parse(input.prompt)
      if (!n) return JSON.stringify({
        correct: false, reasoningValid: null, mastery: 'review', feedback: '谓语动词有误。',
        gap: { focus: '动词单复数', stage: '高中', evidence: '误写成 If she get。' },
      })
      return JSON.stringify({
        subject, tags: [config.topic, '时态'], title: '条件句',
        question: { kind: '填空', mode: 'blanks', prompt: '题 ' + n, answer: ['gets'] },
      })
    },
  }))
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const path = '/roadmap/' + space
  await learner('/spaces/' + space + '/materials', {
    title: '单元目标', subject, tags: ['单元测试'],
    meta: { roadmap: { topic, book: '高中必修一', goal: '撰写条件句',
      prerequisites: [{ topic: focus, stage: '初中', aliases: ['动词单复数'] }, '时态'],
    } },
  })
  const { item, session } = await learner('/study/' + space, {
    config: { subject, topic, source: 'generate', adaptive: true },
  })
  const node = (map, name) => map.nodes.find((n) => n.subject === subject && n.topic === name)
  assert.equal(node(await learner(path), topic).status, 'unseen')
  await submit(learner, item, ['get'])
  let map = await learner(path)
  assert.equal(node(map, topic).status, 'review')
  assert.equal(node(map, focus).status, 'verify')
  assert.equal(node(map, focus).stage, '初中')
  assert.equal(node(map, focus).materials.length, 0)
  assert.equal(node(map, '动词单复数'), undefined)
  assert.equal(node(map, '时态').status, 'unseen')
  assert.ok(map.edges.some(e => e.from === node(map, focus).id && e.to === node(map, topic).id && e.source === 'material'))
  map = await learner(path + '/study', { subject, topic, excluded: true })
  assert.equal(node(map, focus).status, 'unseen')
  await learner(path + '/study', { subject, topic, excluded: false })
  for (let i = 1; i <= 3; i++) {
    const { item } = await learner('/practice/' + session.id + '/open', { position: i })
    await submit(learner, item, ['gets'])
  }
  map = await learner(path)
  assert.equal(node(map, focus).status, 'steady')
  assert.equal(node(map, topic).status, 'verify')
  assert.equal(node(map, focus).evidence[0].position, 3)
})

test('exclusions and attempts stay private in a shared space, and regrading replaces evidence', async (t) => {
  let correct = false
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: async () => JSON.stringify({
      correct, reasoningValid: null, mastery: correct ? 'mastered' : 'review', feedback: '谓语动词。',
    }),
  }))
  const teacher = client()
  const student = client()
  await teacher('/register', { username: 'teacher', password: 'local-pass' })
  await student('/register', { username: 'student', password: 'local-pass' })
  const { id } = await teacher('/spaces', { name: '教材' })
  const space = '/spaces/' + id
  const path = '/roadmap/' + id
  const info = { subject: '英语', topic: '中译英' }
  const material = await teacher(space + '/materials', {
    subject: info.subject, title: '翻译', tags: [info.topic],
    question: { mode: 'text', kind: '翻译', prompt: '我会等你的。', answer: 'I will wait for you.' },
  })
  await student('/join', await teacher(space + '/invite', { role: 'viewer' }))
  const next = async (answer) => {
    const { item } = await student('/study/' + id, { materialId: material.id })
    return submit(student, item, answer)
  }
  const { item } = await next("I'll wait for you.")
  const update = (excluded) => student(path + '/study', { ...info, excluded })
  assert.equal((await update(true)).nodes[0].status, 'unseen')
  await teacher(space + '/materials', {
    title: '翻译要求', subject: info.subject,
    meta: { roadmap: { topic: '汉译英', aliases: [info.topic] } },
  })
  info.topic = '汉译英'
  assert.equal((await student(path)).nodes[0].excluded, true)
  const [other] = (await teacher(path)).nodes
  assert.equal(other.excluded, false)
  assert.deepEqual(other.evidence, [])
  assert.equal((await update(false)).nodes[0].status, 'review')
  correct = true
  await student('/items/' + item.id + '/grade', { revision: item.revision, regrade: true })
  await next(material.question.answer)
  await next(material.question.answer)
  const [own] = (await student(path)).nodes
  assert.equal(own.evidence.length, 3)
  assert.equal(own.status, 'verify') // The same question three times cannot prove stability.
  const { token } = await teacher(space + '/tokens', { name: '导入' })
  await assert.rejects(client(token)(path), e => e.status === 401 || e.status === 403)
})

test('a qualified gap keeps its own evidence and retest priority when grouped with the main skill', async t => {
  const topic = '化合价的计算'
  const subject = '化学'
  const focus = '中性分子中化合价的计算'
  let gap = { focus, evidence: '漏乘原子数' }
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: () => JSON.stringify({ correct: false, reasoningValid: false, mastery: 'review', feedback: '检查原子数', gap }),
  }))
  const learner = client()
  const id = (await learner('/me')).spaces[0].id
  const path = '/roadmap/' + id
  const materials = '/spaces/' + id + '/materials'
  const question = await learner(materials, {
    title: '求化合价', subject, meta: { roadmap: { topic, aliases: ['化合价计算'] } },
    question: { mode: 'text', kind: '简答题', prompt: '水中氧元素的化合价是多少？', answer: '-2' },
  })
  const other = '根据化学式计算'
  await learner(materials, { title: other, subject, tags: [other] })
  async function answer() {
    const { item } = await learner('/study/' + id, { materialId: question.id })
    await submit(learner, item, '1+x=0，所以 x=-1')
    return learner(path)
  }
  const point = (map, name = focus) => map.nodes.find(n => n.topic === name)
  let map = await answer()
  const main = point(map, topic)
  const skill = point(map)
  assert.equal(skill.parentSource, 'name')
  assert.equal(skill.parentId, main.id)
  assert.equal(main.evidence[0].focusId, skill.id)
  assert.equal(map.edges.some(e => e.from === skill.id && e.to === main.id), false)
  assert.equal(reviewQueue(map.nodes)[0].node.id, skill.id)

  gap.parent = other
  map = await answer()
  assert.equal(point(map).parentSource, 'ai')
  assert.equal(point(map).parentId, point(map, other).id)
  assert.equal(point(map, other).status, 'unseen')

  await learner(materials, { title: focus, subject, meta: { roadmap: { topic: focus, parent: '化合价计算' } } })
  map = await learner(path)
  assert.equal(point(map).parentSource, 'material')
  assert.equal(point(map).parentId, main.id)
  assert.equal(point(map).status, 'verify')
  assert.equal(point(map, topic).status, 'review')

  gap = { focus: '用化合价求原子数', evidence: '漏乘原子数' }
  await learner(materials, { title: '计数', subject, tags: ['原子数'] })
  map = await answer()
  assert.equal(point(map, gap.focus).parentId, undefined)
})

test('shared subjects keep private parent overrides and reject cycles or ambiguous automatic parents', async t => {
  const { client } = await setup(t)
  const owner = client(), viewer = client()
  await owner('/register', { username: 'owner', password: 'local-pass' })
  await viewer('/register', { username: 'viewer', password: 'local-pass' })
  const { id } = await owner('/spaces', { name: '教材' })
  await viewer('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const path = '/roadmap/' + id
  const add = (topic, parent, subject = '数学', prerequisites = []) =>
    owner('/spaces/' + id + '/materials', { title: topic, subject, meta: { roadmap: { topic, parent, prerequisites } } })
  await add('函数', undefined, '数学', ['定义域'])
  await add('定义域', '函数')
  await add('解不等式')
  await add('英语语法', undefined, '英语')
  const point = (map, topic = '定义域') => map.nodes.find(n => n.topic === topic)
  const initial = await viewer(path)
  const node = point(initial)
  const first = point(initial, '函数').id
  const second = point(initial, '解不等式').id
  assert.equal(node.parentId, first)
  assert.ok(initial.edges.some(e => e.from === node.id && e.to === first && e.source === 'material'))
  const set = (parentId, topicId = node.id) => viewer(path + '/parent', { topicId, parentId })
  await assert.rejects(set(node.id, first), { status: 400 })
  await assert.rejects(set(point(initial, '英语语法').id), { status: 400 })
  await set(second)
  assert.equal(point(await viewer(path)).parentId, second)
  assert.equal(point(await owner(path)).parentId, first)
  const independent = point(await set(''))
  assert.equal(independent.parentSource, 'manual')
  assert.equal(independent.parentId, undefined)
  assert.equal(point(await set(null)).parentId, first)
  await add('定义域', '解不等式')
  assert.equal(point(await viewer(path)).parentId, undefined)
  await add('循环甲', '循环乙')
  await add('循环乙', '循环甲')
  const cycle = await viewer(path)
  assert.equal(point(cycle, '循环甲').parentId, undefined)
  assert.equal(point(cycle, '循环乙').parentId, undefined)
})

test('chapter routes follow textbook numbering and reuse the same skill across chapters', async t => {
  const { client } = await setup(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const subject = '化学', book = '必修一'
  const items = [
    ['第十章', '电子守恒', 1],
    ['第二章 第十节', '化合价', 2],
    ['2.3 氧化还原反应', '电子守恒', 40],
    ['2.3 氧化还原反应', '电子守恒', 41],
    ['2.3 氧化还原反应', '化合价', 30],
    ['绪论', '实验安全', 100, 0],
    ['补充练习', '化合价', 70],
    ['复习提纲', '化合价', 60],
    ['', '课外知识', 0],
  ].map(([chapter, topic, order, chapterOrder]) => ({
    title: topic, subject, meta: { order, roadmap: { topic, book, chapter, chapterOrder } },
  }))
  items.push(
    { title: '专题', subject, tags: ['化合价'], meta: { 章节: '复习提纲' } },
    { title: '力', subject: '物理', meta: { roadmap: { topic: '力', book, chapter: '第十章' } } }
  )
  await learner('/spaces/' + space + '/import', { items })
  const map = await learner('/roadmap/' + space)
  const routes = chapterRoutes(map.nodes)
  const { chapters } = routes.find(r => r.subject === subject && r.book === book)
  assert.deepEqual(chapters.map(c => c.title), ['绪论', '2.3 氧化还原反应', '第二章 第十节', '第十章', '复习提纲', '补充练习'])
  assert.deepEqual(chapters[1].nodes.map(n => n.topic), ['化合价', '电子守恒'])
  assert.equal(chapters[1].nodes[1], chapters[3].nodes[0])
  assert.equal(chapters[1].nodes[0], routes.find(r => r.subject === subject && r.book === '').chapters[0].nodes[0])
  assert.equal(routes.find(r => r.subject === '物理' && r.book === book).chapters[0].nodes[0].topic, '力')
})

test('printed chapter paths stay distinct while reused skills share one record and count once', async t => {
  const { client } = await setup(t)
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const subject = '化学', book = '必修一'
  const add = (topic, chapterPath, parent) => learner('/spaces/' + space + '/materials', {
    title: topic, subject, meta: { roadmap: { topic, book, chapterPath, parent } },
  })
  await add('配制', ['专题 2', '实验 · 提纯'])
  await add('误差', ['专题 2', '实验 · 提纯'], '配制')
  await add('误差', ['专题 2', '实验', '提纯'], '配制')
  await add('滴定', ['专题 2', '实验', '提纯'])
  await learner('/roadmap/' + space + '/study', { subject, topic: '误差', excluded: true })
  const { nodes } = await learner('/roadmap/' + space)
  const routes = routeSteps(nodes)
  const index = new Map(nodes.map(node => [node.id, { node }]))
  const { roots } = learningDirectory({ routes, index, matches: new Set(nodes), labels: new Map() })
  const chapter = roots[0].children[0].children[0]
  assert.equal(chapter.nodes.size, 3)
  const [one, two] = chapter.children
  assert.deepEqual([one.title, two.title], ['实验 · 提纯', '实验'])
  const nested = one.children[0].children[0]
  const other = two.children[0].children.find(r => r.node.topic === '误差')
  assert.equal(nested.node, other.node)
  assert.equal(nested.node.excluded, true)
  assert.notEqual(nested.step.key, other.step.key)
  assert.equal(one.materials.length, 2)
  assert.equal(two.materials.length, 2)
  assert.notEqual(nested.step.materials[0].id, other.step.materials[0].id)
  assert.equal(locate(routes, other.node, { key: other.step.key, id: other.node.id }, ''), other.step)
})
