// Only interpret explicit lists. Never guess a syllabus from arbitrary prose.
const shuffleRequest = /打乱|乱序|随机(?:排列|排序|顺序|出题)/
export function shuffleRequested(request) {
  return shuffleRequest.test(request) && !/(?:不|不要|不可|无需|禁止)(?:再)?(?:打乱|乱序|随机)/.test(request)
}

function rotate(list, index) {
  const start = index % list.length
  return list.slice(start).concat(list.slice(0, start))
}

export function kindAt(kind = '', index) {
  const kinds = kind.split(/[、,，/]/).map(s => s.trim())
  return kinds.length > 1 && kinds.every(k => k && k.endsWith('题')) ? kinds[index % kinds.length] : kind
}

const campus = [
  ['校园义卖', /义卖|fundrais|charity (fair|sale)/i],
  ['校报采访', /校报|school (paper|newspaper)|journalis/i],
  ['戏剧排练', /剧团|戏剧|drama|school play|theat(re|er)/i],
  ['校园花园', /花园|种植|garden/i],
  ['图书馆志愿服务', /图书馆|librar/i],
  ['校园运动会', /运动会|sports day|track meet/i],
  ['广播站', /广播|radio (station|club)|broadcast/i],
  ['篮球队', /篮球|basketball/i],
]

const scenes = [
  ...campus,
  ['购物折扣', /打折|折扣|discount/i],
  ['列车行程', /列车|高铁|train journey/i],
  ['滑雪', /滑雪|skiing/i],
  ['过山车', /过山车|roller coaster/i],
  ['跳伞', /跳伞|skydiv/i],
  ['游泳', /游泳|swimming/i],
]

export function variation(config, previous, offset = 0) {
  const { request = '', subject, topic } = config
  const index = previous.length + offset
  const design = {}
  if (shuffleRequested(request)) {
    const match = request.match(/(?:分别考查|分别考察|考点[：:])\s*([^，。；\n]{3,180})/)
    // A bare 和 can belong to a single topic (e.g. 饱和溶液).
    const list = match?.[1]
    const parts = list?.split(list.includes('、') ? /、|以及|和(?=[^、和]+$)/ : /以及|\s+和\s+/).map(s => s.trim())
    if (parts?.length >= 2 && parts.every(Boolean) && parts.length <= 12) {
      design.focusOrder = rotate(parts, 1 + index)
    }
  }
  if (previous.length && /情境|应用题|材料题|短文|对话|故事/.test(request + config.kind)) {
    const used = scenes.filter(([, re]) => !re.test(request + topic) &&
      previous.slice(0, 5).some(p => re.test(p.prompt)))
    if (used.length) design.avoidScenes = used.map(([name]) => name)
  }
  // An explicit setting outranks scene variation. Match recent prompts locally,
  // never include additional history just to choose a new setting.
  if (/英语|english/i.test(subject) && /校园|学校/.test(request) && /短文|故事|对话/.test(request) &&
      !scenes.some(([, re]) => re.test(request + topic))) {
    const recent = previous.slice(0, 5).map(p => p.prompt).join('\n')
    const fresh = campus.filter(([, re]) => !re.test(recent))
    if (fresh.length) design.scene = fresh[offset % fresh.length][0]
  }
  return Object.keys(design).length ? design : undefined
}

export const variationTask =
  '若提供 design，按 focusOrder 依次安排题内各空或小问的考点，不再自行打乱。避开 avoidScenes 中的近期情境。scene 是本题优先使用的新情境，不得覆盖用户指定内容。' +
  '与近期题目相比更换事件、任务和推理路径，不仅替换名字或数值。不要向学生展示内部安排。'
