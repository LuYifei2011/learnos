import { searchTerms } from './searchTerms.js'
import { aliasesByTopic, searchText, topicsOf } from '../shared/topics.js'

const normalize = (text) => searchText(text).trim().replace(/\s+/gu, ' ')

// Keep a topic intact. Match Latin words at token boundaries ("if" should not find "different").
function patterns(terms) {
  return [...new Set(terms.map(normalize).filter(Boolean))].map((term) => {
    const left = /^[a-z0-9]/i.test(term) ? '(?<![a-z0-9])' : ''
    const right = /[a-z0-9]$/i.test(term) ? '(?![a-z0-9])' : ''
    return new RegExp(left + RegExp.escape(term) + right, 'iu')
  })
}

function materialText(item) {
  const { order, ...meta } = item.meta ?? {}
  const { mode, kind, level, ...question } = item.question ?? {}
  return [item.body, ...Object.entries(meta).map(([name, value]) => ({ [name]: value })), item.blocks, question]
    .filter((part) => part && (typeof part === 'string' || Object.keys(part).length))
    .map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
    .join('\n')
}

// Score overlapping passages and send the original text. A matching paragraph can occur
// anywhere in a book. Structural field names and asset IDs aren't evidence of relevance.
function bestPassage(item, terms, hints, aliases) {
  const text = materialText(item)
  const headings = [item.title, ...topicsOf(item), ...aliases].map(normalize)
  const headingScore = terms.reduce((total, term) => {
    if (term.test(headings[0])) return total + 5
    return total + (headings.some((h) => term.test(h)) ? 4 : 0)
  }, 0)
  const inHeadingHints = hints.map((term) => headings.some((h) => term.test(h)))
  const size = 3200
  let best
  for (let start = 0; ; start += size / 2) {
    const excerpt = text.slice(start, start + size)
    const content = normalize(excerpt.replace(/"[a-z_][\w-]*":|\/api\/assets\/[\da-f-]{36}/gi, ' '))
    let score = headingScore
    let margin = 0
    for (const term of terms) {
      const match = term.exec(content)
      if (!match) continue
      score++
      // Prefer the overlapping window with more context on both sides of the match.
      margin += Math.min(match.index, content.length - match.index - match[0].length)
    }
    // The optional exercise request can refine a topic match, never qualify an unrelated item.
    if (score) {
      const details = hints.filter((term, i) => inHeadingHints[i] || term.test(content)).length
      score += Math.min(details, 3)
      if (!best || score > best.score || (score === best.score && margin > best.margin))
        best = { item, score, margin, excerpt }
    }
    if (start + size >= text.length) break
  }
  return best
}

// materials must already be scoped to the caller's space. Explicit references bypass ranking.
export function retrieveMaterials(materials, { subject, topic, message = '', queries, exclude = [], limit = 5 }) {
  // Models also return space-separated concepts or a short title followed by a qualifier.
  // Keep the literal phrases and recognize complete topic labels at phrase boundaries.
  const terms = queries
    ? patterns([...queries, ...searchTerms(queries.join('\n'), materials, { fromAgent: true })])
    : patterns(topic ? [topic] : searchTerms(message, materials))
  if (!terms.length || !limit) return []
  const hints = topic && message ? patterns(searchTerms(message, materials)) : []
  const aliases = aliasesByTopic(materials)
  const matches = []
  for (const item of materials) {
    if (exclude.includes(item.id) || (subject && item.subject && normalize(item.subject) !== normalize(subject)))
      continue
    const hit = bestPassage(item, terms, hints, aliases(item))
    if (hit) matches.push(hit)
  }
  return matches
    .sort((a, b) => b.score - a.score || Boolean(a.item.question) - Boolean(b.item.question))
    .slice(0, limit)
    .map(({ item, excerpt }) => ({
      id: item.id,
      subject: item.subject,
      title: item.title,
      type: item.type,
      tags: item.tags.slice(0, 12),
      excerpt,
    }))
}
