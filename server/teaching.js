import { redoxDiagram } from './chemistry.js'
import { boardEntries, boardTurns } from '../shared/boardHistory.js'
import { draftMaps } from './draftAnnotations.js'

export const boardTask =
  '请像老师一样直接在学生草稿上讲解。需要示范或纠正时附加 board 数组，按教学顺序列动作。' +
  '如果提供 draftPageOrder，它按显示顺序列出各页的 page 标识。board 始终用标识，文字中用该标识在列表中的位置（从 1 开始）称呼页码。' +
  '只标在本次 imageOrder 中 layer=draft 且 final=true 的图上。page 为草稿页码，默认 draftPage。draftPages 列出带编号的页。' +
  '动作格式 {page,type,anchor?,to?,side?,role?,tone?,text?,block?,standalone?,redraw?}。anchor 如 "R3" 指当前页青框中的笔迹。' +
  '若框内有多字或多符号，要精确截取目标部分，如 {"region":"R3","span":[0.36,0.64],"yRange":[0,0.8]}。span 是该框从左至右的比例范围，yRange 是从上至下，省略表示整段。' +
  'type=label 在 anchor 旁写 text。circle 圈出、underline 划线、strike 划去原内容，可带短标签。先标重点，再用 connect 从 anchor 连箭头至 to（目标格式同 anchor），text 写变化、理由或数量。' +
  '要在学生画的图形内部补辅助线、方向或角标，使用 path。例 {type:"path",anchor:"R3",points:[[0.5,0],[0.5,1]],dashed:true,arrow:false}。points 为 2–24 个相对 anchor 的点，左上角 [0,0]，右下角 [1,1]，按顺序连线。' +
  'side=above/below/left/right，tone=red 订正、blue 讲解、green 肯定。标签通常 4–14 字，公式用 $...$。' +
  '每个动作标注 role。root 只圈出最早且能确定的关键错误，圈旁用短语直接订正或提示自查，同一错因只圈一次。若学生在别处用对了同一规则，优先提示对照那一步，别凭空推断原因。' +
  'consequence 是由此引起的后续错误，只选必要处用 strike 加简短订正，避免逐项涂改。correct 只用 label 标一个小勾肯定可对照的正确步骤。reasoning 用于必要的推导。conclusion 仅用于必要的新结论。' +
  '各学科都优先贴着原稿批注、连线或在原图上补画。空间由系统安排，定位可靠时即使拥挤也要给 anchor。氧化还原的双线桥使用专用 redox 动作。' +
  '仅在原处放不下或定位失败时，系统才在下方完整重绘。为依赖原稿的短批注和公式提供 standalone，写清原句或完整算式、订正与理由。普通 connect 的 standalone 必须包含两端对象和变化，公式用箭头串起完整步骤。独立可读的 write 无需重复。' +
  '涉及图形的 path、连线和图注同时给 redraw，格式为 {type:"diagram",svg,alt} 或 {type:"graph",expression,x,y,points,alt}，按下述 block 规则重画完整原图和所需辅助线、方向、关键标注，如几何作图、受力分析、电路等。每幅图用一个完整示范，不能只给孤立线段或文字。graph 和 diagram 的 block 本身必须是完整图，无需另给 redraw。' +
  '没有可定位的笔迹时也可在纸上写讲解。用 write 的 text 写一个清晰的推理或运算步骤（Markdown 和公式），通常 1–4 步。' +
  'graph 用 block:{expression:"x^2",x:[-3,3],y:[-1,9],points:[{x:0,y:0,label:"顶点"}],alt}，也可用 expressions 数组画多条曲线。alt 只描述图上给定的信息，不透露待求结论。' +
  'diagram 用 block:{svg:"带 viewBox 的简短 SVG，仅基本图形、线和文字",alt:"图意、标注及其关系"}。' +
  '步骤或配图与学生某一行相关时，用 anchor 和 side 指定它附近的空白。write/graph/diagram 可无 anchor，redox 在得失电子的两组数据内定位，其余必须有 anchor。不要猜测模糊笔迹或填写整页坐标。不要向学生提及内部的 R 编号。' +
  '如果学生已经写出式子或画了图，优先在原稿上标出需要澄清或修改的部分。草稿有改动时，重读新图，按需重新定位仍然有用的讲解。' +
  'previousBoard 表示当前可见的讲解，旧版仅在对话里保留文字摘要。只用本次快照中的编号定位。每轮最多 24 个动作。'

export const redoxTask =
  '有手写氧化还原分析且化合价、氧化剂、还原剂或氧化性强弱判断出错时，务必针对出错的反应画双线桥。请求演示双线桥时也这样做。每个反应只用一个 board 动作，禁止用两个 connect、半反应文字或 SVG 代替。' +
  '格式示例 {type:"redox",page:1,equation:"2Na + Cl2 = 2NaCl",electrons:2,gain:{element:"Cl",fromVal:0,toVal:-1,anchor:"R2",to:"R5"},loss:{element:"Na",fromVal:0,toVal:1,anchor:"R1",to:"R4"}}。' +
  'equation 必须是配平的完整反应式，纯文本，数字直接写，离子电荷如 Fe^3+，反应条件另写 condition。electrons 是转移电子总数。gain 为得电子的元素，loss 为失电子的元素。fromVal、toVal 是反应前后化合价。' +
  'anchor 和 to 分别精确定位同一反应物、产物中的同种元素（可用 span 和 yRange，仅框元素符号，不含上方化合价或下方箭头）。元素多次出现时可给 occurrence:[左侧第几次,右侧第几次]，从 1 开始。笔迹不清时省略定位，仍须提供完整 redox 供下方重画。'

const interval = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] < v[1]
const fraction = (v) => interval(v) && v[0] >= 0 && v[1] <= 1
const portion = (a, b, f) => a + (b - a) * f

function anchor(value, boxes) {
  if (!boxes || !value) return
  const { region, span = [0, 1], yRange = [0, 1] } = typeof value === 'string' ? { region: value } : value
  const box = boxes.get(region)
  if (!box || !fraction(span) || !fraction(yRange)) return
  const [l, t, r, b] = box
  const rect = [portion(l, r, span[0]), portion(t, b, yRange[0]), portion(l, r, span[1]), portion(t, b, yRange[1])]
  if (rect[2] - rect[0] >= 0.1 && rect[3] - rect[1] >= 0.1) return rect
}

// Recover references only from this request's visible regions, even if their
// numbering changes. Ambiguous or no longer visible locations stay unbound.
function reference(rect, boxes) {
  if (!rect || !boxes) return
  const [x, y, u, v] = rect
  let result
  for (const [region, [l, t, r, b]] of boxes) {
    if (x < l - 0.01 || y < t - 0.01 || u > r + 0.01 || v > b + 0.01) continue
    if (result) return
    const range = (p, q, a, b) => [p, q].map((n) => Math.max(0, Math.min(1, +((n - a) / (b - a)).toFixed(4))))
    result = { region, span: range(x, u, l, r), yRange: range(y, v, t, b) }
  }
  return result
}

function visual(type, b) {
  if (type === 'graph') {
    const curves = (Array.isArray(b?.expressions) ? b.expressions.slice(0, 6) : [b?.expression]).filter(
      (f) => typeof f === 'string' && f.trim() && f.length <= 512
    )
    if (!curves.length) return
    const points = Array.isArray(b.points)
      ? b.points
          .slice(0, 16)
          .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
          .map(({ x, y, label }) => ({ x, y, label: typeof label === 'string' ? label.slice(0, 24) : '' }))
      : []
    return {
      type,
      ...(curves.length === 1 ? { expression: curves[0] } : { expressions: curves }),
      ...(points.length > 0 && { points }),
      ...(typeof b.alt === 'string' && { alt: b.alt.slice(0, 160) }),
      x: interval(b.x) ? b.x : undefined,
      y: interval(b.y) ? b.y : undefined,
    }
  }
  // Rich separately filters SVG elements and attributes and displays an inert image.
  if (
    type === 'diagram' &&
    typeof b?.svg === 'string' &&
    b.svg.length <= 12000 &&
    /^\s*<svg\b/i.test(b.svg) &&
    !/<(?:script|foreignObject|image|style)\b|\bon\w+\s*=|<!/i.test(b.svg)
  )
    return { type: 'svg', svg: b.svg, alt: typeof b.alt === 'string' ? b.alt.slice(0, 160) : '示意图' }
}

const tones = new Map([
  ['root', 'red'], ['consequence', 'red'], ['correct', 'green'], ['reasoning', 'blue'], ['conclusion', 'green'],
])
const actions = ['redox', 'label', 'circle', 'underline', 'strike', 'connect', 'path', 'write', 'diagram', 'graph']
const sides = ['above', 'below', 'left', 'right']
function boardText(value, limit, format) {
  if (typeof value === 'string' && value.trim() && value.length <= limit && !/!\[|\]\(|<img\b/i.test(value))
    return format(value.trim())
}

function validPath(points) {
  const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1
  return Array.isArray(points) && points.length >= 2 && points.length <= 24 &&
    points.every((p) => Array.isArray(p) && p.length === 2 && p.every(unit)) &&
    points.some(([x, y]) => x !== points[0][0] || y !== points[0][1])
}

export function boardActions(raw, { maps, counts, page: current }, format = (text) => text) {
  const board = []
  if (!Array.isArray(raw)) return board
  let pictures = 0
  for (const v of raw.slice(0, 48)) {
    if (!actions.includes(v?.type)) continue
    const { type, page = current } = v
    if (!counts.has(page)) continue
    const boxes = maps.get(page)
    if (type === 'redox') {
      const reaction = redoxDiagram(v)
      if (!reaction) continue
      const links = [v.gain, v.loss].map((c) => ({ anchor: anchor(c.anchor, boxes), to: anchor(c.to, boxes) }))
      if (links.every(({ anchor, to }) => anchor && to && anchor[0] < to[0])) reaction.links = links
      board.push({ type, page, count: counts.get(page), role: 'reasoning', tone: 'blue', reaction })
      if (board.length === 24) break
      continue
    }
    const source = anchor(v.anchor ?? v, boxes)
    const to = type === 'connect' ? anchor(v.to, boxes) : undefined
    const picture = type === 'graph' || type === 'diagram'
    const standalone = boardText(v.standalone, 1200, format)
    const redraw = !picture && pictures < 4 && visual(v.redraw?.type, v.redraw)
    const action = {
      page,
      count: counts.get(page),
      type,
      side: sides.includes(v.side) ? v.side : 'above',
      tone: ['red', 'blue', 'green'].includes(v.tone) ? v.tone : type === 'strike' ? 'red' : 'blue',
    }
    if (tones.has(v.role)) {
      action.role = v.role
      action.tone = tones.get(v.role)
    }
    const text = type === 'label' && action.role === 'correct'
      ? '✓'
      : boardText(v.text, type === 'write' ? 1200 : 160, format)
    if (text) action.text = text
    const unbound = !source ||
      (type === 'connect' && (!to || to.every((n, i) => n === source[i]))) ||
      (type === 'path' && !validPath(v.points)) ||
      (type === 'label' && !text)
    if (unbound && !picture) {
      // A partial reference must never leave a dangling arrow or a short
      // caption floating in space. Keep only the self-contained version.
      if (!standalone && !redraw && type !== 'write') continue
      action.type = redraw ? v.redraw.type : 'write'
      action.text = standalone || text
      if (redraw) action.block = redraw
    } else if (source) {
      action.anchor = source
      if (to) action.to = to
      if (type === 'path') {
        action.points = v.points
        action.dashed = v.dashed === true
        action.arrow = v.arrow === true
      }
      if (standalone) action.standalone = standalone
      if (redraw) action.redraw = redraw
    } else if (standalone) action.text = standalone
    if ((action.type === 'label' || action.type === 'write') && !action.text) continue
    if (picture) {
      action.block = visual(type, v.block ?? v)
      if (!action.block) continue
    }
    if ((action.block || action.redraw) && ++pictures > 4) continue
    board.push(action)
    if (board.length === 24) break
  }
  return board
}

// Pre-board providers may still return work. Keep the same content checks.
export function workBlocks(raw, format) {
  if (!Array.isArray(raw)) return []
  return raw
    .slice(0, 6)
    .map((b) => {
      const line = typeof b === 'string' ? b : b?.type === 'markdown' ? b.text : undefined
      if (typeof line === 'string' && line.trim() && line.length <= 1200 && !/!\[/.test(line))
        return { type: 'markdown', text: format(line) }
      return visual(b?.type === 'svg' ? 'diagram' : b?.type, b)
    })
    .filter(Boolean)
}

function content({ text, block, reaction }) {
  if (reaction) return reaction.equation + '，' + reaction.changes.map(({ element, values }) =>
    element + ' ' + values.join('→')).join('，') + '，转移' + reaction.electrons + '个电子'
  return [text, block?.alt, block?.expression, block?.expressions?.join(', ')]
    .filter(Boolean)
    .join(' ')
    .slice(0, 500)
}

export function teachingContext(item, current, data, { grade = false, includeDraft = true, draftPage = current.order?.[0] ?? 1 } = {}) {
  const { captures, pages, counts } = current
  const maps = draftMaps(captures, pages)
  const chat = data.chat
  const visible = new Set()
  if (includeDraft) {
    if (current.order) data.draftPageOrder = current.order
    data.draftPages = [...maps.keys()]
    data.draftPage = draftPage
    if (!counts.has(draftPage)) throw Object.assign(new Error('草稿页尚未同步，请稍后重试'), { status: 409 })
    const turns = boardTurns(grade ? null : item.result, chat)
    // Prioritize the page the learner is viewing. Never include a previous
    // response's coordinates, R numbers or raw SVG source in the prompt.
    const order = [draftPage, ...[...counts.keys()].filter((p) => p !== draftPage)]
    data.previousBoard = order
      .flatMap((page) => boardEntries(turns, page, counts.get(page)).slice(-32))
      .slice(0, 48)
      .map((e) => {
        visible.add(e.source + '/' + e.page)
        const boxes = maps.get(e.page)
        return {
          source: e.source,
          page: e.page,
          type: e.type,
          side: e.side,
          tone: e.tone,
          role: e.role,
          standalone: e.standalone?.slice(0, 500),
          ...(e.redraw && { redraw: content({ block: e.redraw }) }),
          text: content(e),
          anchor: reference(e.anchor, boxes),
          to: reference(e.to, boxes),
          ...(e.type === 'path' && { points: e.points, dashed: e.dashed, arrow: e.arrow }),
          ...(e.type === 'graph' && { x: e.block.x, y: e.block.y, points: e.block.points }),
        }
      })
  }
  data.chatCount = chat.length
  data.chat = chat.slice(-18).map(({ message, reply, after, requestId, attachments, board }) => {
    const pair = { message: message?.slice(0, 1200), reply: reply?.slice(0, 1800), after, requestId, attachments }
    if (includeDraft && board?.length) {
      const prior = board
        .filter((e) => !visible.has(requestId + '/' + e.page))
        .map(content)
        .join('\n')
      if (prior) pair.previousTeaching = prior.slice(0, 1000)
    }
    return pair
  })
  return { maps, counts, page: draftPage }
}
