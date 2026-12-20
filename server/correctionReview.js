import { answerTask, assetURLs, imageOrder, missingFrames, privateURLs, structured, submission } from './tutor.js'

const solveTask =
  '独立解题。按原题面和 imageOrder 对应的附图求解，选项按顺序从 A 开始。' +
  '检查条件是否充分、图文是否矛盾、是否有多解。图形参数只用于还原图像，不可作为额外已知条件。' +
  '返回 {solution:"给学生看的关键推导和结论"}。信息不足时指出具体缺失或歧义，不擅自补题。'

const compareTask =
  '核查题目和批改争议。independent 是一份独立解答，reference 是原参考，grade 是原批改。' +
  '逐一核实这些材料，结合 category 和 note 解释争议，指出可验证的依据和必要的订正。' +
  '返回 {verdict:"valid"|"issue"|"uncertain",explanation:"简洁的核查结论与依据",correct:boolean|null,answer?:string|string[],prompt?:string}。' +
  'valid 表示未发现问题，issue 表示确有问题，证据不足用 uncertain。不要猜测教学范围或补写缺失条件。' +
  'correct 只按原题面判断 student 的实际作答和必要推导，推导有误按错，跳过、缺少证据或字迹难辨用 null。' +
  '核对手写时在 explanation 说明实际读到的内容。不要凭原批改或备注猜测笔迹。' +
  '仅在原题有歧义或缺漏且能可靠修订时给 prompt，写出可供重练的完整新题干，保留题型、原有信息、选项、题图和空数。' +
  '不得透露答案或解法，不要重写含插图链接的题干。给出 prompt 时必须同时给修订后的参考 answer，在 explanation 区分原题判断与修订内容。' +
  '不改题干时仅在原参考错误、能确定新答案时给 answer。单选用一个大写字母，多选用不重复的大写字母数组，' +
  '填空按空序给出字符串数组，其他题用字符串。勿返回链接或图片。'

const text = value => typeof value === 'string' ? value : undefined

// Imported questions and blocks can carry arbitrary extra fields. Project the
// displayed problem explicitly so a hidden answer never seeds the blind solve.
function visibleBlock(block) {
  const { type } = block
  const alt = text(block.alt)
  if (type === 'image') return { type, alt, url: text(block.url) }
  if (type === 'svg') return { type, alt, svg: text(block.svg) }
  if (type === 'math') return { type, latex: text(block.latex) }
  if (type !== 'graph') return { type, text: text(block.text) }
  const list = (v, valid) => Array.isArray(v) && v.every(valid) ? v : undefined
  return {
    type, alt, expression: text(block.expression), expressions: list(block.expressions, v => typeof v === 'string'),
    x: list(block.x, Number.isFinite), y: list(block.y, Number.isFinite), interactive: block.interactive === true,
    points: Array.isArray(block.points) ? block.points
      .filter(p => Number.isFinite(p?.x) && Number.isFinite(p.y))
      .map(({ x, y, label }) => ({ x, y, label: text(label) })) : undefined,
  }
}

function invalid() {
  throw Object.assign(new Error('AI 纠错结果格式有误，请重新核查或手动订正。'), { status: 502 })
}

function checkedText(value) {
  if (!text(value)?.trim() || value.length > 8000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value) ||
      /\/api\/|data:image\/|!\[|https?:\/\/|\\[hv]?phantom\b/i.test(value)) invalid()
  return value.trim()
}

function revisedPrompt(question, value) {
  const prompt = checkedText(value)
  const slots = s => s.match(/[_＿]{2,}/g)?.length || 0
  if (/!\[/.test(question.prompt) || /(?:答案|解析)\s*(?:[：:]|[为是](?!什么))|<img\b/i.test(prompt) ||
      (question.mode === 'blanks' && slots(question.prompt) !== slots(prompt))) invalid()
  return prompt
}

function suggestedAnswer(core, question, value) {
  const array = ['multiple', 'blanks'].includes(question.mode)
  if (Array.isArray(value) !== array || (array && (!value.length || value.length > 100)) ||
    (question.mode === 'blanks' && value.length !== question.answer.length)) invalid()
  const answer = array ? value.map(checkedText) : checkedText(value)
  try {
    return core.validateQuestion({ ...question, answer }).answer
  } catch (error) {
    if (error.status === 400) invalid()
    throw error
  }
}

export async function reviewQuestion({ item, userId, spaceId, core, ai, category, note, captures = [] }) {
  const current = submission(item, captures)
  const { kind, mode, prompt, options, blocks, answer, solution, requiresReasoning } = item.question
  const question = {
    kind, mode, prompt, options, blocks: blocks?.map(visibleBlock), requiresReasoning: requiresReasoning === true,
    answerSlots: item.question.answerSlots,
    blankCount: mode === 'blanks' ? answer.length : undefined,
  }
  const urls = assetURLs(question)
  const images = urls.map(url => core.assetData(userId, url, spaceId))
  const refs = privateURLs(question).map(url => ({ id: url.split('/').at(-1) }))
  if (refs.length) {
    const files = core.fileContext(userId, refs)
    urls.push(...files.urls)
    images.push(...files.images)
  }
  const blind = await structured(ai, userId, solveTask, { question, imageOrder: urls }, images, { task: 'review' })
  const independent = checkedText(blind.solution)

  // The second request is the only one allowed to include personal evidence.
  core.space(userId, spaceId)
  const { correct, reasoningValid, feedback, skipped, mastery } = item.result
  const incomplete = current.missing.length > 0 || missingFrames(current)
  const task = answerTask(item.question, current)
  const review = await structured(ai, userId, compareTask + (task ? '在 student 中，' + task : ''), {
    question, independent, category, note, reference: { answer, solution },
    grade: { correct, reasoningValid, feedback, skipped, mastery },
    student: { answer: current.answer, handwritten: current.handwritten, components: item.state.values, incomplete },
    imageOrder: [...urls, ...imageOrder(item.question, current.captures)],
  }, [...images, ...current.captures.map(c => c.url)], { task: 'review' })

  const { verdict } = review
  if (!['valid', 'issue', 'uncertain'].includes(verdict) || ![true, false, null].includes(review.correct)) invalid()
  const rewrite = verdict === 'issue' && review.prompt != null && review.prompt !== prompt
  if (rewrite && review.answer == null) invalid()
  return {
    verdict, solution: independent, explanation: checkedText(review.explanation),
    correct: skipped || incomplete || verdict === 'uncertain' ? null : review.correct,
    ...(rewrite && { prompt: revisedPrompt(item.question, review.prompt) }),
    ...(verdict === 'issue' && review.answer != null && { answer: suggestedAnswer(core, item.question, review.answer) }),
  }
}
