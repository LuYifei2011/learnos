import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../fixtures/server.js'
import { studyLookup, studyPracticeSource } from '../server/assistantStudy.js'

test('scoped lookup joins personal practice and confirmed exams and hands an eligible paper to planning', async t => {
  let core
  const exam = { title: '化学期中', items: [
    { number: '1', subject: '化学', topic: '溶解度', outcome: 'wrong', evidence: '把溶剂质量当成了溶液质量' },
    { number: '2', subject: '化学', topic: '蒸馏', outcome: 'correct', evidence: '答对' },
  ] }
  const { client, db } = await setup(t, (_app, _db, _dir, c) => {
    core = c
    return { ask: () => JSON.stringify({ reply: '请核对考卷', exam }) }
  })
  const owner = client(), reader = client()
  const a = await owner('/register', { username: 'teacher', password: 'test-pass' })
  const b = await reader('/register', { username: 'reader', password: 'test-pass' })
  const space = await owner('/spaces', { name: '化学班' })
  await reader('/join', await owner('/spaces/' + space.id + '/invite', { role: 'viewer' }))
  const records = (kind, filters = {}, user = b.user) => studyLookup(db, core, user.id, [space], { kind, ...filters })
  const material = await owner('/spaces/' + space.id + '/materials', {
    subject: '化学', title: '溶液中的离子', tags: ['电解质'],
    question: { mode: 'single', kind: '单选题', prompt: '氯化钠是哪种物质？', options: ['电解质', '非电解质'], answer: 'A' },
  })
  const { item, session } = await reader('/study/' + space.id, { materialId: material.id, config: { count: 1 } })
  assert.equal(records('unfinished', { subject: '化学' }).items[0].target.sessionId, session.id)
  const { revision } = await reader('/items/' + item.id, {
    revision: 0, saveId: 'a', state: { ...item.state, answer: 'B' },
  }, 'PUT')
  await reader('/items/' + item.id + '/grade', { revision, local: true })
  assert.equal(records('unfinished').total, 0)
  const chat = await reader('/assistant/' + space.id, { requestId: 'paper', message: '分析这张考卷', exam: true })
  assert.equal(records('exams').total, 0)
  const endpoint = '/assistant/' + space.id + '/' + chat.id + '/exam'
  const saved = await reader(endpoint, {
    ...chat.pairs[0].exam, confirmed: true, requestId: 'paper',
  }, 'PUT')
  await reader(endpoint, { requestId: 'paper', revision: saved.revision, action: 'attribute',
    subject: '化学', number: '1', attribution: { codes: ['concept'] } }, 'PUT')

  const wrong = records('mistakes')
  assert.equal(wrong.total, 2)
  assert.equal(records('mistakes', { keyword: '氯化钠' }).items[0].target.position, 0)
  assert.equal(records('mistakes', { subject: '物理' }).total, 0)
  assert.equal(records('mistakes', {}, a.user).total, 0)
  assert.equal(studyLookup(db, core, b.user.id, [], { kind: 'mistakes' }).total, 0)
  assert.throws(() => studyLookup(db, core, b.user.id, a.spaces, { kind: 'mistakes' }), { status: 404 })

  const papers = records('exams', { keyword: '溶解度' })
  assert.deepEqual(studyPracticeSource(papers, papers.items[0].key, space.id), {
    examRef: { threadId: chat.id, requestId: 'paper', revision: saved.revision },
  })
  assert.equal(studyPracticeSource(papers, papers.items[0].key, b.spaces[0].id), undefined)
  assert.equal(studyPracticeSource(papers, 'invented', space.id), undefined)
  assert.equal(records('review', { subject: '化学', keyword: '溶解度' }).items[0].target.threadId, chat.id)
  await reader('/roadmap/' + space.id + '/study', { subject: '化学', topic: '溶解度', excluded: true })
  assert.equal(records('mistakes', { keyword: '溶解度' }).items[0].unstudied, true)
  assert.equal(records('exams').items[0].practiceSource, undefined)
  assert.equal(records('review', { keyword: '溶解度' }).total, 0)
})

test('assistant uses one scoped lookup, pages through evidence and binds a practice proposal to the confirmed paper', async t => {
  const inputs = []
  const exam = { title: '阶段检测', items: Array.from({ length: 13 }, (_, i) => ({
    number: String(i + 1), subject: '数学', topic: '分数', outcome: 'wrong', evidence: '分母计算有误',
  })) }
  const { client } = await setup(t, () => ({ ask(_id, input) {
    const data = JSON.parse(input.prompt)
    inputs.push(data)
    if (data.message === '上传考卷') return JSON.stringify({ reply: '请核对', exam })
    if (!data.study) return JSON.stringify({ studyQuery: { kind: 'mistakes', subject: '数学',
      offset: data.message === '下一页' ? 12 : 0 }, ...(data.message === '按课堂笔记补练' ? { searchQueries: ['通分法'] } : {}) })
    if (data.message === '重复查询') return JSON.stringify({ studyQuery: { kind: 'review' } })
    return JSON.stringify({ reply: '请核对错题', practice: { request: '用原卷错因出变式', sourceKey: data.study.items[0]?.key } })
  } }))
  const learner = client()
  const space = (await learner('/me')).spaces[0].id
  const path = '/assistant/' + space
  const paper = await learner(path, { exam: true, message: '上传考卷', requestId: 'exam' })
  const saved = await learner(path + '/' + paper.id + '/exam', { ...paper.pairs[0].exam, confirmed: true, requestId: 'exam' }, 'PUT')
  const blocked = await learner(path, { message: '查我的错题', requestId: 'closed' })
  assert.equal(inputs.length, 2)
  assert.equal(inputs.at(-1).learning, null)
  assert.equal(blocked.pairs[0].needsStudyScope, true)
  assert.equal(blocked.pairs[0].study, undefined)

  const material = await learner('/spaces/' + space + '/materials', { title: '通分法', body: '找最小公分母。' })
  const body = { message: '按课堂笔记补练', search: true, scope: 'space', requestId: 'query' }
  const chat = await learner(path, body)
  assert.deepEqual(await learner(path, body), chat)
  const [pair] = chat.pairs
  assert.equal(inputs.length, 4)
  assert.equal(pair.study.total, 13)
  assert.equal(pair.study.items.length, 12)
  assert.deepEqual(inputs.at(-1).sources.map(m => m.id), [material.id])
  assert.equal(inputs.at(-1).study.items[0].canPracticeFromPaper, true)
  assert.equal(inputs.at(-1).study.items[0].target, undefined)
  assert.deepEqual(pair.practice.examRef, { threadId: paper.id, requestId: 'exam', revision: saved.revision })
  assert.equal(pair.practice.worksheet, true)
  assert.equal(pair.practice.count, null)
  assert.deepEqual(await learner('/study/' + space), [])
  const more = await learner(path, { id: chat.id, requestId: 'more', scope: 'space', message: '下一页' })
  const next = more.pairs.at(-1).study
  assert.equal(inputs.at(-1).history[0].studyPage.shown, 12)
  assert.equal(next.items.length, 1)
  assert.equal(new Set([...pair.study.items, ...next.items].map(i => i.number)).size, 13)
  await assert.rejects(learner(path, { id: chat.id, requestId: 'bad', scope: 'space', message: '重复查询' }), { status: 502 })
  assert.deepEqual(await learner(path + '/' + chat.id), more)
  await learner(path + '/' + paper.id + '/exam', { requestId: 'exam', revision: saved.revision, confirmed: false }, 'PUT')
  await assert.rejects(learner('/planning/' + space, pair.practice), { status: 409 })
})

test('revoking a source space while the final model call is pending prevents saving the result in another space', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers(), finish = Promise.withResolvers()
  const { client } = await setup(t, () => ({ async ask(_id, input) {
    const data = JSON.parse(input.prompt)
    if (!data.study) return JSON.stringify({ studyQuery: { kind: 'unfinished' } })
    started.resolve(data.study.items.map(i => i.title))
    await finish.promise
    return JSON.stringify({ reply: '这组练习尚未完成。' })
  } }))
  const owner = client(), reader = client()
  await owner('/register', { username: 'owner', password: 'test-pass' })
  const { user, spaces } = await reader('/register', { username: 'learner', password: 'test-pass' })
  const { id } = await owner('/spaces', { name: '共享班级' })
  await reader('/join', await owner('/spaces/' + id + '/invite', { role: 'viewer' }))
  const material = await owner('/spaces/' + id + '/materials', { title: '等分纸条',
    question: { kind: '单选题', mode: 'single', prompt: '一个整体等分两份，每份是几分之一？', options: ['二分之一','三分之一'], answer: 'A' } })
  await reader('/study/' + id, { materialId: material.id, config: { count: 1 } })
  const path = '/assistant/' + spaces[0].id
  const pending = reader(path, { message: '所有空间还有什么没做完？', requestId: 'delayed', scope: 'all' })
  try {
    assert.deepEqual(await started.promise, ['等分纸条'])
    await owner('/spaces/' + id + '/members/' + user.id, undefined, 'DELETE')
  } finally {
    finish.resolve()
  }
  await assert.rejects(pending, { status: 404 })
  assert.deepEqual(await reader(path), [])
})

test('a single turn follows study evidence into the library and can consult a second record type', async t => {
  const calls = []
  const { client } = await setup(t, () => ({ ask(_, input) {
    const d = JSON.parse(input.prompt); calls.push(d)
    if (d.message === '上传') return JSON.stringify({reply:'核对', exam:{title:'阶段检测',items:[
      { number:'1', subject:'数学', topic:'通分法', outcome:'wrong', evidence:'分母有误' }]}})
    if (!d.study) return JSON.stringify({studyQuery:{kind:'mistakes'}})
    if (!d.sources.length) return JSON.stringify({searchQueries:[d.study.items[0].topic]})
    if (d.study.kind === 'mistakes') return JSON.stringify({studyQuery:{kind:'unfinished'}})
    return JSON.stringify({reply:'依据已核对，请检查方案。', citations:[d.sources[0].id],
      practice:{request:'按原卷出变式',sourceKey:d.priorStudies[0].items[0].key}})
  } }))
  const learner=client(), space=(await learner('/me')).spaces[0].id, room='/assistant/'+space
  const m=await learner('/spaces/'+space+'/materials',{title:'通分法',body:'先找公分母。'})
  const paper=await learner(room,{message:'上传',exam:true,requestId:'paper'})
  const saved=await learner(room+'/'+paper.id+'/exam',{...paper.pairs[0].exam,confirmed:true,requestId:'paper'},'PUT')
  const {pairs}=await learner(room,{scope:'space',search:true,message:'根据错题查课堂资料，看看有没有没完成的练习，再按原卷补练。',requestId:'chain'})
  assert.equal(calls.length,5)
  assert.equal(pairs.length,1)
  assert.deepEqual([pairs[0].priorStudies[0].kind,pairs[0].study.kind],['mistakes','unfinished'])
  assert.deepEqual(pairs[0].citations,[{id:m.id,title:m.title}])
  assert.deepEqual(pairs[0].practice.examRef,{threadId:paper.id,requestId:'paper',revision:saved.revision})
})
