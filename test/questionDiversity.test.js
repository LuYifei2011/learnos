import test from 'node:test'
import assert from 'node:assert/strict'
import { balanceChoices, similarQuestion } from '../server/questionDiversity.js'
import { checkAnswer, questionKey, generateWorksheet, pickQuestion } from '../server/tutor.js'
import { setup } from '../fixtures/server.js'

const choice = { mode: 'single', kind: '单选题', prompt: '选出正确的数值。', options: ['三', '四', '五', '六'],
  answer: 'C', solution: '【选项C】为五，A项为三，选项B为四，D：六。' }

test('single and multiple keys balance within each option count without breaking references or grading', () => {
  const history = []
  const original = structuredClone(choice)
  for (let i = 0; i < 20; i++) {
    const q = balanceChoices(choice, history)
    assert.equal(q.options[q.answer.charCodeAt(0) - 65], '五')
    assert.equal(checkAnswer(q, q.answer), true)
    assert.equal(questionKey(q), questionKey(choice))
    const [a, b, c, d] = choice.options.map(text => 'ABCD'[q.options.indexOf(text)])
    assert.equal(q.solution, '【选项' + c + '】为五，' + a + '项为三，选项' + b + '为四，' + d + '：六。')
    history.push({ question: q })
    const multi = balanceChoices({ ...choice, mode: 'multiple', answer: ['A', 'C'] }, history)
    assert.deepEqual(multi.answer.map(k => multi.options[k.charCodeAt(0) - 65]).sort(), ['三', '五'].sort())
    assert.equal(checkAnswer(multi, multi.answer.toReversed()), true)
    history.push({ question: multi })
  }
  for (const mode of ['single', 'multiple']) {
    const counts = [...'ABCD'].map(k => history.filter(r => r.question.mode === mode && r.question.answer.includes(k)).length)
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 2)
  }
  assert.deepEqual(choice, original)
})

test('pinned positions, ambiguous references, images and binary judgments keep authored order', () => {
  for (const patch of [
    { options: ['三', '四', '五', '以上都对'] }, { solution: '由 $A=B$，故选C。' },
    { solution: 'A、B错误，C正确。' }, { blocks: [{ type: 'graph' }] },
    { options: ['A. 三', 'B. 四', 'C. 五', 'D. 六'] }, { options: ['对', '错'], answer: 'A' },
    { prompt: '选项C中描述的运动是否成立？' },
  ]) {
    const q = { ...choice, ...patch }
    assert.equal(balanceChoices(q, [q]), q)
  }
  assert.equal(balanceChoices(choice, [choice], '保留选项顺序'), choice)
})

const braking = n => ({ mode: 'text', kind: '解答题',
  prompt: '某汽车以' + n + '米每秒的初速度行驶，刹车后匀减速运动，经过4秒停下，求制动距离。',
  solution: '平均速度乘以制动时间得距离。' })
test('detects changed nouns, quantities and phrasing while retaining inverse problems, intentional drills and diagrams', () => {
  const old = [braking(12)]
  const q = { ...braking(18), prompt: '一辆货车以18米每秒的初速率行驶，制动后匀减速运动，历时6秒停止，求制动距离。' }
  assert.equal(similarQuestion(q, old), true)
  assert.equal(similarQuestion({ ...q, prompt: q.prompt.replace('求制动距离', '求加速度'),
    solution: '用末速度减去初速度后除以时间。' }, old), false)
  assert.equal(similarQuestion(q, old, '只换数字练习'), false)
  assert.equal(similarQuestion({ ...q, blocks: [{}] }, old), false)
  assert.equal(similarQuestion({ prompt: '计算 3×4' }, [{ prompt: '计算 4×5' }]), false)
})

const snapshot = question => ({ title: '制动', subject: '物理', tags: ['运动'], question })
const context = { userId: 'u', spaceId: 's', materials: [], checkSource() {},
  core: { space() {}, validateQuestion: q => q, fileContext: () => ({ files: [], images: [], urls: [] }) } }
const config = { source: 'generate', count: 3, subject: '物理', topic: '运动', kind: '解答题', request: '', attachments: [] }
const fresh = prompt => snapshot({ ...braking(18), prompt, answer: '0' })

test('stream retry preserves committed items, regenerates only the rejected suffix and never sends prior solutions', async () => {
  const calls = [], published = []
  const first = snapshot({ ...braking(12), answer: '24' })
  const match = snapshot({ ...braking(18), answer: '36' })
  await generateWorksheet({ ...context, config, previous: [], ai: {
    ask(_, { prompt, onDelta }) {
      const data = JSON.parse(prompt)
      calls.push(data.slots.map(s => s.number))
      assert.ok(!prompt.includes('平均速度乘以'))
      const items = calls.length === 1 ? [first, match, fresh('不应发布')] : [fresh('求初速度'), fresh('求加速度')]
      const text = JSON.stringify({ items })
      for (const c of text) onDelta(c)
      return text
    },
  }, onItem({ question }, i) { published.push([i, question.prompt]) } })
  assert.deepEqual(calls, [[1, 2, 3], [2, 3]])
  assert.deepEqual(published, [[0, first.question.prompt], [1, '求初速度'], [2, '求加速度']])
})

test('single-question retry checks the current sequence without leaking an answer into history', async () => {
  let calls = 0
  const prev = { ...snapshot({ ...braking(12), answer: '24' }), prompt: braking(12).prompt }
  const result = await pickQuestion({ ...context, config, currentItems: [prev], history: [], ai: {
    ask(_, { prompt }) {
      assert.ok(!prompt.includes('平均速度乘以'))
      return JSON.stringify(++calls === 1 ? snapshot({ ...braking(18), answer: '36' }) : fresh('求加速度'))
    },
  } })
  assert.equal(calls, 2)
  assert.equal(result.question.prompt, '求加速度')
})

test('persisted choices survive resuming a sheet and public summaries never contain the key', async t => {
  let calls = 0
  const { client, db } = await setup(t, () => ({ ask(_, { prompt, onDelta }) {
    const items = JSON.parse(prompt).slots.map(({ number }) => snapshot({ ...choice, prompt: '第' + number + '题' }))
    if (++calls === 1) {
      onDelta('{"items":[' + JSON.stringify(items[0]) + ',')
      return '{"items":['
    }
    return JSON.stringify({ items })
  } }))
  const user = client(), space = (await user('/me')).spaces[0].id
  const { session } = await user('/study/' + space, { config: { ...config, worksheet: true, kind: '单选题', count: 8 } })
  const path = '/practice/' + session.id
  await user(path + '/generate', {})
  const { session: done } = await user(path + '?summary=1')
  assert.equal(done.generation.status, 'done')
  assert.ok(done.items.every(item => !item.question && !item.answer && !item.solution))
  const saved = db.prepare('SELECT snapshot FROM attempts WHERE practiceId=? ORDER BY position').all(session.id)
    .map(r => JSON.parse(r.snapshot).question)
  const counts = [...'ABCD'].map(k => saved.filter(q => q.answer === k).length)
  assert.equal(saved.length, 8)
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 2)
  assert.ok(saved.every(q => q.options['ABCD'.indexOf(q.answer)] === '五'))
})

test('chemical formulae and quantities stay intact when remapping an explicit reference', () => {
  const formula = '由 $\\mathrm{CO_3^{2-}}$ 与 $N=nN_{\\mathrm A}$ 可得'
  const q = balanceChoices({ ...choice, solution: formula + '【选项C】。' }, [choice, choice])
  assert.notEqual(q.answer, 'C')
  assert.equal(q.solution, formula + '【选项' + q.answer + '】。')
  for (const solution of ['由 $A:B=2:3$，故选C。', '由 $A:B$ 得 $C:D$。', '先看第一项，再看选项C。']) {
    const item = { ...choice, solution }
    assert.equal(balanceChoices(item, [choice]), item)
  }
})

test('detects paraphrased real worksheet pairs without merging unrelated problems', async () => {
  const { default: papers } = await import('../docs/ai-evaluation/worksheets.json', { with: { type: 'json' } })
  const before = papers['before-PL'].items
  const after = papers['after-PL'].items
  for (const n of [2, 4, 16]) {
    assert.ok(similarQuestion(after[n - 1].question, [before[n - 1]]), '题号 ' + n)
  }
  for (const { items } of Object.values(papers)) {
    items.forEach(({ question }, i) => assert.equal(similarQuestion(question, items.slice(0, i)), false, '题号 ' + (i + 1)))
  }
})

test('a fourth choice may repeat a previous key without breaking long-run balance', () => {
  const history = [...'ABC'].map(answer => ({ ...choice, answer }))
  const draws = [0, 0.9, 0.9, 0.9]
  assert.equal(balanceChoices(choice, history, '', () => draws.shift()).answer, 'A')
  assert.equal(balanceChoices(choice, history, '', () => 0).answer, 'D')
})

test('overlapping parameters and solution paths survive an added image and a format change', () => {
  const prompt = '木块从倾角37度的传送带上端静止释放，带速4米每秒，带长7米，动摩擦因数0.25，求滑动路程和痕迹长度。'
  const solution = '第一段先加速到共速，第二段相对滑动方向反转。相对位移先负后正，痕迹是两段覆盖的并集。'
  const q = { prompt, solution, mode: 'text' }
  const change = { prompt: prompt.replace('滑动路程和', ''), solution, mode: 'single', blocks: [{ type: 'image' }] }
  assert.ok(similarQuestion(change, [q]))
  assert.ok(!similarQuestion(change, [q], '只换数字训练'))
  assert.ok(!similarQuestion({ ...change, solution: '根据临界条件求最小带速。' }, [q]))
})
