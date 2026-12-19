import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { initCore } from '../server/core.js'
import { reviewQuestion } from '../server/correctionReview.js'

const item = {
  question: {
    kind: '填空', mode: 'blanks', prompt: '长方形边长 2 和 3，求面积和周长。',
    answer: ['6', '原参考有误'], solution: '原解析',
  },
  result: { correct: false, feedback: '原反馈' },
  state: { answer: ['6', '未使用的旧答案'], handwritten: [2], values: {} },
  events: [{ type: 'stroke', page: 2, layer: 'blank', at: 3 }],
}
const frame = { layer: 'blank', page: 2, final: true, at: 3, url: 'data:image/png;base64,YQ==' }
const fix = { verdict: 'issue', correct: true, answer: ['6', '10'], explanation: '原参考周长有误。' }
const solution = '面积为 6，周长为 10。'

function reviewer(t, response = fix) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const { validateQuestion } = initCore(express(), db)
  const core = { validateQuestion, space() {} }
  const calls = []
  const ai = { ask(_, request) {
    calls.push(request)
    return JSON.stringify(calls.length === 1 ? { solution } : response)
  } }
  return { core, ai, calls, item, captures: [frame] }
}

test('blind solve receives only the displayed problem, then review sees active answers and final handwriting', async t => {
  const review = reviewer(t)
  const url = '/api/assets/00000000-0000-0000-0000-000000000001'
  review.core.assetData = () => '题图'
  const blocks = [{ type: 'image', url, answer: '隐藏答案' }]
  const record = {
    ...item, question: { ...item.question, blocks, meta: '隐藏信息' },
    meta: { answer: '教辅原答案' }, chat: [{ message: '私人对话' }],
  }
  const result = await reviewQuestion({ ...review, item: record, category: '参考答案', note: '请核实周长' })
  assert.deepEqual(result, { ...fix, solution })
  const [blind, compare] = review.calls
  assert.equal(review.calls.length, 2)
  assert.deepEqual(blind.images, ['题图'])
  assert.ok(blind.prompt.includes(item.question.prompt))
  assert.doesNotMatch(blind.prompt, /原参考|原解析|原反馈|请核实周长|隐藏|教辅|私人|旧答案/)
  assert.deepEqual(compare.images, ['题图', frame.url])
  const data = JSON.parse(compare.prompt)
  assert.deepEqual(data.student.answer, ['6', null])
  assert.equal(data.reference.solution, '原解析')
  assert.equal(data.independent, solution)
  assert.equal(data.note, '请核实周长')
  assert.doesNotMatch(compare.prompt, /隐藏|教辅|私人|旧答案/)
})

test('loss of membership between the two calls keeps student work private', async t => {
  const review = reviewer(t)
  review.core.space = () => { throw Object.assign(Error('已移出空间'), { status: 403 }) }
  await assert.rejects(reviewQuestion(review), { status: 403 })
  assert.equal(review.calls.length, 1)
})

test('a stale snapshot cannot support a grade, but the question still has a review', async t => {
  const prompt = '长方形的两条邻边长分别是 2 和 3，求面积和周长。'
  const review = reviewer(t, { ...fix, prompt })
  const result = await reviewQuestion({ ...review, captures: [{ ...frame, at: 2 }] })
  assert.deepEqual(review.calls[1].images, [])
  assert.equal(result.correct, null)
  assert.equal(result.prompt, prompt)
  assert.deepEqual(result.answer, ['6', '10'])
})

test('a proposed rewrite cannot change the blank count, invent an option or attach new media', async t => {
  await assert.rejects(reviewQuestion(reviewer(t, { ...fix, answer: ['6'] })), { status: 502 })
  await assert.rejects(reviewQuestion(reviewer(t, { ...fix, prompt: '如图 ![图](a.png)' })), { status: 502 })
  await assert.rejects(reviewQuestion(reviewer(t, { ...fix, prompt: '求面积和周长。答案：6，10。' })), { status: 502 })
  const choice = { kind: '单选', mode: 'single', prompt: '面积？', options: ['6', '8'], answer: 'A' }
  const review = reviewer(t, { ...fix, answer: 'C' })
  await assert.rejects(reviewQuestion({
    ...review, item: { ...item, question: choice, state: { answer: 'A' }, events: [] }, captures: [],
  }), { status: 502 })
})
