import test from 'node:test'
import assert from 'node:assert/strict'
import { optionNotes } from '../server/optionNotes.js'

test('option notes protect every reference answer and avoid ambiguous or invented quotes', () => {
  const question = {
    mode: 'multiple',
    prompt: '选择正确的等式。',
    options: ['$2+2=4$', '$3^2=6$', '$3^2=9$', '$3+3=9$', '$2^3=6$'],
    answer: ['A', 'C'],
  }
  const model = [
    { code: 'A', correction: '不可改' },
    { code: 'B', quote: '$3^2=6$', correction: '$3^2=9$' },
    { code: 'C', correction: '不可改' },
    { code: 'D', quote: '3', correction: '$3+3=6$' },
    { code: 'E', quote: '原文外的词', correction: '$2^3=8$' },
    { code: 'E', correction: '重复' },
    { code: 'F', correction: '不存在' },
  ]
  assert.deepEqual(
    optionNotes(model, { question }, ['A', 'D']).map((note) => note.code),
    ['D']
  )
  assert.deepEqual(
    optionNotes(model, { question }).map(({ code, quote }) => [code, quote]),
    [
      ['B', '$3^2=6$'],
      ['D', ''],
      ['E', ''],
    ]
  )
})

test('an incorrect-statement question never rewrites a true statement into a false one', () => {
  const question = {
    mode: 'single',
    prompt: '请选择**不正确**的一项。',
    options: ['一周七天', '一周八天'],
    answer: 'B',
  }
  const notes = optionNotes(
    [
      { code: 'A', quote: '七', kind: 'replace', correction: '八' },
      { code: 'B', quote: '八', kind: 'replace', correction: '七' },
    ],
    { question }
  )
  assert.equal(notes.length, 1)
  assert.equal(notes[0].kind, 'explain')
  assert.equal(notes[0].quote, '')
  assert.notEqual(notes[0].correction, '八')
})
