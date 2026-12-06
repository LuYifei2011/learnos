// Keep the grid rectangular. A dropped or shifted cell can change the
// meaning of an experiment, so report the error instead of guessing.
export function parseTable(source) {
  let table
  try {
    table = JSON.parse(source)
  } catch {
    throw new Error('请检查表格 JSON 的引号、逗号和括号')
  }
  if (!Array.isArray(table?.rows) || !table.rows.length || table.rows.length > 200)
    throw new Error('rows 需要包含 1–200 行')
  const { caption = '', rows } = table
  if (typeof caption !== 'string') throw new Error('表名 caption 需要是文字')
  const occupiedUntil = []
  let columns
  const grid = rows.map((row, y) => {
    function fail(message) {
      throw new Error(`第 ${y + 1} 行${message}`)
    }
    if (!Array.isArray(row)) fail('需要是单元格数组')
    let x = 0
    const cells = row.map(value => {
      while (occupiedUntil[x] > y) x++
      const cell = typeof value === 'string' ? { text: value } : value
      if (typeof cell?.text !== 'string') fail('的单元格缺少文字 text')
      if (Object.keys(cell).some(key => !['text', 'header', 'colSpan', 'rowSpan'].includes(key)))
        fail('有未知的单元格属性')
      const { header, rowSpan = 1, colSpan = 1 } = cell
      if (header !== undefined && header !== 'col' && header !== 'row')
        fail('的表头 header 只能设为 col 或 row')
      if (![rowSpan, colSpan].every(n => Number.isInteger(n) && n >= 1))
        fail('的合并行数和列数必须是正整数')
      if (y + rowSpan > rows.length || x + colSpan > 32)
        fail('的单元格超出表格范围（最多 32 列）')
      for (let i = 0; i < colSpan; i++, x++) {
        if (occupiedUntil[x] > y) fail('有重叠的合并单元格')
        occupiedUntil[x] = y + rowSpan
      }
      return cell
    })
    while (occupiedUntil[x] > y) x++
    columns ??= x
    if (!columns || x !== columns) fail('的列数不一致，请用 "" 表示空格，省略被合并的格子')
    return cells
  })
  return { caption, rows: grid, columns }
}

export function parseClassification(source) {
  const roots = []
  const levels = [roots]
  let count = 0
  for (const [i, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const match = /^( *)- +(.+)$/.exec(line.trimEnd())
    const depth = match && match[1].length / 2
    if (!Number.isInteger(depth) || depth >= levels.length)
      throw new Error(`第 ${i + 1} 行请用“- 名称”，每层缩进两个空格，不能跳级`)
    if (depth >= 8 || ++count > 200) throw new Error('分类图最多支持 8 层、200 个节点')
    const node = { text: match[2], children: [] }
    levels[depth].push(node)
    levels.length = depth + 1
    levels.push(node.children)
  }
  if (!roots.length) throw new Error('请用“- 名称”添加分类')
  return roots
}
