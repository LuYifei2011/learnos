import { formatReactions, redoxDiagram } from './chemistry.js'
import { learningContext, redactPaths, unsafeMarkdown } from './learningContext.js'
import { structured } from './tutor.js'

const teaching =
  '为一个学生上新课，按 subject、topic 和学段 stageLabel 控制范围和用词，只完成本轮任务。' +
  'turns 是本课按时间排列的记录，每轮先有学生 input，再有教师回复。当前 input 才是本次提交。' +
  'files 中的图片按 imageOrder 表示本次学生手写，辨认时说清读到了什么，字迹不清不要猜。历史手写原图未附。' +
  '以学生所选 materials 为依据。没有合适资料时用可靠的基础知识，不虚构教材内容。' +
  '用第二人称，短段落，先讲清原因，再写必要的式子、单位和适用条件。text 是必填的 Markdown 讲解。' +
  '不要输出链接、图片语法、HTML 或文件标识。'

const stages = {
  diagnostic: '用一句话说清学完能做什么。优先根据 prerequisites 选出关键基础，出一道简短的前置诊断题，先不教新知识。',
  guide1: '根据诊断先补齐缺失的基础，已会的简短带过。从具体情境引出新概念，结合教材原句和相关图示说明原因。' +
    '另用必填字符串 example 写一道完整例题，分步示范如何选择方法、推导和检查。换一个情境，请学生只做第一步。',
  guide2: '承接刚才的分步练习，卡住时先拆解难点，答对时点明做法为何有效。接着请学生完成下一步并说明理由。',
  independent: '总结刚才的方法，再出一道可独立完成的新题，改变情境或提问角度来检验迁移，避免照搬例题或仅改数字。题面不给提示。',
  summary: '给出独立练习的完整解析和自查方法。结合本课实际表现总结核心规律和一处值得复习的细节，不再出题。',
  retest: '本次是隔日复测。针对本课易错处出一道独立新题，变化情境并避开已做题目。只写简短引导，不重讲方法或提示。',
  result: '给出复测题的关键步骤、结论和针对性的复习建议。只根据本次作答判断，不再出题。',
}

const feedback =
  '先逐字核对本轮 input.text 和手写，对照 turns 中最后一个 question。不得把正确答案、历史回答或自己的纠正当成学生说过的话。' +
  '有文字时先返回 studentQuote，120 字以内逐字复制本次全部文字，超过时逐字摘录含结论的连续 12–120 字，保留否定、方向、数字和符号，再判断 verdict。' +
  '完全正确用 correct，部分正确用 partial，错误用 wrong，无法判定、还不会或字迹难辨用 unclear。' +
  '在 text 开头针对这次回答给反馈，指出做对的一步或最先出现的错误和原因，不以追问代替本次作答。'

const followup =
  '本轮只回答学生追问或按要求换讲法，不判分、不改变进度、不另出题。换讲法要用不同的比喻、图解或例子。' +
  'input.focus 是学生正在看的步骤，请针对 turns 中该步骤的内容作答。若正在回看旧步骤，仍须保留当前 stage 的待答题让学生完成。'

const citationTask =
  '按资料中的学习目标 goal 安排讲解和练习，课标要求也可逐字引用。' +
  '原文和图示通过 citations 引用，在 text 中用自己的话解释。资料未覆盖的提问要说明，不能假装见过整本书。' +
  '有直接依据时返回 citations 数组，最多三项，每项格式为 {"source":1,"quote":"连续的原文片段","image":1}。' +
  'source 是 materials 中的序号，从 1 开始。quote 逐字摘录所引资料中的短句，保留原公式，最多 240 字符。' +
  'image 是同一资料中“图片 N”的数字 N，使用时在讲解中指出要观察的具体位置及含义。' +
  '摘录和插图可只给其一。没有对应内容时省略，学生手写不能作为教材引用。'

const redox =
  '示范氧化还原反应的电子转移时可附双线桥，学生请求演示时应附。用已配平的纯文本 equation，条件另写 condition。' +
  '例如 reaction 为 {"equation":"2Na + Cl2 = 2NaCl","electrons":2,"gain":{"element":"Cl","fromVal":0,"toVal":-1},' +
  '"loss":{"element":"Na","fromVal":0,"toVal":1}}。electrons 为转移电子总数，gain 得电子，loss 失电子。'

function invalid() {
  throw Object.assign(new Error('AI 返回的新课内容不完整或格式有误，请重试。'), { status: 502 })
}

function safe(value, limit) {
  return typeof value === 'string' && value.length <= limit && value.trim() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) && !unsafeMarkdown(value)
}

// The model can choose a source and image by number, never supply a URL,
// material ID or title. A real quote in a different source is still invalid.
function citations(rows, sources, evidence) {
  const result = []
  for (const row of Array.isArray(rows) ? rows.slice(0, 12) : []) {
    if (!Number.isInteger(row?.source)) continue
    const index = row.source - 1
    const ref = evidence[index]
    if (!ref) continue
    const { id, title } = sources[index]
    const item = { materialId: id, title }
    if (safe(row.quote, 240) && ref.passages.some(p => p.includes(row.quote.trim()))) item.quote = row.quote.trim()
    if (ref.images.has(row.image)) item.url = ref.images.get(row.image)
    if (item.quote || item.url) result.push(item)
    if (result.length === 3) break
  }
  return result
}

function message(input) {
  return input && { action: input.action, focus: input.focus, text: redactPaths(input.text || '') }
}

// Preserve unit case and mathematical distinctions like x² versus x2.
const questionKey = value => value.trim().normalize('NFC').replace(/\s+/g, ' ')

// Retain every main question even after a long exchange about a single step.
// Historical attachment IDs, names, asset paths and old drawings stay local.
function history(turns) {
  return turns.filter((turn, i) => turn.input?.action !== 'ask' || i >= turns.length - 4).slice(-12)
    .map(({ stage, input, text, example, question, verdict, reaction }) => ({
      stage, input: message(input), text: text.slice(0, 2400), example: example?.slice(0, 2400), question, verdict, reaction,
    }))
}

export async function generateLesson(core, ai, userId, spaceId, sources, lesson, stage, input) {
  const { subject, topic, stageLabel, prerequisites, turns } = lesson
  const attached = core.fileContext(userId, input?.attachments)
  const { materials, files, images, evidence } = learningContext(core, userId, spaceId, sources, attached, { includeGoals: true })
  const ask = input?.action === 'ask'
  const answer = input?.action === 'answer'
  const pending = !['summary', 'result'].includes(stage)
  const example = !ask && stage === 'guide1'
  const question = !ask && pending
  const chemistry = /化学|chemistry/i.test(subject)
  const submitted = answer && message(input).text.trim()
  const fields = [submitted && 'studentQuote', 'text', answer && 'verdict', example && 'example', question && 'question'].filter(Boolean)
  const task = teaching + (answer ? feedback : '') + (ask ? followup : stages[stage]) +
    (question ? '将唯一的新问题写在 question 中，不要在 text 中重复。' : '') +
    (sources.length ? citationTask : '') + (chemistry ? redox : '') +
    (pending ? '保留待答题的关键推理让学生完成，任何字段和引用都不能泄露待答题的答案。' : '') +
    '返回对象的必填字符串字段为 ' + fields.join('、') + '，其余按需附加。'
  const response = await structured(ai, userId, task, {
    subject: redactPaths(subject), topic: redactPaths(topic), stageLabel: redactPaths(stageLabel),
    prerequisites: prerequisites.map(redactPaths), stage, turns: history(turns), input: message(input), materials, files,
  }, images, { task: 'lesson' })
  if (submitted) {
    const quote = typeof response.studentQuote === 'string' && response.studentQuote.trim()
    if (!quote || (submitted.length <= 120 ? quote !== submitted :
        quote.length < 12 || quote.length > 120 || !submitted.includes(quote)))
      throw Object.assign(new Error('AI 未准确核对本次作答，课程进度未改变，请重试。'), { status: 502 })
  }
  function checked(value, limit) {
    if (!safe(value, limit)) invalid()
    return chemistry ? formatReactions(value.trim()) : value.trim()
  }
  const output = { text: checked(response.text, 6000), citations: citations(response.citations, sources, evidence) }
  if (answer) {
    if (!['correct', 'partial', 'wrong', 'unclear'].includes(response.verdict)) invalid()
    output.verdict = response.verdict
  }
  if (example) output.example = checked(response.example, 4000)
  if (question) {
    output.question = checked(response.question, 2400)
    if (stage === 'independent' || stage === 'retest') {
      const key = questionKey(output.question)
      if (turns.some(turn => turn.question && questionKey(turn.question) === key))
        throw Object.assign(new Error('AI 返回了本课已做过的题目，请重试以获取新题。'), { status: 502 })
    }
  }
  if (chemistry && response.reaction) {
    const reaction = redoxDiagram(response.reaction)
    if (reaction && (!reaction.condition || safe(reaction.condition, 24))) output.reaction = reaction
  }
  return output
}
