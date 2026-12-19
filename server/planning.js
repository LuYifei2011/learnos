import { answerAssistant } from './assistant.js'
import { prepareMix } from './topicMix.js'
import { practiceSettings } from './practice.js'
import { paperFor, planningExams } from './paperFor.js'
import { checkEvidence, examInstructions, worksheetFiles } from './worksheetSources.js'
import { assetURLs, requiredSources, structured } from './tutor.js'

const fail = (message, status = 400) => Object.assign(new Error(message), { status })
const normalize = s => s.trim().normalize('NFKC')
const instructions =
  '你是负责组卷的老师。把本轮要求拆成可执行的练习方案，不生成题干或答案。' +
  '遵守 requirements 中的总题量、学科、题型、难度和 request，留空的自行决定。' +
  '优先使用指定的 required 和 files。sources 是可选片段，不得因检索到无关资料改换训练主题。' +
  '有 paper 时依据 paper.items 及指定用法规划。保留考点原名，区分作答错误和待验证。' +
  '有证据支持的前置疑点可先单独验证，再回到原考点用新情境回测。不要照抄原题、把单次推测当成确诊或引入未学内容。' +
  '用于验证或回测时，不在题干提示待检验的规则、具体解法或关键变换。可以要求学生自己解释某一步。' +
  '没有 paper 时也可从本次附件、明确指定的资料或文字中核对错题。区分教师批注、学生作答与参考答案。' +
  '若要求按错题出卷但无错题证据、明确限定的资料缺失或要求互相矛盾，说明需要补充什么，设 sourceMissing:true、practice:null。' +
  '返回 {reply,practice:{subject,plan:[{topic,kind,level,goal,count,evidence}]},citations:string[]}。' +
  'reply 一两句话说明安排或缺失的依据。citations 仅填确实用到的知识库资料 id。' +
  '按训练顺序排列，每组 topic 是一个简短教材术语，kind 题型，level 难度，goal 简述可核查的能力和命题约束。' +
  '引用考卷时，evidence 填对应 paper.items 的 number 字符串数组，原样复制完整编号。' +
  '没有 paper 时 evidence 留空数组，若能辨认附件题号请在 goal 写清出处。各组 count 为正整数。' +
  '若 requirements.count 是数字，合计必须相等。若为 null，优先按文字要求定题量，否则建议能覆盖目标的最少题数，整份最多 20 题。'

export function initPlanning(app, db, core, ai) {
  const path = '/api/planning/:spaceId'
  app.get(path + '/exams', core.auth, (req, res) => {
    const userId = req.user.id, { spaceId } = req.params
    core.space(userId, spaceId)
    res.json(planningExams(db, core, userId, spaceId))
  })
  app.post(path, core.auth, async (req, res) => {
    const userId = req.user.id, { spaceId } = req.params
    core.space(userId, spaceId)
    const decideCount = req.body?.count === null
    const config = practiceSettings({
      ...req.body, ...(decideCount && { count: 1 }), plan: undefined, worksheet: true, source: 'generate',
    })
    const paper = paperFor(db, core, userId, spaceId, config)
    const { topic, kind, level, count, request, examMode, examExpand } = config
    const subject = config.subject || paper?.items[0].subject || ''
    const requirements = { subject, topic, kind, level, count: decideCount ? null : count, request, examMode, examExpand }
    let mixTask = ''
    if (config.topics) {
      prepareMix(db, core, userId, spaceId, config, decideCount ? 20 : count)
      requirements.topics = config.topics
      requirements.order = config.topicOrder.map(i => config.topics[i])
      mixTask = '本次限选 requirements.topics。requirements.order 逐题列出主考点，取实际总题量对应的前缀，原样复制考点名，可合并同一主考点并调整顺序，保持各考点题量。' +
        (config.mix === 'integrated' ? '每题还应实际运用另一个所选考点，在 goal 中说明。' : '')
    }
    if (!Array.isArray(config.materialIds)) throw fail('请检查知识库资料选择。')
    const attached = worksheetFiles(core, userId, config, paper)
    function bank() {
      return core.materials(userId, spaceId).filter(m =>
        !m.subject || !subject || normalize(m.subject) === normalize(subject) || config.materialIds.includes(m.id))
    }
    const materials = bank()
    const required = requiredSources(materials, config.materialIds)
    if (!paper && !request && !topic && !config.topics && !required.length && !attached.files.length)
      throw fail('请填写知识点或练习要求，也可选择考卷、资料或附件。')
    const deep = { ask: (id, options) => ai.ask(id, { ...options, deep: true }) }
    const check = () => {
      core.space(userId, spaceId)
      if (paper && JSON.stringify(paper) !== JSON.stringify(paperFor(db, core, userId, spaceId, config)))
        throw fail('作答依据已变化，请重新规划。', 409)
    }
    const scope = config.examSources ? examInstructions(config, 'paper.sources') :
      paper ? '仅围绕 paper.items 出变式，先验证疑点，再回测原考点。每组必须引用对应原题号，不添加卷号，尽量覆盖各错因。' : ''
    const { response, sources, retrieval } = await answerAssistant({
      instructions: instructions + scope + mixTask, required, bank: materials, search: true,
      message: [topic, ...(config.topics || []), request, ...new Set(paper?.items.map(i => i.topic))].join(' '),
      refresh() { check(); return bank() },
      respond(task, sources, queries) {
        const urls = assetURLs([required, sources]).slice(0, 12)
        const images = urls.map(url => core.assetData(userId, url, spaceId))
        return structured(deep, userId, task,
          { requirements, paper, required, sources, files: attached.files, urls: [...urls, ...attached.urls], queries },
          [...images, ...attached.images])
      },
    })
    check()
    if (!response.practice) throw fail(response.reply.slice(0, 500), 422)
    const allowed = new Set([...required, ...sources].map(m => m.id))
    const chosen = Array.isArray(response.citations) ? response.citations.filter(id => allowed.has(id)) : []
    const materialIds = [...new Set([...config.materialIds, ...chosen])]
    const before = new Map(materials.map(m => [m.id, m.revision]))
    const selected = requiredSources(bank(), materialIds)
    if (selected.some(m => m.revision !== before.get(m.id))) throw fail('资料已更新，请重新规划。', 409)
    let proposal
    try {
      const { plan } = response.practice
      proposal = practiceSettings({
        ...config, subject: subject || response.practice.subject, materialIds, plan,
        count: decideCount ? plan.reduce((total, g) => total + g.count, 0) : count,
      })
      if (config.topics) {
        const expected = requirements.order.slice(0, proposal.count).sort()
        const actual = proposal.plan.flatMap(g => Array(g.count).fill(g.topic)).sort()
        if (expected.some((name, i) => actual[i] !== name)) throw Error()
      }
      checkEvidence(proposal, paper)
      if (!proposal.subject || !proposal.plan?.length || proposal.plan.some(g => !g.goal ||
        (kind && kind !== g.kind) || (level && level !== g.level)))
        throw Error()
    } catch {
      throw fail('AI 方案的题量、分组要求或来源题号不符，请重新规划。', 502)
    }
    res.json({
      config: proposal, reply: response.reply, retrieval,
      paper: paper && {
        title: paper.title, sources: paper.sources,
        items: paper.items.map(({ number, source, originalNumber, topic, outcome, evidence }) =>
          ({ number, source, originalNumber, topic, outcome, evidence })),
      },
    })
  })
}
