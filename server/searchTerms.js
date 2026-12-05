import { topicsOf, searchText } from '../shared/topics.js'

const words = new Intl.Segmenter('zh', { granularity: 'word' })
const normalize = (s) => searchText(s).trim().toLowerCase()
const generic = (
  '请 请问 帮 给 我 我的 你 想 要 能 能不能 可以 一下 一些 从 关于 有关 相关 根据 基于 的 和 与 或 中 来 用 是 有 吗 呢 ' +
  '找 找出 查 搜索 查询 推荐 解释 讲 讲解 介绍 说明 使用 运用 计算 等于 多少 如何 怎么 怎样 为什么 什么 哪些 说法 正确 错误 ' +
  '出 出题 生成 练 练习 复习 学习 默写 抄写 题 题目 答案 解析 知识 资料 笔记 学案 教辅 教材 难度 基础 中等 进阶 简单 ' +
  'a an the on in for of about to me please find search explain practice notes'
).split(' ')

// Use word boundaries to separate request language, then keep neighboring
// topic words together. E.g. 三角 + 函数 must not retrieve 二次函数.
export function searchTerms(message, materials, { fromAgent = false } = {}) {
  const query = normalize(message)
  const skip = new Set(generic)
  for (const { subject, type, question } of materials) {
    for (const value of [subject, type, question?.kind, question?.level]) {
      if (value) skip.add(normalize(value))
    }
  }
  const terms = new Set()
  const add = (text) => {
    if (/^(定义|性质|概念|特点|方法|区别|关系|情况|重点|难点)$/.test(text)) return
    if (
      text &&
      (text.length > 1 || text === query) &&
      text.length <= 200 &&
      !skip.has(text) &&
      /\p{L}/u.test(text)
    )
      terms.add(text)
  }
  // These phrases often straddle word boundaries. Keep offsets intact for
  // matching complete labels that span several parts of the request.
  const input = query.replace(
    /[\d一二三四五六七八九十百两几]{1,5}\s*(?:道|个)|知识[库点]|中译英|英译中|(?:单选|多选|填空)题?|(?:选择|判断|简答|默写|抄写)题/g,
    (s) => ' '.repeat(s.length)
  )
  const starts = new Set()
  const segments = words.segment(input)
  let run = ''
  for (const { segment, index, isWordLike } of segments) {
    if (/^ +$/.test(segment) && /[a-z\d]$/.test(run) && /[a-z]/.test(input[index + segment.length] ?? '')) {
      run += ' '
    } else if (!isWordLike || skip.has(segment) || /^\d+$/.test(segment)) {
      add(run.trim())
      run = ''
    } else {
      // An agent's compact query can embed a known label inside a longer phrase.
      // Expand complete labels only, not arbitrary single words from the user's question.
      if (!run || fromAgent) starts.add(index)
      run += segment
    }
  }
  add(run.trim())
  for (const item of materials) {
    const map = item.meta?.roadmap
    const names = new Set([map?.topic, ...(Array.isArray(map?.aliases) ? map.aliases : [])])
    for (const value of [item.title, ...topicsOf(item)]) {
      if (!value) continue
      const label = normalize(value)
      // A complete title such as 光的折射 can include a grammatical separator.
      if (label.length < (fromAgent ? 2 : 3)) continue
      for (let at = query.indexOf(label); at >= 0; at = query.indexOf(label, at + 1)) {
        // A declared skill can occur mid-sentence (e.g. 怎样判断氧化剂).
        // Keep loose tags and short labels out of unrelated compound words.
        if (/[a-z0-9]$/.test(label) && /[a-z0-9]/.test(query[at + label.length] ?? '')) continue
        if (starts.has(at) || (names.has(value) && segments.containing(at)?.index === at)) {
          add(label)
          break
        }
      }
    }
  }
  return [...terms].slice(0, 32)
}
