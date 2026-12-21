import { OutputFormatError } from './aiMath.js'

export const singleChoiceTask =
  '单选题必须用 mode=single，只选一项即可完整作答，不设 requiresReasoning=true。' +
  '即使资料要求书写方程式或整卷要求给出过程，单选也只能让学生选出正确的式子、推导或结果。' +
  '有多个区间选项时要明确问完整取值范围或充要条件。' +
  '题干和附加内容不得要求另写方程式、配平、列式、证明、说明理由或展示步骤。必要的方程式和推导写在 solution 中。'

export class SingleChoiceError extends OutputFormatError {}

// Equations in the options and references to someone else's work are legitimate.
function asksForWork(text) {
  if (typeof text !== 'string') return false
  const plain = text.normalize('NFKC').replace(/[*_~\x60]/g, '')
  const english = /\b(?:show (?:your |all )?(?:work(?:ing)?|steps|calculations)|justify your (?:answer|choice)|explain (?:your (?:answer|reasoning)|why)|(?:write (?:down |out )?|derive |balance )(?:the |a |an )?(?:\w+ ){0,3}(?:equation|formula))\b/i
  if (english.test(plain.replace(/\b(?:no need to|do not|without)\s+[^,.;\n]*/gi, ''))) return true
  // Match imperatives separately from descriptions like “某同学写出…” or
  // “下列方程式书写正确的是”. Keep negations local to the instruction.
  const normalized = plain.replace(/[^\S\n]/g, '')
    .replace(/(?:无需|不必|不用|不要求|不需要|不要|不需|无须)[^,。;!?\n]{0,40}?(?=但|[,。;!?\n]|$)/g, '')
  const imperative = /(?:^|请|需|须|要求|先|同时|还应|务必)(?:简要|详细|自行|完整|在草稿纸上|在答题卡上|分别|独立|正确|尝试|简短)*(?:推导|证明|列式|配平|写出|书写|补写|写下|写明|列方程|说明为什么|解释为什么)(?!过程|步骤|正确|错误|如下|的是|合理|的|了|后|时|方法|结果)/
  const written = /(?:务必有|要求有|要有|须有|写出|写下|写明|书写|补写|列出|给出|展示|附上|注明|写上|补全|完成|配平|推导出|说明|解释|分析|阐述|简述|陈述|写)(?!后|的|了).{0,24}(?:方程|反应式|化学式|关系式|表达式|公式|等式|算式|步骤|过程|推导|原因|理由|依据|思路|证明|计算式|为什么)/
  return normalized.split(/[,。;!?\n:]|并且?|然后|再|同时|还需|但/).some(part => {
    if (imperative.test(part)) return true
    const action = part.search(written)
    if (action < 0) return false
    const before = part.slice(0, action)
    return !/下列|以下|哪一|哪个|哪种|同学|学生|某人|小[明红华]|选出|选择|选取|已知|已$/.test(before) ||
      /请(?!选)|要求|先|须|务必/.test(before)
  })
}

export function singleChoiceWork(question) {
  return [question.prompt, ...(question.blocks ?? []).flatMap(b => [b.text, b.latex, b.alt])].some(asksForWork)
}

export function checkSingleChoice(question) {
  if (question.mode !== 'single') {
    if (/单(?:项)?选(?:择)?(?:题|$)/.test(question.kind)) throw new SingleChoiceError('单选题必须使用 single 模式')
    return
  }
  if (question.requiresReasoning === true || singleChoiceWork(question))
    throw new SingleChoiceError('单选题只需选择一项，方程式、推导和理由请放在解析中')
  // "Must satisfy" asks for a necessary condition. When several options
  // are ranges, a strict superset can also be necessary. Ask for the full set.
  if (/(?:必须|应当?|需要?)满足(?:的条件是)?\s*[（(]\s*[）)][。？！.?!]?\s*$/.test(question.prompt) &&
      question.options?.filter(s => (s.match(/[<>≤≥]|\\(?:leq?|geq?|lt|gt)\b/g) || []).length >= 2).length >= 2)
    throw new SingleChoiceError('区间选项请明确问完整取值范围或充要条件，避免多个选项都满足必要条件')
  // Do not inherit a mixed worksheet's instructions for its written problems.
  question.requiresReasoning = false
}
