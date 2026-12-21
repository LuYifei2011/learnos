import { OutputFormatError } from './aiMath.js'
import { difficultyLevels as levels } from '../shared/questionBlueprint.js'

export const difficultyGuide =
  '按必须完成的独立判断定难度：基础只需识别一个概念或直接用一次关系；中等要关联两步、辨别条件或转换表示；' +
  '进阶必须自主选择模型、讨论临界情形、设计对照、提出反例或综合多条独立证据，单纯增加计算量或填空数量不算进阶。'

export const qualityTask = difficultyGuide +
  '先从资料例题归纳考法、易错原因和能力要求，借鉴 assessment 的线索，换设问和推理路径，不复述例题。' +
  '按 blueprint 安排，未指定时采用 suggestedKind 和 suggestedLevel；用户明确要求、已定方案和补练目标优先。' +
  '读图或读表题必须从图表获取必要信息，并用学科知识作出判断，避免只找最大最小值。优先用合适的原图，禁用带答案、讲解或标记正确项的教学图。无合适图时原创有单位的 Markdown 数据表或函数图。' +
  '选择题干扰项各对应一种真实误区，解析说明关键干扰项错因。实验题要检验变量控制、证据解释或方案评价。'

// Extract only from material already selected for this request. Keep cues short
// and traceable to the passage, with no extra access to the learner's history.
export function assessment(sources, urls) {
  const cues = []
  for (const [index, source] of sources.entries()) {
    const text = source.excerpt ?? [source.body, source.question?.prompt, source.question?.solution].filter(Boolean).join('\n')
    const lines = text.split(/\n+/).map(s => s.replace(/[*#]/g, '').trim()).filter(Boolean)
    const cue = { source: index + 1 }
    for (const [key, pattern] of [
      ['method', /学案中的考法|学案考法|解题关键|典型例题|命题角度|解题思路|分析流程|训练目标/],
      ['trap', /易错|易混|误区|错因|容易混淆|错误原因/],
    ]) {
      const i = lines.findIndex(line => pattern.test(line))
      if (i >= 0) cue[key] = (lines[i].length < 14 ? lines[i] + ' ' + (lines[i + 1] || '') : lines[i]).slice(0, 100)
    }
    const skills = [
      ['证据与对照', /对照|控制变量|实验方案|实验设计/], ['临界与分段', /临界|分类讨论|分段|边界/],
      ['图表推断', /图像|曲线|图示|表中|如图/], ['定量推理', /计算|求出|求解|定量/],
      ['辨析与反例', /反例|辨析|是否一定|判断正误/],
    ].filter(([, re]) => re.test(text)).map(([skill]) => skill)
    if (skills.length) cue.skills = skills
    const figures = urls.flatMap((url, i) => text.includes(url) ? [i + 1] : [])
    if (figures.length) cue.imageNumbers = figures
    if (Object.keys(cue).length > 1) cues.push(cue)
    if (cues.length === 6) break
  }
  return cues.length ? cues : undefined
}

// A request for one illustrated item in a mixed sheet must not force a
// picture into every slot. Only pin the original on an unambiguous request.
export function originalFigure(config) {
  const request = config.request || ''
  if (config.worksheet && config.count > 1 && !/每(?:道)?题|各题|全部题/.test(request)) return false
  if (/(?:不要|不必|不用|无需|禁止|不要求|可以不).{0,8}原图|没有.{0,6}原图|原图.{0,6}(?:可选|优先|即可替代)/.test(request)) return false
  return /(?:把|将)原图(?:放|插|附|加|贴)|(?:必须|务必|请|要求)(?:直接)?(?:使用|采用|附上|插入|引用|保留)(?:资料中?的?)?原图/.test(request)
}

export const figureTask =
  '用户明确要求用原图。题中用 image 块或 Markdown 图片嵌入所需原图 urls 地址，不能用表格替代。' +
  '若图有知识讲解，可以考查需要读图并进一步推理的新问题，只要图中文字没有直接给出本题答案。不得虚构图中数值。'

export function includesFigure(question, urls) {
  const displayed = [question.prompt, ...(question.options || []),
    ...(question.blocks || []).filter(b => b.type === 'markdown').map(b => b.text)].join('\n')
  if (question.blocks?.some(b => b.type === 'image' && urls.includes(b.url))) return true
  const pictures = displayed.replace(/`{3}[\s\S]*?`{3}|`[^`]*`/g, '').matchAll(/(?<!\\)!\[[^\]]*\]\(([^)]+)\)/g)
  return [...pictures].some(([, url]) => urls.includes(url))
}

const solve = difficultyGuide +
  '你只看到待测题面。独立求解并检查条件、科学性、图文一致性、选项唯一性和泄题。不得补充决定答案的假设。' +
  '每题单独返回 {"items":[{"number":1,"valid":true,"level":"中等","answer":"B","basis":"关键计算或依据"}]}，按输入序号和顺序。' +
  'level 依据实际所需能力，不猜命题难度。single 返回大写字母，multiple 返回字母数组，blanks 按空返回字符串数组，其他题返回含所有小问结论的文字。' +
  '单选多解、缺条件、图示有误或提示直接给答案时 valid=false，basis 写明问题。'
const compare =
  '审查两份独立解答。允许不同表述、等价单位、有效数字的等值写法及其他合理解法。逐问核查参考答案、解析、给分依据的科学性与完整性。' +
  '若任一关键结论冲突、条件不足或参考解答有实质错误则 valid=false。按顺序返回 {"items":[{"number":1,"valid":true,"basis":"简短理由"}]}。'

function results(reply, entries) {
  const items = reply?.items
  if (!Array.isArray(items) || items.length !== entries.length ||
      items.some((r, i) => r?.number !== entries[i].number || typeof r.valid !== 'boolean' || typeof r.basis !== 'string' || !r.basis.trim()))
    throw new OutputFormatError('独立审题的题号或核查依据不完整')
  return items
}

function choiceMatches(q, value) {
  if (q.mode === 'single') return value === q.answer
  return Array.isArray(value) && value.length === q.answer.length &&
    q.answer.every(key => value.includes(key))
}

// The blind pass never receives the title, labels, answer, solution, rubric,
// source excerpts, other attempts or images absent from the visible paper.
export async function reviewQuestions(entries, urls, ask) {
  const questions = entries.map(({ number, snapshot: { subject, question: q } }) => ({
    number, subject, mode: q.mode, kind: q.kind, prompt: q.prompt, options: q.options, blocks: q.blocks?.map(block =>
      Object.fromEntries(Object.entries(block).filter(([key]) => !['solution', 'answer', 'rubric', 'correct'].includes(key)))),
  }))
  async function request(stage, task, items) {
    const text = JSON.stringify(items.map(({ number }) => questions.find(q => q.number === number)))
    const data = { stage, items, urls: urls.filter(url => text.includes(url)) }
    const run = async instruction => results(await ask(instruction, data), items)
    try {
      return await run(task)
    } catch (err) {
      if (!(err instanceof OutputFormatError)) throw err
      return run(task + '上次审题回复格式有误，请严格按所给题号和字段返回，计算用纯文本，避免公式转义错误。')
    }
  }
  const solved = await request('solve', solve, questions)
  const issues = entries.map(() => '')
  const written = []
  for (const [i, { snapshot, number, level }] of entries.entries()) {
    const q = snapshot.question, r = solved[i]
    const target = level || q.level
    const choice = ['single', 'multiple'].includes(q.mode)
    if (!r.valid) issues[i] = '独立审题发现条件、图示或答案存在歧义'
    else if (!levels.includes(r.level)) throw new OutputFormatError('独立审题未给出有效难度')
    else if (levels.includes(target) && Math.abs(levels.indexOf(target) - levels.indexOf(r.level)) === 2)
      issues[i] = '独立审题判为' + r.level + '，请调整到' + target + '要求'
    else if (choice) {
      if (!choiceMatches(q, r.answer)) issues[i] = '独立解题与选项答案不一致'
    } else {
      if (q.mode === 'blanks' ? !Array.isArray(r.answer) || r.answer.length !== q.answer.length ||
        r.answer.some(a => typeof a !== 'string' || !a.trim()) : typeof r.answer !== 'string' || !r.answer.trim()) {
        issues[i] = '独立解答未覆盖全部作答区'
      } else written.push({ ...questions[i], independent: r.answer, basis: r.basis,
        reference: q.answer, solution: q.solution, rubric: snapshot.rubric })
    }
    // Anything after the first rejection is regenerated, so avoid paying
    // to compare a written solution that's already going to be discarded.
    if (issues[i]) break
  }
  if (written.length) {
    const checked = await request('compare', compare, written)
    for (const check of checked) if (!check.valid)
      issues[entries.findIndex(e => e.number === check.number)] = '独立解答与参考答案或评分依据有冲突'
  }
  return issues
}
