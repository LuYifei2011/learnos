import { formatReactions } from './chemistry.js'

export const optionTask =
  '另加 optionNotes 数组用于直接批注选择题的选项。每条为 {code:"A",kind:"replace"|"explain",quote:"原词",correction:"订正内容"}。' +
  'code 是 options 顺序对应的大写字母，绝不标记参考答案中的选项。只批注学生错选的选项，每项只指出一处具体差异，避免复述正确选项、解析或板书。排序题只指出哪两项顺序颠倒。' +
  '陈述本身有误用 replace。quote 原样复制该选项中能唯一定位的最短错词或短语，公式复制完整的 $...$，不加引号。' +
  'correction 写一句可直接读懂的正确表述，例如 quote 为“只”，correction 写“既作氧化剂，也作还原剂”。' +
  '若题目要求选择错误或不正确的陈述，或选项本身正确但不符合题意，用 explain，quote 留空，说明此项为何不选，切勿改成错误陈述。' +
  '每条不超过 30 个汉字，公式用 $...$。没有把握时省略该条。'

// "Choose the incorrect statement" tests a different proposition. Avoid
// presenting a rewrite of a true distractor as a factual correction.
function exclusionReason(q) {
  const text = [q.prompt, ...(q.blocks || []).map((b) => b.text)].join(' ').replace(/[\s*_]/g, '')
  if (/不正确|(?:错误|有误)(?:的|是|[（(?？]|$)|选错|incorrect|nottrue|isfalse/i.test(text))
    return '题干要求选出错误的陈述。'
  if (/不(?:成立|符合|合理|恰当|属于|可能|适当)/.test(text)) return '注意题干中的否定条件。'
}

export function optionNotes(raw, { question: q, subject }, selected) {
  if (!Array.isArray(raw) || !['single', 'multiple'].includes(q.mode) || !q.answer?.length) return []
  const exclusion = exclusionReason(q)
  const picked = selected === undefined ? null : new Set([selected].flat())
  const notes = new Map()
  for (const n of raw.slice(0, 64)) {
    if (typeof n?.code !== 'string' || !/^[A-Z]$/.test(n.code) || q.answer.includes(n.code)) continue
    if (picked && !picked.has(n.code)) continue
    const label = q.options?.[n.code.charCodeAt(0) - 65]
    if (!label || notes.has(n.code) || typeof n.correction !== 'string') continue
    let correction = n.correction.trim()
    if (!correction || correction.length > 240 || /!\[|\]\(|[\r\n]/.test(correction)) continue
    const kind = exclusion || n.kind === 'explain' ? 'explain' : 'replace'
    if (exclusion && n.kind !== 'explain') correction = exclusion
    if (/化学|chemistry/i.test(subject)) correction = formatReactions(correction)
    let quote = kind === 'replace' && typeof n.quote === 'string' ? n.quote.trim() : ''
    if (quote.length > 160 || !label.includes(quote) || label.indexOf(quote) !== label.lastIndexOf(quote))
      quote = ''
    notes.set(n.code, { code: n.code, kind, quote, correction })
  }
  return [...notes.values()]
}
