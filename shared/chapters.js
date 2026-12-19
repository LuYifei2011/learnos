const digits = '零一二三四五六七八九'
const units = { 十: 10, 百: 100, 千: 1000 }

// Shorten bibliographic workbook titles only for navigation. Map keys remain the full titles.
export function shortBookTitle(book) {
  const m = book?.match(/^(.+?)\s+(?:语文|数学|英语|物理|化学|生物学?|历史|地理|思想政治)\s+(选择性必修|必修)\s*第([一二三四五六七八九十]+)册(?:\s*[（(]配[^（）()]+[）)])?$/u)
  return m ? m[2] + m[3] + ' ' + m[1] : book
}

export function bookLabels(books) {
  const labels = new Map([...books].map(b => [b, shortBookTitle(b)]))
  const seen = new Set(), duplicates = new Set()
  for (const label of labels.values()) {
    if (seen.has(label)) duplicates.add(label)
    seen.add(label)
  }
  for (const [book, label] of labels) if (duplicates.has(label)) labels.set(book, book)
  return labels
}

function numeral(text) {
  let total = 0
  let n = 0
  for (const char of text.replaceAll('两', '二').replaceAll('〇', '零')) {
    if (units[char]) {
      total += (n || 1) * units[char]
      n = 0
    } else n = n * 10 + (digits.includes(char) ? digits.indexOf(char) : Number(char))
  }
  return total + n
}

// Preserve the type of each ordinal: “专题3 第二单元” identifies a path,
// while “第二单元” alone can appear under several different topics.
export function chapterOrdinals(title) {
  const ordinals = /第\s*([\d零〇一二三四五六七八九十百千两]+)\s*(章|节|课时|课|讲|单元|专题|模块|篇)|(?:专题|单元|模块)\s*([\d零〇一二三四五六七八九十百千两]+)/gu
  return [...title.normalize('NFKC').matchAll(ordinals)].map(m => ({
    raw: m[0], index: m.index, kind: m[2] || m[0].match(/^(专题|单元|模块)/u)[1], number: numeral(m[1] || m[3]),
  }))
}

function chapterNumber(title) {
  const text = title.normalize('NFKC').trim()
  const parts = chapterOrdinals(text)
  if (parts[0]?.index === 0) return parts.map(p => p.number)
  // Numbered outlines like "2.10 函数" and "一、力学"; "三角函数" is a title.
  const prefix = text.match(
    /^(?:(?:chapter|unit|lesson|section|单元|专题|模块)\s*)?(\d+(?:\.\d+)*|[零〇一二三四五六七八九十百千两]+(?=$|[.、:\s-]))/iu
  )
  return prefix ? prefix[1].split('.').map(numeral) : [Infinity]
}

function compareChapters(a, b) {
  for (let i = 0; i < Math.min(a.sequence.length, b.sequence.length); i++) {
    if (a.sequence[i] !== b.sequence[i]) return a.sequence[i] - b.sequence[i]
  }
  return a.sequence.length - b.sequence.length
}

// A legacy chapter is one opaque label. Never recover hierarchy from punctuation.
export function chapterPath(map) {
  const path = map.chapterPath
  if (Array.isArray(path) && path.length && path.length <= 32 &&
      path.every(part => typeof part === 'string' && part.trim())) return path.map(part => part.trim())
  return typeof map.chapter === 'string' && map.chapter.trim() ? [map.chapter.trim()] : []
}

// Reassemble the material order after the map grouped materials by skill.
// A chapter links to those same nodes; no new evidence or dependencies.
export function chapterRoutes(nodes) {
  const rows = []
  for (const node of nodes) {
    for (const material of node.materials ?? []) {
      const path = chapterPath(material)
      if (path.length) rows.push({ node, material, path })
    }
  }
  rows.sort((a, b) => (a.material.position ?? 0) - (b.material.position ?? 0))
  const books = new Map()
  for (const { node, material, path } of rows) {
    const subject = node.subject
    const { book = '', chapterOrder } = material
    const key = JSON.stringify([subject, book])
    if (!books.has(key)) books.set(key, { subject, book, chapters: new Map() })
    const { chapters } = books.get(key)
    const id = JSON.stringify(path)
    if (!chapters.has(id)) chapters.set(id, { path, title: path.join(' · '), nodes: new Set() })
    const chapter = chapters.get(id)
    chapter.nodes.add(node)
    if (Number.isFinite(chapterOrder)) chapter.order = Math.min(chapter.order ?? Infinity, chapterOrder)
  }
  return [...books.values()].map(({ subject, book, chapters }) => ({
    subject,
    book,
    chapters: [...chapters.values()]
      .map((c) => ({ ...c, sequence: c.order == null ? chapterNumber(c.title) : [c.order] }))
      .sort(compareChapters)
      .map(({ path, title, nodes }) => ({ path, title, nodes: [...nodes] })),
  }))
}
