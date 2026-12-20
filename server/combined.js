import { OutputFormatError } from './aiMath.js'
import { slotLabel } from '../shared/answerSlots.js'
import { combinedModes } from '../shared/topics.js'

const text = (s, max = 500) => typeof s === 'string' && s.trim() && s.length <= max
const key = s => s.trim().normalize('NFKC')
const fail = reason => { throw new OutputFormatError(reason) }

export const rubricTask =
  '解答题和实验题用 mode=text 和 requiresReasoning=true，question.prompt 只写公共题干。与 tags 同级另给 parts 数组，每项为 ' +
  '{"prompt":"本小问要求，不带题号","steps":[{"topic":"所选考点原名","criterion":"此步应有的列式、推导或关键判断","marks":2}]}。' +
  '系统自动编号。多考点大题至少两问，递进且相互关联。按小问写 answer 和 solution。每个得分步骤单独对应一个考点和正整数分值，同一问可考多个点，同一考点可出现多次。' +
  '实验题至少两问、全题至少两空。生物、化学等情境可在同一问内混合多空和简答。解答题也可按此结构设空。每空在 part.prompt 原位写 ___，不得预填答案或编号。' +
  '每问有几空就按出现顺序给几个 part.blanks 项，每项为 {"answer":"该空标准答案","topic":"所选考点原名","criterion":"本空独立评分依据","marks":1}。每空单独评分，不把几空合成一步。' +
  '含填空的大题中，纯填空小问 steps 为空数组，混合小问或纯简答小问的 steps 只写简答的得分步骤，并给 part.shortAnswer 作为简答参考答案。在 prompt 明确写出简答要求。question.answer 仍给文字答案。' +
  '选择题只设一组选项，一次选择完成作答。单选用 single，多选用 multiple 且至少两个正确选项。多考点选择题与 tags 同级返回 topicUses 字符串数组，按 tags 顺序逐点写一句具体的判断依据，不引用选项字母。' +
  '必须给出 question.solution。tags 逐字列出本题所有考点，指定主考点排第一。'

// Generate the visible part numbers and the private grading keys together.
// Only a validated rubric, never arbitrary extra tags, can grant joint credit.
export function readRubric(item, question, topics, kind) {
  if (question.mode !== combinedModes[kind] || !question.solution?.trim() ||
      (question.mode === 'multiple' && question.answer.length < 2))
    fail('请按所选题型出题并给出完整解析，多选题至少有两个正确选项')
  const names = new Map(topics.map(t => [key(t), t]))
  if (item.tags.length !== topics.length || new Set(item.tags.map(key)).size !== topics.length ||
      !item.tags.every(t => names.has(key(t)))) fail('tags 须准确列出本题所有考点')
  if (question.mode === 'text' && !text(question.answer, 64000)) fail('解答题需要按小问给出文字答案')
  if (question.mode !== 'text') {
    if (topics.length === 1) return [{ id: 1, part: 1, topic: topics[0], criterion: question.solution }]
    const uses = item.topicUses
    if (!Array.isArray(uses) || uses.length !== item.tags.length ||
        !uses.every((s, i) => text(s) && key(s) !== key(item.tags[i])))
      fail('topicUses 须按 tags 顺序逐点说明判断依据')
    return topics.map((topic, i) => ({
      id: i + 1, part: 1, topic, criterion: uses[item.tags.findIndex(t => key(t) === key(topic))].trim(),
    }))
  }
  const { parts } = item
  if (!Array.isArray(parts) || parts.length < (topics.length > 1 ? 2 : 1) || parts.length > 20)
    fail('请用 parts 分列解答题各问，综合大题至少两问')
  const rubric = [], slots = [], references = []
  const mixed = parts.some(p => p?.blanks?.length)
  let blankCount = 0
  const prompts = parts.map((part, index) => {
    if (!text(part?.prompt, 4000)) fail('每个小问需要题干')
    const blanks = part.blanks ?? []
    const steps = part.steps ?? []
    const holes = /[_＿]{3,}/g
    if (!Array.isArray(blanks) || blanks.length !== (part.prompt.match(holes)?.length ?? 0))
      fail('请用 ___ 标出每一空，并按题面顺序逐空给出 blanks 评分依据')
    if (!Array.isArray(steps) || steps.length > 20 || (!steps.length && !blanks.length) ||
        (part.shortAnswer && !steps.length))
      fail('每个小问至少有一个空或简答步骤，简答须给出独立评分步骤')
    let total = 0
    function addField(address, scoring, reference) {
      if (slots.length >= 100) fail('每题填空和简答作答区合计最多 100 个')
      const field = { slot: slots.length + 1, part: index + 1, ...address }
      slots.push(field)
      if (mixed) {
        if (!text(reference, 8000)) fail('请分别提供每空的 answer 及简答部分的 shortAnswer')
        references.push(slotLabel(field) + '　' + reference.trim())
      }
      for (const s of scoring) {
        const topic = text(s?.topic, 4000) && names.get(key(s.topic))
        if (!topic || !text(s.criterion) || !Number.isInteger(s.marks) || s.marks < 1 || s.marks > 100)
          fail('每空和每个步骤需要指定考点、评分依据和正整数分值')
        rubric.push({ id: rubric.length + 1, ...(mixed ? field : { part: field.part }),
          topic, criterion: s.criterion.trim(), marks: s.marks })
        total += s.marks
      }
    }
    blanks.forEach((blank, i) => addField({ blank: i + 1 }, [blank], blank?.answer))
    if (steps.length) addField({ short: true }, steps, part.shortAnswer)
    blankCount += blanks.length
    let number = 0
    const prompt = part.prompt.trim().replace(holes, () => '〔' + (++number) + '〕＿＿＿')
    return '（' + (index + 1) + '）' + prompt + '（' + total + ' 分）'
  })
  if (kind === '实验题' && (parts.length < 2 || blankCount < 2))
    fail('实验题至少需要两问和两个独立评分的填空')
  if (new Set(rubric.map(s => s.topic)).size !== topics.length) fail('评分步骤没有覆盖本题全部考点')
  if (mixed) {
    question.answerSlots = slots
    question.answer = references.join('\n\n')
    if (question.answer.length > 64000) fail('请精简各空和简答的参考答案')
  }
  question.requiresReasoning = slots.some(field => field.short)
  question.partCount = parts.length
  const instruction = mixed ? (question.requiresReasoning ? '请按编号逐空填写，简答部分单独作答。' : '请按编号逐空填写。') : '请写出各问的关键步骤。'
  question.prompt = [question.prompt, instruction, ...prompts].join('\n\n')
  return rubric
}

export const stepTask =
  '按 rubric 的 id 顺序逐步批改。返回 steps:[{id,status,evidence,from}]，每步一次。evidence 简短引用学生实际文字、草稿或可辨认的推导并说明判断，绝不能把参考解法当成学生作答。' +
  '先定位首个独立错误。status 为 correct（有依据的正确步骤）、error（本步新发生的独立错误）、carried（沿用先前错值，但本步方法与代入运算正确）、blank（明确未作答）、unclear（缺过程、看不清或不足以定位）。' +
  '仅 carried 填 from，指向之前根本错误的步骤 id。代入学生前问的值重新计算，方法正确的连带结果给该步全分，不重复扣分。若本步另有新错误仍判 error。' +
  '同一小问不同考点分别判定。选择题干扰项只提示可能误区，单凭选项不能判断具体考点对错。整题 correct 按最终答案，reasoningValid 按推导，feedback 简述首错与后续独立错误。'

const statuses = new Set(['correct', 'error', 'carried', 'blank', 'unclear'])

// Never infer the failed skill from the overall verdict or a distractor.
// A missing row or a broken dependency is uncertainty, not a second error.
export function assessSteps(rubric, rows, format, { emptySlots = [], partMaps } = {}) {
  const steps = []
  for (const { id, marks, part, slot = part, blank, short } of rubric) {
    if (emptySlots.includes(slot)) {
      steps.push({ id, status: 'blank', evidence: slotLabel({ part, blank, short }) + '未作答。', earned: 0 })
      continue
    }
    const matches = Array.isArray(rows) ? rows.filter(r => r?.id === id) : []
    const row = matches.length === 1 ? matches[0] : {}
    const carried = row.status === 'carried'
    const valid = statuses.has(row.status) && text(row.evidence, 1000) &&
      (!carried || (Number.isInteger(row.from) && steps[row.from - 1]?.status === 'error'))
    const status = valid ? row.status : 'unclear'
    // Resolve only an identifier from this question's current, final pad.
    // Grading does not depend on the model being able to locate the writing.
    const box = ['error', 'carried'].includes(status) && partMaps?.get(slot)?.get(row.anchor)
    const label = status === 'error' && text(row.label, 16) && !/[\n$]|扣分|\d\s*分/.test(row.label)
      ? row.label.trim() : undefined
    steps.push({
      id, status, evidence: valid ? format(row.evidence.trim()) : '没有可核实的步骤依据。',
      ...(box && { box: box.slice(0, 4), ...(label && { label }) }),
      ...(!valid && { unverified: true }),
      ...(valid && carried && { from: row.from }),
      ...(marks && { earned: status === 'unclear' ? null : ['correct', 'carried'].includes(status) ? marks : 0 }),
    })
  }
  return steps
}

// One topic is counted at most once per attempt, even across several parts
// or after subsequent library edits merge two aliases.
export function topicEvidence(snapshot, result, state, row, resolve) {
  const groups = new Map()
  const choice = snapshot.question.mode !== 'text'
  const independent = !row.assisted && !result.self && !state.uncertain && (!row.target || state.elapsed <= row.target * 1000)
  for (const step of snapshot.rubric) {
    const node = resolve(step.topic)
    if (!groups.has(node)) groups.set(node, [])
    groups.get(node).push({ ...step, ...result.steps?.[step.id - 1] })
  }
  const points = new Map()
  for (const [node, steps] of groups) {
    const wrong = steps.some(s => s.status === 'error')
    const positive = steps.some(s => ['correct', 'carried'].includes(s.status))
    const complete = steps.every(s => ['correct', 'carried'].includes(s.status))
    const attempted = choice ? !!state.answer?.length || result.correct != null :
      steps.some(s => s.status && !s.unverified && s.status !== 'blank')
    const outcome = wrong ? 'wrong' : complete && independent ? 'correct' : positive || attempted ? 'verify' : 'unknown'
    const detail = steps.map(s => {
      const prefix = choice ? '' : slotLabel(s) + ' · '
      const carried = s.from ? '沿用' + slotLabel(snapshot.rubric[s.from - 1]) + '错值，方法正确。' : ''
      return prefix + carried + (s.evidence || '缺少可独立判断本考点的作答依据。')
    }).join('\n\n')
    points.set(node, { outcome, detail, ...(outcome === 'verify' && !positive && { combined: true }) })
  }
  return points
}
