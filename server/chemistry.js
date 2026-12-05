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
