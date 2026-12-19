// For generated content only. Recognize simple balanced reactions and leave
// ambiguous expressions (ionic charges, groups, chains, etc.) as authored.
const arrow = /\\xrightarrow(?:\[[^\]]*\])?\{(?:[^{}]|\{[^{}]*\})*\}|\\(?:longrightarrow|rightarrow|to)(?![a-zA-Z])|→|⟶|->/
const elements = new Set('H He Li B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Cr Mn Fe Co Ni Cu Zn Br Ag I Ba Au Hg Pb'.split(' '))

function composition(side) {
  const counts = new Map()
  const terms = side.normalize('NFKC').replace(/\\(?:mathrm|downarrow|uparrow)\b|\\[,;! ]|[\s{}_↑↓]/g, '').split('+')
  for (const term of terms) {
    const match = /^([1-9]\d*)?((?:[A-Z][a-z]?(?:[1-9]\d*)?)+)$/.exec(term)
    if (!match) return
    for (const [, symbol, n] of match[2].matchAll(/([A-Z][a-z]?)(\d*)/g)) {
      if (!elements.has(symbol)) return
      const total = (counts.get(symbol) ?? 0) + Number(match[1] || 1) * Number(n || 1)
      if (!Number.isSafeInteger(total)) return
      counts.set(symbol, total)
    }
  }
  return { counts, terms }
}

function reaction(text) {
  const match = arrow.exec(text)
  if (!match || !text.includes('+') || text.includes('__')) return text
  const left = composition(text.slice(0, match.index))
  const right = composition(text.slice(match.index + match[0].length))
  if (!left || !right || left.counts.size !== right.counts.size) return text
  if (left.terms.sort().join('+') === right.terms.sort().join('+')) return text
  for (const [symbol, count] of left.counts) {
    if (right.counts.get(symbol) !== count) return text
  }
  return match[0].startsWith('\\xrightarrow')
    ? text.replace('\\xrightarrow', '\\xlongequal')
    : text.replace(match[0], '=')
}

export function formatReactions(text) {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`|\$+|\\[()[\]]|[\n：；，。])/)
    .map((part, index) => index % 2 ? part : reaction(part)).join('')
}

// Tokens are plain chemistry notation, never HTML or model-provided SVG.
// Resolve the changed elements on each side before accepting a diagram.
export function redoxDiagram(raw) {
  if (typeof raw.equation !== 'string' || raw.equation.length > 240) return
  const equation = raw.equation.normalize('NFKC').replace(arrow, '=')
    .replace(/\\mathrm|[\s${}_]/g, '').replaceAll('−', '-')
  if (!/^[A-Za-z0-9+()=↑↓^\[\]-]+$/.test(equation)) return
  const sides = equation.split('=')
  if (sides.length !== 2 || sides.some((side) => !side)) return
  const [left, right] = sides.map(composition)
  if (left && right && (left.counts.size !== right.counts.size ||
      [...left.counts].some(([symbol, count]) => right.counts.get(symbol) !== count))) return

  let electrons = raw.electrons == null ? undefined : Number(raw.electrons)
  const changes = []
  for (const kind of ['gain', 'loss']) {
    const change = raw[kind]
    if (typeof change?.element !== 'string' || !/^[A-Z][a-z]?$/.test(change.element)) return
    const { element } = change
    const values = [change.fromVal, change.toVal].map((v) =>
      /^[+−-]?\d+$/.test(String(v)) ? Number(String(v).replace('−', '-')) : NaN)
    if (!values.every((v) => Number.isInteger(v) && Math.abs(v) <= 10)) return
    const delta = values[1] - values[0]
    if (kind === 'gain' ? delta >= 0 : delta <= 0) return
    const indices = []
    for (const [i, side] of sides.entries()) {
      const matches = [...side.matchAll(/[A-Z][a-z]?/g)].filter((m) => m[0] === element)
      const occurrence = change.occurrence?.[i] ?? 1
      if (!Number.isInteger(occurrence) || !matches[occurrence - 1]) return
      indices.push(matches[occurrence - 1].index + (i ? sides[0].length + 1 : 0))
    }
    if (changes[0]?.indices.every((n, i) => n === indices[i])) return
    if (left && right && raw.gain?.element !== raw.loss?.element &&
        sides.every((side) => side.match(/[A-Z][a-z]?/g)?.filter((s) => s === element).length === 1)) {
      const count = left.counts.get(element) * Math.abs(delta)
      electrons ??= count
      if (electrons !== count) return
    }
    changes.push({ element, indices, values })
  }
  if (!Number.isInteger(electrons) || electrons < 1 || electrons > 999) return
  const condition = typeof raw.condition === 'string' ? raw.condition.trim().slice(0, 24) : ''
  return { equation, condition, electrons, changes }
}
