import { randomUUID } from 'node:crypto'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { parseClassification, parseTable } from '../shared/knowledgeMarkdown.js'

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkMath)
const bundled = /data:image\/[\w.+-]+;base64,[\w+/=]*/g

function labels(nodes) {
  return nodes.flatMap(node => [node.text, ...labels(node.children)])
}

export function fenceText({ lang, value }) {
  try {
    if (lang === 'table') return parseTable(value).rows.flat().map(cell => cell.text)
    if (lang === 'classification') return labels(parseClassification(value))
  } catch {
    // Leave unfinished or invalid fences intact for the editor.
  }
  return []
}

// Parse short, unique placeholders instead of megabytes of base64. Replace only
// actual image destinations, preserving examples, whitespace and JSON escapes.
export function storeMarkdownImages(text, store) {
  if (typeof text !== 'string' || !text.includes('![') || !text.includes('data:image/')) return text
  const prefix = 'asset:' + randomUUID() + '/'
  const urls = new Map()
  const source = text.replace(bundled, (url, offset) => {
    if (urls.size >= 1000) throw Object.assign(new Error('内嵌图片过多，请拆分资料'), { status: 413 })
    const key = prefix + offset
    urls.set(key, url)
    return key
  })
  if (!urls.size) return text
  if (source.length > 512000) throw Object.assign(new Error('带内嵌图片的正文过长，请拆分资料'), { status: 413 })

  function visit(node, fences) {
    if (node.type === 'image' && urls.has(node.url)) urls.set(node.url, store(urls.get(node.url)))
    if (node.type === 'code' && fences && node.value.includes(prefix)) {
      for (const field of fenceText(node)) {
        if (field.includes(prefix)) visit(markdown.parse(field), false)
      }
    }
    for (const child of node.children || []) visit(child, fences)
  }
  visit(markdown.parse(source), true)
  return text.replace(bundled, (_, offset) => urls.get(prefix + offset))
}
