import katex from 'katex'
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { normalizeMath } from '../shared/mathMarkdown.js'

const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkMath)

export class OutputFormatError extends Error {
  constructor(reason) {
    super('AI 回答格式有误（' + reason + '），请重试。')
    this.status = 502
    this.reason = reason
  }
}

function checkFormula(latex, raw) {
  // JSON may turn \rm or \text into whitespace before Markdown normalizes it.
  if (/\r(?!\n)|\t/.test(raw) || /\n(?:eq|otin|abla)\b/.test(raw))
    throw new OutputFormatError('公式含异常换行或制表符，请正确转义反斜杠')
  try {
    katex.renderToString(latex, { trust: false, maxSize: 20, maxExpand: 1000, strict: 'ignore', throwOnError: true })
  } catch {
    throw new OutputFormatError('公式无法用 KaTeX 排版，请检查命令、括号和转义')
  }
}

function checkMarkdown(value) {
  if (!value.includes('$') && !/\\[([]/.test(value)) return
  const source = normalizeMath(value)
  function visit(node) {
    if (node.type === 'math' || node.type === 'inlineMath') {
      const { start, end } = node.position
      checkFormula(node.value, source.slice(start.offset, end.offset))
    }
    node.children?.forEach(visit)
  }
  visit(markdown.parse(source))
}

// Validate model output only. Student answers and the imported source stay intact.
export function checkAIMath(value, field) {
  if (typeof value === 'string') {
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value))
      throw new OutputFormatError('内容含有无法显示的控制字符，请检查公式转义')
    if (field === 'latex') checkFormula(value, value)
    else checkMarkdown(value)
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key !== 'studentQuote') checkAIMath(child, key)
    }
  }
  return value
}
