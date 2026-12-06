import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTable, parseClassification } from '../shared/knowledgeMarkdown.js'

test('merged cells cannot shift data into a different column', () => {
  const table = rows => parseTable(JSON.stringify({ rows }))
  const top = ['左', { text: '中', rowSpan: 2 }, '右']
  assert.equal(table([top, ['甲', '乙'], [{ text: '结论', colSpan: 3 }]]).columns, 3)
  assert.throws(() => table([top, [{ text: '甲', colSpan: 2 }]]))
  assert.throws(() => table([top, ['甲']]))
  assert.throws(() => table([top]))
})

test('classification preserves separate criteria and repeated examples', () => {
  const [acid, salt] = parseClassification('- 酸\n  - 无氧酸\n    - HCl\n  - 一元酸\n    - HCl\n- 盐')
  assert.equal(salt.text, '盐')
  assert.deepEqual(acid.children.map(c => [c.text, c.children[0].text]), [
    ['无氧酸', 'HCl'],
    ['一元酸', 'HCl'],
  ])
  assert.throws(() => parseClassification('- 酸\n    - HCl'))
})
