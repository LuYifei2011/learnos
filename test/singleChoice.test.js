import test from 'node:test'
import assert from 'node:assert/strict'
import { checkSingleChoice, SingleChoiceError } from '../server/singleChoice.js'
import { generateWorksheet, grade, pickQuestion, requiresReasoning } from '../server/tutor.js'
import previous from '../docs/ai-evaluation/worksheets.json' with { type: 'json' }

const problem = previous['final-CK'].items[3].question
const clean = { ...problem, prompt: '该反应的总离子方程式中，三种微粒的化学计量数之比为（ ）' }
const snapshot = question => ({ title: '反应计量', subject: '化学', tags: ['离子方程式'], question })
const config = { source: 'generate', subject: '化学', topic: '离子方程式', kind: '单选题',
  count: 3, request: '解答题请写出完整推导过程，并说明理由。', attachments: [] }
const context = { userId: 'u', spaceId: 's', materials: [], checkSource() {}, config,
  core: { space() {}, validateQuestion: q => ({ ...q }), fileContext: () => ({ files: [], images: [], urls: [] }) } }

test('the previous real papers flag only the instruction to write a separate ionic equation', () => {
  const rejected = []
  for (const [name, paper] of Object.entries(previous)) {
    paper.items.forEach(({ question }, i) => {
      try { checkSingleChoice({ ...question }) } catch (err) {
        assert.ok(err instanceof SingleChoiceError)
        rejected.push([name, i + 1])
      }
    })
  }
  assert.deepEqual(rejected, [['final-CK', 4]])
})

test('single choice rejects written tasks, including blocks, but accepts reasoning as the subject of a choice', () => {
  for (const prompt of [
    '请选择正确答案并说明理由。', '请选择一项。请写出完整推导过程。', '先配平下列方程式，再选择答案。',
    '请写出该反应的离子方程式。', '选出一项并说明你的选择理由。', '要求有计算步骤。', '选出一项，并列式计算。', '请证明所选结论。', '选出正确选项，并解释为什么。',
    '请选择答案。\n**写出** 关键步骤。', '不用列式，但请写出理由。', 'Choose one. Show your work.',
    'Write the balanced chemical equation and choose its coefficient.',
  ]) assert.throws(() => checkSingleChoice({ ...clean, prompt }), SingleChoiceError, prompt)
  for (const patch of [
    { requiresReasoning: true }, { mode: 'text' },
    { blocks: [{ type: 'markdown', text: '请补全推导过程。' }] },
    { blocks: [{ type: 'image', alt: '请列出反应方程式。' }] },
  ]) assert.throws(() => checkSingleChoice({ ...clean, ...patch }), SingleChoiceError)
  for (const prompt of [
    '无需写出推导过程，选出正确的方程式。', '下列化学方程式书写正确的是（ ）',
    '下列哪一项能解释该现象产生的原因？', '某同学写出如下方程式，判断其中正确的一项。',
    '以下推导步骤中，最先出错的一步是（ ）', '请选择配平后的总离子方程式。', '推导过程如下，哪一步出错了？',
    'Which equation is balanced? No need to show your work.',
  ]) {
    const q = { ...clean, prompt, solution: '写出总离子方程式，推导过程如下。' }
    checkSingleChoice(q)
    assert.equal(requiresReasoning(q, config.request, 'generate'), false, prompt)
  }
  const written = { ...problem, mode: 'text', kind: '解答题', requiresReasoning: true }
  checkSingleChoice(written)
  assert.ok(requiresReasoning(written, config.request, 'generate'))
  assert.ok(requiresReasoning({ ...clean, requiresReasoning: false }, config.request, 'bank'))
})

test('single-question generation retries with the format error and grading accepts an unassisted choice alone', async () => {
  let calls = 0
  const result = await pickQuestion({ ...context, currentItems: [], history: [], ai: {
    ask(_, { system }) {
      if (++calls === 2) assert.match(system, /上次回答未通过格式校验.*单选题/)
      return JSON.stringify(snapshot(calls === 1 ? problem : clean))
    },
  } })
  assert.equal(calls, 2)
  assert.equal(result.question.prompt, clean.prompt)
  assert.ok(result.question.solution.includes('总离子方程式'))
  const item = { ...result, state: { answer: result.question.answer }, chat: [], events: [] }
  const graded = await grade({ item, config })
  assert.equal(graded.method, 'local')
  assert.equal(graded.mastery, 'mastered')
})

test('streaming rejects before publish and retries just the suffix once', async () => {
  for (const failAgain of [true, false]) {
    const calls = [], saved = []
    const run = () => generateWorksheet({ ...context, previous: [], ai: {
      ask(_, { prompt, onDelta, system }) {
        const numbers = JSON.parse(prompt).slots.map(slot => slot.number)
        calls.push(numbers)
        if (calls.length === 2) assert.match(system, /上次未通过校验.*单选题/)
        const items = numbers.map(n => snapshot(n === 2 && (calls.length === 1 || failAgain) ? problem :
          { ...clean, prompt: '问题' + n }))
        const json = JSON.stringify({ items })
        for (let i = 0; i < json.length; i += 11) onDelta(json.slice(i, i + 11))
        return json
      },
    }, onItem({ question }, i) { saved.push([i, question.prompt]) } })
    if (failAgain) await assert.rejects(run, /第 2 题未通过校验.*单选题/)
    else await run()
    assert.deepEqual(calls, [[1, 2, 3], [2, 3]])
    assert.deepEqual(saved, failAgain ? [[0, '问题1']] : [[0, '问题1'], [1, '问题2'], [2, '问题3']])
  }
})

test('real mixed papers grade a correct choice without working and preserve written questions', async () => {
  const { default: papers } = await import('../docs/ai-evaluation/single-choice.json', { with: { type: 'json' } })
  let choices = 0, written = 0
  for (const { items, request } of Object.values(papers)) {
    for (const { question } of items) {
      if (question.mode === 'text') {
        assert.ok(requiresReasoning(question, request, 'generate'))
        written++
        continue
      }
      assert.equal(question.mode, 'single')
      assert.equal(question.requiresReasoning, false)
      checkSingleChoice({ ...question })
      const item = { question, source: 'generate', state: { answer: question.answer }, chat: [], events: [] }
      const gradeResult = await grade({ item, config: { worksheet: true, request } })
      assert.equal(gradeResult.method, 'local')
      assert.equal(gradeResult.correct, true)
      assert.equal(gradeResult.mastery, 'mastered')
      choices++
    }
  }
  assert.deepEqual([choices, written], [36, 4])
})
