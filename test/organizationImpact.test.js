import test from 'node:test'
import assert from 'node:assert/strict'
import { organizationImpact } from '../shared/organization.js'

const item = (id, roadmap, tags = []) => ({ id, subject: '数学', tags, meta: { roadmap } })
const change = (id, key, after) => ({ id, fields: { [key]: { after } } })

test('selecting a rename can free a canonical name for use as an alias across other materials', () => {
  const materials = [
    item(1, { topic: '二次函数' }),
    item(2, { topic: '二次式函数' }),
    item(3, {}, ['二次式函数']),
    { ...item(4, { topic: '二次式函数' }), subject: '物理' },
  ]
  const aliases = change(1, 'aliases', ['二次式函数', '二次多项式函数'])
  assert.ok(organizationImpact(materials, [aliases]).errors.length)
  const selected = [aliases, change(2, 'topic', '二次函数')]
  const full = organizationImpact(materials, selected)
  assert.deepEqual(full.errors, [])
  assert.ok(full.notes.some(s => s.includes('二次式函数') && s.includes('二次多项式函数')))
  assert.ok(full.notes.some(s => s.includes('学情')))
  // Another material now using that alias changes the impact. A different
  // subject, unrelated old problems and a new list order must not do so.
  const more = [...materials, item(5, {}, ['二次式函数'])]
  assert.notEqual(organizationImpact(more, selected).key, full.key)
  const oldCycle = item(6, { topic: '配方', prerequisites: ['配方'] })
  assert.equal(organizationImpact([oldCycle, ...materials.slice(0, 3).reverse()], selected).key, full.key)
})

test('changing the first tag can move all declared aliases and expose a prerequisite loop', () => {
  const materials = [
    item(1, { aliases: ['去括号'], prerequisites: ['分配律'] }, ['展开括号']),
    item(2, { topic: '分配律', prerequisites: ['整式运算'] }),
  ]
  const retag = change(1, 'tags', ['整式运算', '展开括号'])
  const impact = organizationImpact(materials, [retag])
  assert.ok(impact.errors.length)
  assert.ok(impact.notes.some(s => s.includes('首个标签')))
  assert.ok(impact.notes.some(s => s.includes('解除') && s.includes('去括号')))
  assert.ok(impact.notes.some(s => s.includes('新增') && s.includes('去括号')))
  const fixed = organizationImpact(materials, [retag, change(2, 'prerequisites', [])])
  assert.deepEqual(fixed.errors, [])
})

test('undo distinguishes an original prerequisite loop from a new loop using the same edge', () => {
  const a = item(1, { topic: 'A', prerequisites: ['B'] })
  const b = item(2, { topic: 'B', prerequisites: ['A'] })
  const fixed = organizationImpact([a, b], [change(1, 'prerequisites', [])])
  const undo = organizationImpact([
    item(1, { topic: 'A' }), b,
    item(3, { topic: 'B', prerequisites: ['C'] }),
    item(4, { topic: 'C', prerequisites: ['A'] }),
  ], [change(1, 'prerequisites', ['B'])])
  assert.ok(undo.introduced.some(id => !fixed.resolved.includes(id)))
})
