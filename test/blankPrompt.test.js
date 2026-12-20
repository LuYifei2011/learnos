import assert from 'node:assert/strict'
import test from 'node:test'
import { blankMarker, blankPrompt } from '../src/blankPrompt.js'
import { initialPracticeLayout } from '../src/practiceScene.js'
import { grade } from '../server/tutor.js'

test('inline fields retain their answer numbers across math, numbered prompts and Markdown', () => {
  const a = '`' + blankMarker + '4`', b = '`' + blankMarker + '5`'
  assert.equal(blankPrompt('（2）质量为〔1〕＿＿＿ g，分数为〔2〕＿＿＿。', [4, 5]), '（2）质量为〔1〕' + a + ' g，分数为〔2〕' + b + '。')
  assert.equal(blankPrompt('坐标（____，____）', [4, 5]), '坐标（' + a + '，' + b + '）')
  assert.equal(blankPrompt('求 $x^2=\\square$，$y=$ ___', [4, 5]), '求 $x^2=$' + a + '，$y=$ ' + b)
  assert.equal(blankPrompt('[题图](a___b) `___` ___', [4]), '[题图](a___b) `___` ' + a)
  assert.equal(blankPrompt('___', [4, 5]), null)
  assert.equal(blankPrompt('$\\frac{1}{\\square}$', [4]), null)
  assert.equal(blankPrompt('___ ' + blankMarker, [4]), null)
})

test('writing mode follows the user across layouts and ignores invalid preferences', () => {
  const restore = panes => initialPracticeLayout({}, { panes }).panes
  for (const writingMode of ['direct','manual','large']) {
    assert.equal(restore({ writingMode, inStem: true }).writingMode, writingMode)
    assert.equal(restore({ writingMode, inStem: true }).inStem, true)
    assert.ok(!restore({ writingMode, inStem: true, separate: true }).inStem)
  }
  assert.ok(!restore({ writingMode: 'invalid', inStem: 1 }).writingMode)
})

test('ordinary blanks keep one grade per active field, with a separate local practice scale', async () => {
  const item = {
    question: { mode: 'blanks', answer: ['-1','2','3','4'] },
    state: { answer: ['−１','old','3',''], handwritten: [2] },
    events: [{ layer: 'blank', type: 'stroke', page: 2, at: 3, width: 330, height: 132, tool: 'pen' }], chat: [],
  }
  const frame = { layer: 'blank', page: 2, at: 3, final: true,
    url: 'data:image/png;base64,YQ==', partMap: { regions: [[3,3,50,24,4,5]] } }
  const blankGrades = [
    { id: 2, status: 'error', label: '漏写符号', anchor: 'P2R1', evidence: '只写了 1。' },
    { id: 3, status: 'carried', from: 2, anchor: 'P2R1', evidence: '沿用前空的数值，计算正确。' },
    { id: 4, status: 'correct', evidence: '空白时忽略该判断。' },
  ]
  const ai = { ask(_, request) {
    assert.match(request.system, /blankGrades/)
    return JSON.stringify({ blankGrades, feedback: '检查符号。', correct: true, mastery: 'mastered', reasoningValid: true })
  } }
  const run = overrides => grade({ item, config: {}, captures: [frame], ai, ...overrides })
  const graded = await run()
  assert.equal(graded.correct, false)
  assert.deepEqual(graded.blankGrades.map(s => s.earned), [1,0,1,0])
  assert.deepEqual(graded.blankGrades[1].box, [3,3,50,24])
  assert.equal(graded.blankGrades[2].box, undefined)
  assert.equal(graded.blankGrades[3].status, 'blank')
  const stale = await run({ captures: [{ ...frame, at: 1 }] })
  assert.deepEqual(stale.blankGrades.map(s => s.earned), [1,null,null,0])
  blankGrades.push(blankGrades[0])
  assert.equal((await run()).blankGrades[1].status, 'unclear')
  assert.deepEqual((await run({ local: true })).blankGrades.map(s => s.earned), [1,null,1,0])
  item.state = { answer: ['−１','２','3','4'] }
  const quick = await run({ captures: [] })
  assert.equal(quick.method, 'local')
  assert.deepEqual(quick.blankGrades.map(s => s.earned), [1,1,1,1])
})
