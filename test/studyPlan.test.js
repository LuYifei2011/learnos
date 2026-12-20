import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'

const clock = { timeZone: 'Asia/Shanghai' }
const exercise = (subject, topic) => ({
  subject, title: topic, tags: [topic],
  question: { kind: '判断', mode: 'single', prompt: topic + '的判断题', options: ['对', '错'], answer: 'A' },
})

async function submit(user, item, answer) {
  const url = '/items/' + item.id
  const { revision } = await user(url, {
    saveId: item.id, revision: item.revision, state: { ...item.state, answer },
  }, 'PUT')
  return user(url + '/grade', { revision, local: true })
}

async function diagnosticGoal(user, spaceId, topics) {
  const path = '/roadmap/' + spaceId + '/day'
  const { map, plan } = await user(path, clock)
  const ids = new Map(map.nodes.map(n => [n.topic, n.id]))
  const key = name => ids.get(name)
  const goal = { id: 'private_final', name: '私密月考', date: plan.today, topicIds: topics.map(key) }
  const settings = { ...plan.settings, minutes: 20, weekendMinutes: 20, goals: [goal] }
  await user(path, { ...clock, version: plan.version, settings }, 'PUT')
  const start = (...names) => user('/study/' + spaceId, {
    diagnostic: { ...clock, goalId: goal.id, topicIds: names.map(key) },
  })
  return { goal, start }
}

test('a viewer can keep private exam goals, reject stale edits and handle changes in shared material', async t => {
  let duringGeneration, calls = 0
  const { client } = await setup(t, () => ({
    ready: () => true,
    async ask() {
      calls++
      await duringGeneration?.()
      return JSON.stringify(exercise('物理', '弹力'))
    },
  }))
  const teacher = client(), learner = client()
  await teacher('/register', { username: 'teacher', password: 'test-pass' })
  const me = await learner('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await teacher('/spaces', { name: '班级' })
  const space = '/spaces/' + id
  const path = '/roadmap/' + id + '/day'
  await assert.rejects(learner(path, clock), { status: 404 })
  await learner('/join', await teacher(space + '/invite', { role: 'viewer' }))
  const material = await teacher(space + '/materials', exercise('物理', '弹力'))
  await teacher(space + '/materials', exercise('数学', '函数'))
  const { map, plan } = await learner(path, clock)
  const topicIds = [map.nodes.find(n => n.topic === '弹力').id]
  const goal = { id: 'exam1', name: '物理期末', date: plan.today, topicIds }
  const save = (version, exam) => learner(path, {
    ...clock, version, settings: { ...plan.settings, minutes: 25, weekendMinutes: 25, priority: '数学', goals: [exam] },
  }, 'PUT')
  await assert.rejects(save(plan.version, { ...goal, date: '2099-02-29' }), { status: 400 })
  await assert.rejects(save(plan.version, { ...goal, topicIds: ['foreign'] }), { status: 400 })
  const saved = await save(plan.version, goal)
  assert.deepEqual(saved.plan.tasks.map(t => t.topic), ['弹力'])
  await assert.rejects(save(plan.version, { ...goal, name: '旧设置' }), { status: 409 })
  assert.deepEqual((await teacher(path, clock)).plan.goals, [])
  assert.deepEqual((await learner('/roadmap/' + me.spaces[0].id + '/day', clock)).plan.goals, [])
  const study = '/study/' + id
  const input = { diagnostic: { ...clock, goalId: goal.id, topicIds } }
  await assert.rejects(teacher(study, input), { status: 409 })
  const outside = map.nodes.find(n => n.topic === '函数').id
  await assert.rejects(learner(study, { diagnostic: { ...input.diagnostic, topicIds: [outside] } }), { status: 409 })
  await assert.rejects(learner(study, { ...input, config: { source: 'bank' } }), { status: 400 })
  assert.equal(calls, 0, 'invalid selections are rejected before generation')
  const renamed = { ...goal, name: '物理期中' }
  duringGeneration = () => save(saved.plan.version, renamed)
  await assert.rejects(learner(study, input), { status: 409 })
  duringGeneration = () => teacher(space + '/materials/' + material.id + '?revision=' + material.revision, undefined, 'DELETE')
  await assert.rejects(learner(study, input), { status: 409 })
  assert.deepEqual(await learner(study), [], 'changed goals and removed topics must not leave stale practices')
  duringGeneration = null
  await assert.rejects(learner(study, input), { status: 409 })
  assert.equal(calls, 2, 'a missing topic is rejected before contacting the model again')
  const result = (await learner(path, clock)).plan
  assert.equal(result.goals[0].missing, 1)
  assert.deepEqual(result.tasks, [])
  assert.deepEqual(result.settings.goals, [renamed])
})

test('an exam diagnostic asks one new question per chosen gap and returns to the private goal', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T23:59:00+08:00') })
  const calls = []
  let repeated
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, input) {
      calls.push(input)
      const { subject, topic } = JSON.parse(input.prompt).config
      const reply = exercise(subject, topic)
      if (repeated) reply.question = { ...repeated, options: ['错', '对'], answer: 'B' }
      return JSON.stringify(reply)
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const study = '/study/' + id, path = '/roadmap/' + id
  const day = () => user(path + '/day', clock)
  const subject = '物理'
  const materials = '/spaces/' + id + '/materials'
  const old = await user(materials, exercise(subject, '功'))
  for (const topic of ['速度', '位移', '摩擦力']) await user(materials, { subject, title: topic, tags: [topic] })
  await user(materials, exercise('数学', '函数'))
  const prior = await user(study, { materialId: old.id, config: { count: 1 } })
  await submit(user, prior.item, 'A')
  const { goal, start } = await diagnosticGoal(user, id, ['速度', '位移', '摩擦力', '函数'])
  await user(path + '/study', { ...clock, subject, topic: '摩擦力', excluded: true })
  await assert.rejects(start('速度', '函数'), { status: 400 })
  await assert.rejects(start('速度', '速度'), { status: 400 })
  await assert.rejects(start('摩擦力'), { status: 409 })
  assert.equal(calls.length, 0)

  // Reordering a previous question's options and changing its label does not make it new.
  repeated = prior.item.question
  await assert.rejects(start('位移'), { status: 502 })
  assert.equal((await user(study)).length, 1)
  repeated = null
  const { item, session } = await start('位移', '速度')
  assert.equal(session.diagnosticGoalId, goal.id)
  const listed = await user(study)
  assert.deepEqual(listed.filter(s => s.diagnosticGoalId === goal.id).map(s => s.id), [session.id])
  assert.equal(session.config.count, 2)
  assert.equal(item.tags[0], '位移')
  assert.equal((await day()).plan.goals[0].covered, 0)
  await submit(user, item, 'B')
  assert.equal((await day()).plan.goals[0].covered, 1)
  await assert.rejects(start('位移'), { status: 409 })
  const open = () => user('/practice/' + session.id + '/open', { position: 1 })
  repeated = item.question
  await assert.rejects(open(), { status: 502 })
  const resumed = await user('/practice/' + session.id)
  assert.equal(resumed.session.diagnosticGoalId, goal.id)
  assert.equal(resumed.item.result.correct, false)
  repeated = null
  const next = await open()
  assert.equal(next.item.tags[0], '速度')
  const done = await submit(user, next.item, 'A')
  assert.equal(done.session.diagnosticGoalId, goal.id)
  const result = (await day()).plan.goals[0]
  assert.deepEqual([result.covered, result.total, result.excluded], [2, 3, 1])
  const retry = await user('/items/' + item.id + '/retry', {})
  assert.ok(!retry.session.diagnosticGoalId)
  const single = await start('函数')
  assert.equal(single.session.config.count, 1)
  assert.equal(single.item.tags[0], '函数')
  const prompts = JSON.stringify(calls)
  for (const value of [goal.id, goal.name, goal.date, ...goal.topicIds]) assert.ok(!prompts.includes(value))
  t.mock.timers.tick(60_000)
  await assert.rejects(start('函数'), { status: 409 })
  assert.equal(calls.length, 5, 'each accepted request asks once, including the two duplicate responses')
})

test('diagnostic limits count selected topics and their names including the subject', async t => {
  const subject = '数学'
  const names = Array.from({ length: 99 }, (_, i) => String(i).padStart(60, '甲'))
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask: () => JSON.stringify(exercise(subject, names[0])),
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  // 99 × 60 + 2 leaves exactly 58 characters for the last topic.
  const topics = [...names, '乙'.repeat(58), '丙'.repeat(59), '角', '边']
  await user('/spaces/' + id + '/import', { items: topics.map(title => ({ title, subject, tags: [title] })) })
  const { start } = await diagnosticGoal(user, id, topics)
  await assert.rejects(start(...names, '角', '边'), { status: 400 })
  await assert.rejects(start(...names, '丙'.repeat(59)), { status: 400 })
  const { session } = await start(...names, '乙'.repeat(58))
  assert.equal(session.config.count, 100)
  assert.equal(session.items.length, 1, 'only the first question is generated at launch')
})

test('daily progress survives re-ranking, matches the local day and links unfinished retries', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-19T15:59:00Z') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id
  const read = async () => (await user(path + '/day', clock)).plan
  const subject = '物理'
  for (const topic of ['弹力', '摩擦力']) await user('/spaces/' + id + '/materials', exercise(subject, topic))
  const { map, plan } = await user(path + '/day', clock)
  const exam = { id: 'final', name: '期末', date: '2026-12-20', topicIds: map.nodes.map(n => n.id) }
  const settings = { ...plan.settings, minutes: 12, weekendMinutes: 12, goals: [exam] }
  await user(path + '/day', { ...clock, version: plan.version, settings }, 'PUT')
  const task = (await read()).tasks.find(t => t.topic === '弹力')
  const study = '/study/' + id
  const config = { subject, topic: task.topic, source: 'bank', primaryOnly: true, count: 1 }
  const first = await user(study, { config, taskKey: task.key })
  assert.equal((await read()).tasks.find(t => t.id === task.id).sessionId, first.session.id)
  await submit(user, first.item, 'B')
  const exclude = { subject, topic: '摩擦力', excluded: true }
  await assert.rejects(user(path + '/study', { ...exclude, timeZone: 'Invalid' }), { status: 400 })
  assert.equal((await read()).goals[0].total, 2)
  const { plan: after } = await user(path + '/study', { ...clock, ...exclude })
  assert.deepEqual(after.tasks.map(t => [t.key, t.completed]), [[task.key, 1]])
  assert.equal(after.goals[0].covered, 1)
  assert.equal(after.goals[0].weak, 1)
  assert.equal(after.goals[0].excluded, 1)

  t.mock.timers.tick(60_000)
  const next = await read()
  assert.equal(next.goals[0].days, 0)
  assert.equal(next.tasks[0].completed, 0)
  assert.equal(next.tasks[0].retryId, first.item.id)
  const retry = await user(study + '/retry', { itemIds: [first.item.id], taskKey: next.tasks[0].key })
  await user(study, { config })
  assert.equal((await read()).tasks[0].sessionId, retry.session.id)
  await submit(user, retry.item, 'A')
  const completed = (await read()).tasks[0]
  assert.equal(completed.completed, 1)
  assert.equal(completed.last.sessionId, retry.session.id)
  t.mock.timers.tick(86_400_000)
  assert.equal((await read()).goals[0].days, -1)
})

test('a frozen retry survives new practice but drops a disputed or corrected source', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T23:59+08:00') })
  const { client } = await setup(t, () => ({ ready: () => true }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const tasks = async () => (await user('/roadmap/' + id + '/day', clock)).plan.tasks
  const material = await user('/spaces/' + id + '/materials', exercise('物理', '功'))
  const problem = exercise('物理', '功')
  problem.question.prompt = '关于功的另一道判断题'
  const variant = await user('/spaces/' + id + '/materials', problem)
  await user('/spaces/' + id + '/materials', exercise('物理', '力'))
  const { item } = await user('/study/' + id, { materialId: material.id, config: { count: 1 } })
  const graded = await submit(user, item, 'B')
  t.mock.timers.tick(60_000)
  const before = await tasks()
  const retry = before.find(row => row.retryId === item.id)
  const other = before.find(row => row.topic === '力')
  const drill = await user('/study/' + id, {
    materialId: variant.id, config: { subject: '物理', topic: '功', count: 2 }, taskKey: retry.key,
  })
  await submit(user, drill.item, 'A')
  const active = (await tasks()).find(row => row.key === retry.key)
  assert.deepEqual([active.sessionId, active.completed, active.count], [drill.session.id, 1, 3])
  const correct = (view, action) => user('/items/' + item.id + '/correction', {
    revision: view.item.revision, category: '参考答案', ...action,
  })
  const disputed = await correct(graded, { action: 'report', excluded: true })
  assert.deepEqual((await tasks()).map(t => t.key), [other.key])
  const original = await correct(disputed, { action: 'restore' })
  assert.equal((await tasks()).find(row => row.topic === '功').retryId, item.id)
  await correct(original, { action: 'resolve', decision: 'correct' })
  assert.deepEqual((await tasks()).map(t => t.key), [other.key])
})

test('next-week hours preserve today, account for holiday and school exceptions, then expire locally', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T23:59+08:00') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const read = async () => (await user(path, clock)).plan
  const save = async (version, values) => (await user(path, { ...clock, version, ...values }, 'PUT')).plan
  await user('/spaces/' + id + '/materials', exercise('数学', '函数'))
  await user('/spaces/' + id + '/materials', exercise('物理', '功'))
  const { map, plan } = await user(path, clock)
  const goals = [{ id: 'final', name: '期末', date: '2027-01-04', topicIds: map.nodes.map(n => n.id) }]
  const settings = { minutes: 8, weekendMinutes: 12, priority: '数学', goals, dayOverrides: { '2027-01-02': 'work' } }
  const regular = await save(plan.version, { settings })
  assert.equal(regular.tasks[0].subject, '数学')
  const week = { start: '2026-12-28', hours: { minutes: 5, weekendMinutes: 20, priority: '物理' } }
  const saved = await save(regular.version, { week })
  assert.deepEqual(saved.tasks, regular.tasks)
  // Sunday 12 min, then five short days (4 usable each), two days off
  // including New Year's Day (20 each), and the following Monday (8).
  assert.equal(saved.goals[0].availableMinutes, 80)
  await assert.rejects(save(regular.version, { settings }), { status: 409 })
  t.mock.timers.tick(60_000)
  await assert.rejects(save(saved.version, { week }), { status: 409 })
  const monday = await read()
  assert.deepEqual(monday.tasks.map(t => t.subject), ['物理'])
  assert.equal(monday.minutes, 5)
  const next = await save(monday.version, { week: { ...week, start: '2027-01-04' } })
  const back = await save(next.version, { week: { start: '2027-01-04', hours: null } })
  assert.equal(back.minutes, 5)
  await save(back.version, { settings })
  t.mock.timers.tick(4 * 86_400_000)
  assert.equal((await read()).minutes, 20)
  t.mock.timers.tick(86_400_000)
  assert.equal((await read()).minutes, 5)
  t.mock.timers.tick(2 * 86_400_000)
  const expired = await read()
  assert.equal(expired.minutes, 8)
  assert.equal(expired.tasks[0].subject, '数学')
  assert.deepEqual(expired.settings.goals, goals)
})

test('the weekend budget starts at local midnight and requires both durations on save', async t => {
  // At midnight in Tokyo it is still Friday in both Shanghai and UTC.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T14:59:00Z') })
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const timeZone = 'Asia/Tokyo'
  const read = async () => (await user(path, { timeZone })).plan
  const save = (version, durations) => user(path, {
    timeZone, version, settings: { priority: '', goals: [], dayOverrides: {}, ...durations },
  }, 'PUT')
  for (const topic of ['速度', '位移', '加速度', '时间']) {
    await user('/spaces/' + id + '/materials', exercise('物理', topic))
  }

  const { version } = await read()
  await assert.rejects(save(version, { minutes: 5, weekendMinutes: 241 }), { status: 400 })
  await save(version, { minutes: 5, weekendMinutes: 12 })
  assert.equal((await read()).tasks.length, 1)
  t.mock.timers.tick(60_000)
  const saturday = await read()
  assert.equal(saturday.tasks.length, 3)
  await assert.rejects(save(saturday.version, { minutes: 8 }), { status: 400 })
  await save(saturday.version, { minutes: 5, weekendMinutes: 12, dayOverrides: { [saturday.today]: 'work' } })
  assert.equal((await read()).tasks.length, 1)
  t.mock.timers.tick(86_400_000)
  assert.equal((await read()).tasks.length, 3)
})

test('stored plans upgrade once saved and explicit day types override the mainland calendar', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-31T16:00:00Z') })
  const { client, db } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const path = '/roadmap/' + id + '/day'
  const read = async () => (await user(path, clock)).plan
  async function save(dayOverrides) {
    const { version } = await read()
    const settings = { minutes: 20, weekendMinutes: 60, priority: '', goals: [], dayOverrides }
    await user(path, { ...clock, version, settings }, 'PUT')
    return (await read()).minutes
  }

  // New Year's Day is a Friday off. Jan 31 is a Sunday worked for Spring Festival.
  assert.equal(await save({}), 60)
  const old = { minutes: 20, priority: '', goals: [], swappedDates: ['2027-01-01', '2027-01-31'] }
  db.prepare('UPDATE study_plans SET settings=? WHERE spaceId=?').run(JSON.stringify(old), id)
  const { settings } = await read()
  assert.equal(settings.weekendMinutes, 20)
  assert.deepEqual(settings.dayOverrides, { '2027-01-01': 'rest', '2027-01-31': 'work' })
  assert.ok(!('swappedDates' in settings))
  await assert.rejects(save(undefined), { status: 400 })
  assert.equal(await save({ '2027-01-01': 'work', '2027-01-31': 'rest' }), 20)
  const stored = JSON.parse(db.prepare('SELECT settings FROM study_plans WHERE spaceId=?').get(id).settings)
  assert.ok(!('swappedDates' in stored))
  t.mock.timers.tick(30 * 86_400_000)
  assert.equal((await read()).minutes, 60)
  assert.equal(await save({}), 20)
})

test('exam focus is private to each goal, validated against its scope and cleared on deselection', async t => {
  const { client } = await setup(t)
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  for (const topic of ['弹力', '重力', '摩擦力']) await user('/spaces/' + id + '/materials', exercise('物理', topic))
  const path = '/roadmap/' + id + '/day'
  const { map, plan } = await user(path, clock)
  const [a, b, c] = map.nodes.map(n => n.id)
  const exam = { id: 'first', name: '月考', date: plan.today, topicIds: [a, b] }
  const other = { ...exam, id: 'second', name: '期末', date: '2099-01-01', focus: { [a]: 2 } }
  const save = (version, goal) => user(path, {
    ...clock, version, settings: { ...plan.settings, goals: [goal, other] },
  }, 'PUT')
  for (const focus of [{ [c]: 2 }, { [a]: 3 }, { [a]: '1' }, [], null])
    await assert.rejects(save(plan.version, { ...exam, focus }), { status: 400 })
  const marked = { ...exam, focus: { [b]: 2, [a]: 1 } }
  await save(plan.version, marked)
  const { plan: saved } = await user(path, clock)
  assert.deepEqual(saved.settings.goals, [marked, other])
  assert.equal(saved.tasks[0].id, b)
  const narrowed = await save(saved.version, { ...exam, topicIds: [a] })
  assert.deepEqual(narrowed.plan.settings.goals[0].focus, { [a]: 1 })
  const cleared = await save(narrowed.plan.version, { ...exam, focus: {} })
  assert.deepEqual(cleared.plan.settings.goals, [exam, other])
})

test('combined practice links and advances each selected daily task once, while correction and exam coverage follow the same attempt', async t => {
  const calls = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, input) {
      calls.push(input)
      const { subject, topics, kind } = JSON.parse(input.prompt).config
      return JSON.stringify({
        title: '刹车过程', subject, tags: topics, topicUses: topics.map(topic => '在制动过程中计算' + topic),
        question: { kind, mode: 'multiple', prompt: '选择正确的判断' + calls.length, options: ['甲','乙','丙'],
          answer: ['A', 'B'], solution: '由制动时间求出末速度及位移。' },
      })
    },
  }))
  const user = client()
  const { id } = (await user('/me')).spaces[0]
  const subject = '物理', topics = ['速度', '位移', '加速度']
  for (const topic of topics) await user('/spaces/' + id + '/materials', { subject, title: topic, tags: [topic] })
  const { goal } = await diagnosticGoal(user, id, topics)
  const day = async () => (await user('/roadmap/' + id + '/day', clock)).plan
  const study = '/study/' + id
  const { tasks } = await day()
  const taskKey = tasks.slice(0, 2).map(t => t.key)
  const config = { subject, topics: tasks.slice(0, 2).map(t => t.topic), source: 'generate', count: 1, mix: 'combined', kind: '多选题' }
  const { item, session } = await user(study, { config, taskKey })
  const pending = await day()
  assert.deepEqual(pending.tasks.filter(t => t.sessionId === session.id).map(t => t.key), taskKey)
  assert.equal(pending.goals[0].covered, 0)
  assert.deepEqual((await user('/practice/' + session.id)).item.rubric, item.rubric)
  const graded = await submit(user, item, item.question.answer)
  const result = await day()
  assert.deepEqual(result.tasks.map(t => t.completed), [1, 1, 0])
  assert.equal(result.goals[0].covered, 2)
  assert.equal(result.coach.pace.count, 1)
  assert.deepEqual(result.tasks.slice(0, 2).map(t => t.last.sessionId), [session.id, session.id])
  const diagnostic = { ...clock, goalId: goal.id, topicIds: goal.topicIds, combinedKind: config.kind }
  await assert.rejects(user(study, { diagnostic }), { status: 409 })
  await user('/items/' + item.id + '/correction', {
    revision: graded.item.revision, action: 'report', category: '题干歧义', excluded: true,
  })
  const corrected = await day()
  assert.equal(corrected.goals[0].covered, 0)
  assert.deepEqual(corrected.tasks.map(t => t.completed), [0, 0, 0])
  const exam = await user(study, { diagnostic })
  assert.equal(exam.session.diagnosticGoalId, goal.id)
  assert.equal(exam.session.config.count, 1)
  await submit(user, exam.item, exam.item.question.answer)
  assert.equal((await day()).goals[0].covered, 3)
  for (const key of [goal.id, goal.name, ...goal.topicIds, ...taskKey]) assert.ok(!JSON.stringify(calls).includes(key))
})

test('a smart diagnostic resumes with the same non-adjacent groups and only counts answered questions', async t => {
  const calls = []
  const { client } = await setup(t, () => ({
    ready: () => true,
    ask(_, input) {
      calls.push(input)
      const data = JSON.parse(input.prompt)
      if (!data.config) return JSON.stringify({ groups: [[3,1], [2]].map(points => ({ points, kind: '单选题', goal: '摸底' })) })
      const { subject, topics, topic, kind } = data.config
      return JSON.stringify({
        subject, tags: topics, title: topic, topicUses: topics.map(t => '计算' + t),
        question: { ...exercise(subject, topic).question, kind, solution: '根据定义计算。' },
      })
    },
  }))
  const user = client(), id = (await user('/me')).spaces[0].id
  const topics = ['速度', '功', '加速度']
  for (const topic of topics) await user('/spaces/' + id + '/materials', exercise('物理', topic))
  const { goal } = await diagnosticGoal(user, id, topics)
  const day = async () => (await user('/roadmap/' + id + '/day', clock)).plan
  const { session, item } = await user('/study/' + id, {
    diagnostic: { ...clock, goalId: goal.id, topicIds: goal.topicIds, mix: 'smart' },
  })
  assert.equal(session.config.count, 2)
  assert.deepEqual(item.tags, ['加速度', '速度'])
  await submit(user, item, 'B')
  assert.equal((await day()).goals[0].covered, 2)
  const next = await user('/practice/' + session.id + '/open', { position: 1 })
  assert.deepEqual(next.item.tags, ['功'])
  await submit(user, next.item, 'A')
  const result = await day()
  assert.equal(result.goals[0].covered, 3)
  assert.equal(result.coach.pace.count, 2)
  assert.equal(calls.length, 3)
  for (const key of [goal.id, goal.name, ...goal.topicIds]) assert.ok(!JSON.stringify(calls).includes(key))
})
