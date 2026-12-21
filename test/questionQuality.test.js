import test from 'node:test'
import assert from 'node:assert/strict'
import { blueprint, layoutSummary } from '../shared/questionBlueprint.js'
import { assessment, reviewQuestions, originalFigure, includesFigure } from '../server/questionQuality.js'
import { pickQuestion, generateWorksheet } from '../server/tutor.js'
import { setup } from '../fixtures/server.js'

const config = { subject: '数学', topic: '加法', kind: '单选题', level: '中等', count: 3, source: 'generate', independentReview: true }
const sample = n => ({ title: '私有标题', subject: '数学', tags: ['加法'], question: {
  mode: 'single', kind: '单选题', prompt: n + '+1 等于多少？', level: '中等',
  answer: 'B', solution: '私有解析', options: ['0', String(n + 1)],
} })
const solved = (number, answer = 'B', level = '中等') => ({ number, valid: true, answer, level, basis: '已计算' })
const ctx = { previous: [], currentItems: [], materials: [], history: [], config, checkSource() {},
  core: { space() {}, validateQuestion: q => q, fileContext: () => ({ files: [], images: [], urls: [] }) } }

test('blind review receives only the displayed question and matching images and independently compares written work', async () => {
  const snapshot = sample(1)
  snapshot.rubric = [{ criterion: '私有评分依据' }]
  snapshot.question = { mode: 'text', kind: '解答题', prompt: '计算', answer: '私有答案', solution: '私有解析',
    blocks: [{ type: 'image', url: '/pic', answer: '私有答案' }] }
  const calls = []
  const issues = await reviewQuestions([{ number: 7, snapshot }], ['/pic', '/hidden'], async (_, data) => {
    calls.push(data.stage)
    assert.deepEqual(data.urls, ['/pic'])
    if (data.stage === 'solve') {
      assert.ok(!JSON.stringify(data).includes('私有'))
      return { items: [solved(7, '1/2')] }
    }
    assert.equal(data.items[0].reference, '私有答案')
    assert.equal(data.items[0].independent, '1/2')
    return { items: [{ number: 7, valid: false, basis: '两份结论不一致' }] }
  })
  assert.deepEqual(calls, ['solve', 'compare'])
  assert.match(issues[0], /冲突/)
})

test('review errors, missing keys and a two-band difficulty mismatch never pass silently', async () => {
  const review = r => reviewQuestions([{ number: 2, snapshot: sample(1), level: '基础' }], [], () => ({ items: [r] }))
  await assert.rejects(review(solved(1)), /题号/)
  assert.match((await review(solved(2, 'B', '进阶')))[0], /进阶/)
  assert.match((await review(solved(2, 'A')))[0], /不一致/)
  const tasks = []
  await assert.rejects(pickQuestion({ ...ctx, ai: { ask(_, { task }) {
    tasks.push(task)
    return JSON.stringify(task === 'review' ? { items: [solved(1, 'A')] } : sample(1))
  } } }), /尚未创建/)
  assert.deepEqual(tasks, ['practice', 'review', 'practice', 'review'])
})

test('the opening item passes blind review before commit, and only the rejected suffix is regenerated', async () => {
  const published = [], batches = []
  const opened = Promise.withResolvers()
  await generateWorksheet({ ...ctx, config: { ...config, worksheet: true }, onItem(s, i) {
    published.push([i, s.question.prompt])
    opened.resolve()
  }, ai: { async ask(_, { task, prompt, onDelta }) {
    const data = JSON.parse(prompt)
    if (task === 'review') {
      assert.ok(!prompt.includes('私有'))
      return JSON.stringify({ items: data.items.map(q => solved(q.number, q.number === 2 && batches.length === 1 ? 'A' : 'B')) })
    }
    const numbers = data.slots.map(s => s.number)
    batches.push(numbers)
    const items = numbers.map(n => sample(n + (batches.length - 1) * 10))
    if (batches.length === 1) {
      onDelta('{"items":[' + JSON.stringify(items[0]) + ',')
      assert.equal(published.length, 0)
      await opened.promise
      assert.equal(published.length, 1)
    }
    return JSON.stringify({ items })
  } } })
  assert.deepEqual(batches, [[1, 2, 3], [2, 3]])
  assert.deepEqual(published, [[0, '1+1 等于多少？'], [1, '12+1 等于多少？'], [2, '13+1 等于多少？']])
})

test('blueprints span batch boundaries, keep requested levels and suppress visuals on request', () => {
  const plans = Array.from({ length: 6 }, (_, i) => blueprint({ subject: '化学' }, i, 6, '', true))
  assert.deepEqual(plans.map(p => p.suggestedLevel), ['基础', '基础', '中等', '中等', '中等', '进阶'])
  assert.equal(plans[5].suggestedKind, '解答题')
  assert.equal(layoutSummary(6, '', ''), '基础 2 题、中等 3 题、进阶 1 题。单选题 4 题、填空题 1 题、解答题 1 题')
  assert.equal(layoutSummary(6, '实验题', '进阶'), '')
  assert.match(plans[1].presentation, /读图/)
  const fixed = blueprint({ ...config, level: '进阶' }, 1, 6, '纯文字', true)
  assert.equal(fixed.suggestedLevel, undefined)
  assert.equal(fixed.suggestedKind, undefined)
  assert.equal(fixed.presentation, undefined)
  const [cue] = assessment([{ excerpt: '### 学案考法\n从曲线计算临界值\n**易错辨析** 单位换算\n![图](/fig)' }], ['/other', '/fig'])
  assert.match(cue.method, /曲线/)
  assert.match(cue.trap, /单位/)
  assert.deepEqual(cue.imageNumbers, [2])
  assert.ok(cue.skills.includes('临界与分段'))
})

test('new practice checks same-space history without sending previous answers or enrolling bank questions', async t => {
  const calls = []
  const { client } = await setup(t, () => ({ ask(_, { task, prompt }) {
    calls.push(task)
    if (task === 'review') {
      assert.ok(!prompt.includes('私有'))
      return JSON.stringify({ items: [solved(1)] })
    }
    assert.ok(!prompt.includes('私有解析'))
    const item = sample(1)
    item.question.prompt = calls.length <= 3 ? '已知一组完整的加法算式，在如下数值中选出一加一所得的正确结果。' : '一盒中原有一件物品，又放入一件，求总数。'
    return JSON.stringify({ items: [item] })
  } }))
  const user = client(), space = (await user('/me')).spaces[0].id
  for (let i = 0; i < 2; i++) {
    const { session, item } = await user('/study/' + space, { config: { ...config, count: 1, worksheet: true } })
    assert.equal(session.config.independentReview, true)
    assert.equal(item.question.answer, undefined)
    assert.equal(item.question.solution, undefined)
  }
  assert.deepEqual(calls, ['worksheet', 'review', 'worksheet', 'worksheet', 'review'])
})

for (const verb of ['必须', '应', '需']) test('reject ambiguous nested ranges with ' + verb + '满足', async () => {
  const prompts = []
  const question = { ...sample(1).question, prompt: '初速' + verb + '满足（　）',
    options: ['0 < v < 6', '4 < v < 6', '4 < v ≤ 6', '4 ≤ v < 6'] }
  const result = await pickQuestion({ ...ctx, config: { ...config, independentReview: false }, ai: {
    ask(_, { system }) {
      prompts.push(system)
      if (prompts.length === 2) question.prompt = '初速的完整取值范围是（　）'
      return JSON.stringify({ ...sample(1), question })
    },
  } })
  assert.match(prompts[1], /完整取值范围/)
  assert.equal(result.question.prompt, question.prompt)
})

test('skip a discarded written suffix and keep the explicit review opt-out through planning', async () => {
  const entries = [sample(1), sample(2)]
  entries[1].question.mode = 'text'
  const issues = await reviewQuestions(entries.map((snapshot, i) => ({ snapshot, number: i + 1 })), [], (_, data) => {
    assert.equal(data.stage, 'solve')
    return { items: [solved(1, 'A'), solved(2, '3')] }
  })
  assert.ok(issues[0])
  const { practiceSettings } = await import('../server/practice.js')
  const proposal = practiceSettings({ ...config, worksheet: true, independentReview: false }, { planning: true })
  assert.equal(practiceSettings(proposal).independentReview, false)
})

test('an explicit original figure must be displayed before the blind pass', async () => {
  const request = '把原图放进题面'
  assert.equal(originalFigure({ request: '不要使用原图' }), false)
  assert.equal(originalFigure({ request, worksheet: true, count: 5 }), false)
  assert.equal(originalFigure({ request: '每道题请使用资料中的原图', worksheet: true, count: 5 }), true)
  assert.equal(includesFigure({ prompt: '[图](/fig) 或 `![图](/fig)`' }, ['/fig']), false)
  assert.equal(includesFigure({ prompt: '', blocks: [{ type: 'image', url: '/fig' }] }, ['/fig']), true)
  const settings = { ...config, count: 1, request }
  await assert.rejects(pickQuestion({ ...ctx, config: settings }), { status: 422 })
  const tasks = []
  await pickQuestion({ ...ctx, config: settings, core: { ...ctx.core,
    fileContext: () => ({ files: [], images: ['visible', 'hidden'], urls: ['/fig', '/other'] }),
  }, ai: { ask(_, { task, images }) {
    tasks.push(task)
    if (task === 'review') {
      assert.deepEqual(images, ['visible'])
      return JSON.stringify({ items: [solved(1)] })
    }
    const item = sample(1)
    if (tasks.length === 2) item.question.prompt += ' ![图](/fig)'
    return JSON.stringify(item)
  } } })
  assert.deepEqual(tasks, ['practice', 'practice', 'review'])
})

test('an unreadable review retries only that phase and never releases an unchecked problem', async () => {
  for (const recover of [true, false]) {
    const tasks = []
    const prepare = pickQuestion({ ...ctx, ai: { ask(_, { task }) {
      tasks.push(task)
      if (task !== 'review') return JSON.stringify(sample(1))
      const row = solved(1)
      if (!recover || tasks.length === 2) row.basis = '\f'
      return JSON.stringify({ items: [row] })
    } } })
    if (recover) assert.equal((await prepare).question.answer, 'B')
    else await assert.rejects(prepare, /独立审题回复格式有误/)
    assert.deepEqual(tasks, ['practice', 'review', 'review'])
  }
})
