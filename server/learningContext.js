import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { topicsOf } from '../shared/topics.js'
import { fenceText } from './markdownAssets.js'

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

export const redactPaths = value => value.replace(/\/api\/(?:assets|attachments)\/[\da-f-]{36}/gi, '〔未附内容〕')

// Keep model-visible references local to this request. Only load images
// embedded in the selected material, never URLs copied into plain text.
export function learningContext(core, userId, spaceId, sources, attached, { includeGoals = false } = {}) {
  // The same picture can appear in multiple books. Number it once, but
  // retain the exact per-material provenance for checking lesson citations.
  const urls = new Map()
  const evidence = []
  function image(url) {
    if (typeof url !== 'string' || !/^\/api\/assets\/[\da-f-]{36}$/.test(url)) return
    if (!urls.has(url)) urls.set(url, urls.size + 1)
    evidence.at(-1).images.set(urls.get(url), url)
    return url
  }
  function rendered(text, knowledge = false) {
    if (typeof text !== 'string') return
    evidence.at(-1).passages.push(text)
    if (!text.includes('/api/assets/')) return text
    const definitions = new Map(), references = new Set()
    function visit(node) {
      if (node.type === 'image') image(node.url)
      if (node.type === 'imageReference') references.add(node.identifier)
      if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url)
      if (knowledge && node.type === 'code') {
        for (const cell of fenceText(node)) rendered(cell)
      }
      node.children?.forEach(visit)
    }
    visit(markdown.parse(text))
    for (const id of references) image(definitions.get(id))
    return text
  }
  // Match the fields used by Rich and Graph. Custom blocks can contain
  // arbitrary metadata next to their displayed Markdown text.
  const string = value => typeof value === 'string' ? value : undefined
  const range = values => Array.isArray(values) && values.length === 2 && values.every(Number.isFinite) ? values : undefined
  function blocks(list, knowledge = false) {
    return list?.map(block => {
      const { type } = block, alt = string(block.alt)
      if (type === 'image') return { type, alt, url: image(block.url) }
      if (type === 'math') return { type, latex: string(block.latex) }
      if (type === 'svg') return { type, alt, svg: string(block.svg) }
      if (type === 'graph') {
        const curves = block.expressions ?? [block.expression]
        const points = Array.isArray(block.points) ? block.points.slice(0, 200)
          .filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))
          .map(({ x, y, label }) => ({ x, y, label: string(label) })) : undefined
        return { type, alt, x: range(block.x), y: range(block.y), points,
          expressions: Array.isArray(curves) ? curves.slice(0, 10).filter(s => typeof s === 'string') : [] }
      }
      if (typeof block.text === 'string') return { type, text: rendered(block.text, knowledge && type === 'markdown') }
    }).filter(Boolean)
  }
  const materials = sources.map(item => {
    evidence.push({ passages: [], images: new Map() })
    const { subject, title, body, question } = item
    const visible = { subject, topic: topicsOf(item)[0], title, body: rendered(body, true), blocks: blocks(item.blocks, true) }
    if (includeGoals) {
      const meta = item.meta || {}
      const goal = [meta.roadmap?.goal, meta.课标要求, meta.课标].find(value => typeof value === 'string' && value.trim())
      if (goal) visible.goal = rendered(goal.trim())
    }
    if (question) {
      const { prompt, options, answer, solution } = question
      visible.question = {
        prompt: rendered(prompt), options: options?.map(option => rendered(option)),
        answer: rendered(Array.isArray(answer) ? answer.join('、') : answer),
        solution: rendered(solution), blocks: blocks(question.blocks),
      }
    }
    return visible
  })
  const images = [...urls.keys()].map(url => core.assetData(userId, url, spaceId))
  let number = images.length
  const files = attached.files.map(file => file.url ? { imageOrder: ++number } : { text: redactPaths(file.text) })
  let data = JSON.stringify(materials)
  for (const [url, order] of urls) data = data.replaceAll(url, '图片 ' + order)
  return { materials: JSON.parse(redactPaths(data)), files, images: images.concat(attached.images), evidence }
}

function hasReference(node) {
  return node.url != null || node.type === 'html' || node.children?.some(hasReference)
}

export function unsafeMarkdown(value) {
  return /\/api\/(?:attachments|assets)\/|(?:javascript|data):|https?:\/\//i.test(value.normalize('NFKC')) ||
    hasReference(markdown.parse(value))
}
