// Only rearrange generated choices. Unknown references are safer in their original order.
const letter = i => String.fromCharCode(65 + i)
const fixedOrder = /以上|上述选项|前[两二三四五\d]+项|其余[各几]项|第[一二三四五六七八九十\d]+(?:个)?选项|第[一二三四五六七八九十0-9]项|最后一项|all of the above|none of the above|both [a-z] and [a-z]|[A-Z]\s*[、和与及或]\s*[A-Z]/i
const positional = /(?:选项|答案|选择|故选|应选)\s*[A-ZＡ-Ｚ]|[A-ZＡ-Ｚ]\s*(?:项|选项)|(?:^|[\s，,；;。])(?:[A-ZＡ-Ｚ][.．、:：]|[（(][A-ZＡ-Ｚ][)）])/
const label = /【选项([A-Z])】|(?:选项|故选|应选|答案为|答案是)\s*([A-Z])(?![a-zA-Z])|(?<![a-zA-Z])([A-Z])(?=项|选项)|(?:^|[，。；\n])\s*([A-Z])(?=[：:])/g

function relabel(solution, map) {
  // Never substitute bare letters in equations, units or named points.
  if (solution.match(/\$[^$]*\$/g)?.some(math => math.search(label) >= 0)) return null
  const remaining = solution.replace(label, '')
    .replace(/(?:N\s*=\s*n)?N_\{\\mathrm\s*A\}|N_\{?A\}?/g, '')
    .replace(/\\mathrm\{(?:[^{}]|\{[^{}]*\})*\}/g, '')
  if (fixedOrder.test(solution) || positional.test(remaining) ||
      /(?<![a-zA-Z])[A-ZＡ-Ｚ]+(?![a-zA-Z])|【选项/.test(remaining)) return null
  let valid = true
  const result = solution.replace(label, (match, a, b, c, d) => {
    const key = a || b || c || d
    if (!map.has(key)) valid = false
    return match.replace(key, map.get(key) || key)
  })
  return valid ? result : null
}

export function balanceChoices(q, previous, request = '', random = Math.random) {
  if (!['single', 'multiple'].includes(q.mode) || q.options.length < 3 || q.blocks?.length ||
      /(?:固定|指定|保留|按照|保持|不改变|不要改变|不打乱).{0,8}(?:选项顺序|答案位置|选项位置)|(?:答案|正确项)(?:必须|固定|都|固定在)?[为是选][A-Z]/i.test(request) ||
      fixedOrder.test(q.prompt) || positional.test(q.prompt) || q.options.some(text => fixedOrder.test(text) || positional.test(text))) return q
  const keys = q.options.map((_, i) => letter(i))
  const correct = q.mode === 'single' ? [q.answer] : q.answer
  const counts = new Map(keys.map(key => [key, 0]))
  for (const row of previous) {
    const other = row.question || row
    if (other.mode !== q.mode || other.options?.length !== keys.length) continue
    for (const key of other.answer || []) counts.set(key, counts.get(key) + 1)
  }
  // Permit one extra occurrence over the least used positions. Two ahead
  // always loses to a minimum, so a four-choice run needn't be a permutation.
  const ranked = keys.map(key => ({ key, score: counts.get(key) + 2 * random() }))
    .sort((a, b) => a.score - b.score)
  const target = ranked.slice(0, correct.length).map(x => x.key).sort()
  const moves = target.filter(k => !correct.includes(k))
  if (!moves.length) return q
  const map = new Map(keys.map(key => [key, key]))
  for (const key of correct.filter(k => !target.includes(k))) {
    const next = moves.pop()
    map.set(key, next)
    map.set(next, key)
  }
  const solution = relabel(q.solution || '', map)
  if (solution === null) return q
  const options = keys.map(key => q.options[map.get(key).charCodeAt(0) - 65])
  return { ...q, options, answer: q.mode === 'single' ? target[0] : target, ...(q.solution && { solution }) }
}

// Fold common paraphrases, changing quantities and superficial story identifiers.
// Keep polarity, operators, units, chemical species and the requested quantity.
function pattern(text) {
  return text.slice(0, 2400).normalize('NFKC').toLowerCase()
    .replace(/\\(?:mathrm|left|right|text|quad|[ ,;!])/g, '')
    .replace(/[\s$，,。;；:：()（）{}?？]/g, '')
    .replace(/(?:小明|小红|小华|小刚|小李|小张|小王|小芳|小强|小丽)|(?:alice|bob|tom|mary|jack|lucy|lily)\b/g, '@')
    .replace(/(?:一辆|一列|某辆|某列|有一辆|一台|某一|一只|某个|一个|一名|某位|某)/g, '')
    .replace(/(?:小汽车|汽车|货车|客车|轿车|卡车|列车|火车|高铁|动车|摩托车|自行车)/g, '车')
    .replace(/(?:紧急)?(?:刹车|制动)/g, '制动')
    .replace(/(?:停下来|停止运动|完全停止|静止下来|速度减为零|停下)/g, '停止')
    .replace(/(?:初始速度|初速度|初速率)/g, '初速')
    .replace(/(?:经过|历时|用时)/g, '经')
    .replace(/(?:路程|位移大小|行驶距离)/g, '距离')
    .replace(/(?:恰好|刚好)/g, '恰')
    .replace(/(?:求出|试求|求解|计算出)/g, '求')
    .replace(/(?:下列|以下)/g, '下列')
    .replace(/(?:且仅有|只有|仅有)/g, '恰有')
    .replace(/(?<![_\d])\d+(?:\.\d+)?/g, '#')
}

function grams(value) {
  const result = new Set()
  for (let i = 1; i < value.length; i++) result.add(value.slice(i - 1, i + 1))
  return result
}

function overlap(a, b) {
  let n = 0
  for (const gram of a) if (b.has(gram)) n++
  return 2 * n / (a.size + b.size || 1)
}

// Multi-part numerical problems may derive the same outputs in a different order.
// Require evidence in both the given quantities and the requested answers.
function dimensions(text) {
  return [...text.matchAll(/#(km\/h|m\/s\^#|m\/s|cm|km|mm|m|s|kg|mol|°)(?![a-z])/g)]
    .map(m => m[1]).sort()
}

function features(q) {
  const stem = pattern(q.prompt.replace(/!\[[^\]]*\]\([^)]+\)/g, ''))
  const solution = pattern(q.solution || '')
  const steps = solution.match(/[a-z#]+(?:[=+\-*/^−×÷√][a-z#]+)+/g) || []
  const inputs = dimensions(stem)
  const outputs = q.mode === 'text' && typeof q.answer === 'string' ? dimensions(pattern(q.answer)) : []
  const units = inputs.length >= 3 && new Set(outputs).size >= 3 ? JSON.stringify([inputs, outputs]) : ''
  const values = new Set((q.prompt || '').normalize('NFKC')
    .replace(/!\[[^\]]*\]\([^)]+\)|（\d+）|\(\d+\)/g, ' ')
    .match(/\d+(?:\.\d+)?/g)?.map(Number).filter(n => n > 0 && n !== 1))
  const reasoning = new Set(solution.match(/共速|临界|相对位移|相对滑动|痕迹|定容|量取|偏大|偏小|俯视|仰视|守恒|斜率|对照|截距|饱和|极值|判别式|重根|端点|求导|配方|反证|分类讨论|控制变量|呼吸耗氧|净放氧|总产氧|还原性|氧化性|电荷守恒/g))
  return { values, reasoning, stem, units, words: grams(stem), work: grams(solution), steps: new Set(steps) }
}

export function similarQuestion(q, previous, request = '') {
  if (/只(?:改|换|变)(?:变)?(?:数字|数据|数值)|同(?:一)?(?:模板|题型反复)|重复训练/.test(request)) return false
  const a = features(q)
  // Short drills, generic stems whose substance is in the options, and diagrams
  // lack enough evidence to infer that the solution path was copied.
  if (a.stem.length < 16 || a.words.size < 12) return false
  for (const item of previous) {
    const old = item.question || item
    if (!old.prompt) continue
    const b = features(old)
    if (b.stem.length < 16) continue
    const stem = overlap(a.words, b.words)
    const work = overlap(a.work, b.work)
    const sameSteps = a.steps.size >= 2 && overlap(a.steps, b.steps) >= 0.8
    // Strong local evidence can survive a format switch or an added diagram.
    const sharedValues = a.values.intersection(b.values).size
    const sharedSteps = a.reasoning.intersection(b.reasoning).size
    if (sharedValues >= 4 && (sameSteps || (work > 0.42 && sharedSteps >= 2)) && stem > 0.26) return true
    if (sharedValues >= 3 && work > 0.64 && stem > 0.38 && a.steps.intersection(b.steps).size >= 2) return true
    if (sharedSteps >= 5 && work > 0.30 && stem > 0.22) return true
    if (q.blocks?.length || old.blocks?.length || (old.mode && old.mode !== q.mode)) continue
    if (a.units && a.units === b.units && stem >= 0.55 && work >= 0.3) return true
    if (a.stem === b.stem && (!q.options || /#|@/.test(a.stem) || work > 0.72)) return true
    if (stem >= 0.86 && (work >= 0.42 || (!q.options && !a.work.size))) return true
    if (stem >= 0.55 && (work >= 0.86 || (sameSteps && work >= 0.45))) return true
  }
  return false
}
